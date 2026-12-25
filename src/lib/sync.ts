import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  decryptSignalingMessage,
  encryptSignalingMessage,
  importSessionKey,
  isValidVaultEnvelope,
  randomBytes,
  sha256Hex,
  zeroBytes,
} from './crypto';
import { NostrSignalingClient } from './nostr';
import type { PairingData, SyncStep, TurnConfig, VaultEnvelope } from '../types';

const CHUNK_SIZE = 16 * 1024; // 16 KB frames
const PAIRING_TTL_MS = 2 * 60 * 1000; // 2 minutes strict expiration

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function buildRtcConfig(turn?: TurnConfig | null): RTCConfiguration {
  const iceServers: RTCIceServer[] = [...DEFAULT_STUN_SERVERS];
  if (turn && turn.url.trim()) {
    const server: RTCIceServer = { urls: turn.url.trim() };
    if (turn.username?.trim()) server.username = turn.username.trim();
    if (turn.credential?.trim()) server.credential = turn.credential.trim();
    iceServers.push(server);
  }
  return {
    iceServers,
    iceCandidatePoolSize: 2,
  };
}

type SignalingPayload =
  | { type: 'join' }
  | { type: 'offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice'; candidate: RTCIceCandidateInit };

type DataChannelControl =
  | { kind: 'meta'; totalChunks: number; totalBytes: number; sha256: string }
  | { kind: 'chunk'; seq: number; data: string } // base64 chunk
  | { kind: 'done' }
  | { kind: 'ack-merged' }
  | { kind: 'error'; message: string };

export interface SyncCallbacks {
  onStep: (step: SyncStep, detail?: string) => void;
  onRemoteVault: (envelope: VaultEnvelope) => Promise<void>;
  onComplete: () => void;
  onError: (message: string) => void;
  onCountdown?: (secondsLeft: number) => void;
}

export function createPairingData(relays: string[]): {
  pairing: PairingData;
  rawSessionKey: Uint8Array;
} {
  const roomId = bytesToHex(randomBytes(16));
  const rawSessionKey = randomBytes(32);
  return {
    pairing: {
      v: 1,
      roomId,
      sessionKey: bytesToBase64(rawSessionKey),
      relays,
    },
    rawSessionKey,
  };
}

export function parsePairingCode(raw: string): PairingData {
  const trimmed = raw.trim();
  const parsed = JSON.parse(trimmed) as Partial<PairingData>;
  if (
    parsed.v !== 1 ||
    typeof parsed.roomId !== 'string' ||
    parsed.roomId.length < 16 ||
    typeof parsed.sessionKey !== 'string' ||
    !Array.isArray(parsed.relays) ||
    parsed.relays.length === 0
  ) {
    throw new Error('Invalid Kavach pairing code.');
  }
  const keyBytes = base64ToBytes(parsed.sessionKey);
  if (keyBytes.length !== 32) {
    throw new Error('Invalid pairing session key length.');
  }
  zeroBytes(keyBytes);
  return parsed as PairingData;
}

export class P2PSyncSession {
  private role: 'host' | 'joiner';
  private pairing: PairingData;
  private rawSessionKey: Uint8Array | null;
  private sessionKey: CryptoKey | null = null;
  private signaling: NostrSignalingClient | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private localEnvelope: VaultEnvelope;
  private turn?: TurnConfig | null;
  private callbacks: SyncCallbacks;
  private timer: number | null = null;
  private expiresAt: number;
  private closed = false;
  private pendingIce: RTCIceCandidateInit[] = [];
  private remoteDescSet = false;
  private offerSent = false;
  private iceRestarted = false;

  // Transfer tracking
  private expectedMeta: { totalChunks: number; totalBytes: number; sha256: string } | null = null;
  private receivedChunks = new Map<number, Uint8Array>();
  private localSentDone = false;
  private remoteDone = false;
  private localMerged = false;
  private remoteMerged = false;

  constructor(
    role: 'host' | 'joiner',
    pairing: PairingData,
    rawSessionKey: Uint8Array,
    localEnvelope: VaultEnvelope,
    callbacks: SyncCallbacks,
    turn?: TurnConfig | null
  ) {
    this.role = role;
    this.pairing = pairing;
    this.rawSessionKey = rawSessionKey;
    this.localEnvelope = localEnvelope;
    this.callbacks = callbacks;
    this.turn = turn;
    this.expiresAt = Date.now() + PAIRING_TTL_MS;
  }

  async start(): Promise<void> {
    if (this.closed || !this.rawSessionKey) return;

    this.callbacks.onStep(
      this.role === 'host' ? 'waiting-scan' : 'connecting-relay',
      'Connecting to ephemeral Nostr relays...'
    );

    if (this.role === 'host') {
      this.startCountdown();
    }

    try {
      this.sessionKey = await importSessionKey(this.rawSessionKey);
      // Wipe raw bytes immediately after importing into non-extractable CryptoKey
      zeroBytes(this.rawSessionKey);
      this.rawSessionKey = null;

      this.signaling = new NostrSignalingClient(
        this.pairing.relays,
        this.pairing.roomId,
        (ev) => {
          void this.handleSignalingEvent(ev.content);
        },
        (connected, total) => {
          if (this.dc?.readyState === 'open') return;
          if (connected > 0 && this.role === 'host' && !this.offerSent) {
            this.callbacks.onStep('waiting-scan', `Relay ready (${connected}/${total}). Scan QR on your other device.`);
          }
        }
      );

      await this.signaling.connect();

      if (this.role === 'joiner') {
        this.callbacks.onStep('handshaking', 'Announcing to host over encrypted channel...');
        await this.sendSignal({ type: 'join' });
      }
    } catch (err) {
      this.fail(err instanceof Error ? err.message : 'Failed to start sync session.');
    }
  }

  private startCountdown() {
    this.timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((this.expiresAt - Date.now()) / 1000));
      this.callbacks.onCountdown?.(remaining);
      if (remaining <= 0 && !this.dc) {
        this.callbacks.onStep('expired', 'Pairing session expired after 2 minutes.');
        this.close();
      }
    }, 1000);
  }

  private stopCountdown() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async sendSignal(payload: SignalingPayload): Promise<void> {
    if (!this.signaling || !this.sessionKey || this.closed) return;
    const encrypted = await encryptSignalingMessage(JSON.stringify(payload), this.sessionKey);
    await this.signaling.publish(encrypted);
  }

  private ensurePeerConnection(): RTCPeerConnection {
    if (this.pc) return this.pc;

    const pc = new RTCPeerConnection(buildRtcConfig(this.turn));
    this.pc = pc;

    pc.onicecandidate = (e) => {
      if (e.candidate && e.candidate.candidate && !this.closed) {
        void this.sendSignal({ type: 'ice', candidate: e.candidate.toJSON() });
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.closed) return;
      if (pc.connectionState === 'failed') {
        if (this.role === 'host' && !this.iceRestarted && this.signaling) {
          this.iceRestarted = true;
          this.callbacks.onStep('handshaking', 'Direct route blocked. Retrying ICE handshake...');
          void (async () => {
            try {
              const offer = await pc.createOffer({ iceRestart: true });
              await pc.setLocalDescription(offer);
              await this.sendSignal({ type: 'offer', sdp: offer });
            } catch {
              this.failPeerConnection();
            }
          })();
          return;
        }
        this.failPeerConnection();
      }
    };

    if (this.role === 'joiner') {
      pc.ondatachannel = (e) => {
        this.setupDataChannel(e.channel);
      };
    }

    return pc;
  }

  private failPeerConnection() {
    const turnHint = this.turn?.url
      ? 'Your TURN server may be unreachable or credentials invalid.'
      : 'This usually happens across mobile data (CGNAT), symmetric NAT, or Wi-Fi AP isolation without a TURN server.';
    this.fail(
      `WebRTC peer connection failed. ${turnHint} Put both devices on the same Wi-Fi/hotspot, configure a TURN server in Settings, or use the File Export / Import tab.`
    );
  }

  private setupDataChannel(dc: RTCDataChannel) {
    this.dc = dc;

    dc.onopen = () => {
      if (this.closed) return;
      this.stopCountdown();
      // Immediately close WebSocket relay once DTLS DataChannel opens!
      this.signaling?.close();
      this.signaling = null;

      this.callbacks.onStep('transferring', 'Direct DTLS P2P channel open. Exchanging encrypted vaults...');
      void this.sendEncryptedVault();
    };

    dc.onmessage = (e) => {
      if (this.closed) return;
      void this.handleDataChannelMessage(String(e.data));
    };

    dc.onerror = () => {
      if (!this.closed && !(this.localMerged && this.remoteMerged)) {
        this.fail('DataChannel error during transfer.');
      }
    };
  }

  private async handleSignalingEvent(encryptedContent: string): Promise<void> {
    if (this.closed || !this.sessionKey) return;

    let msg: SignalingPayload;
    try {
      const plaintext = await decryptSignalingMessage(encryptedContent, this.sessionKey);
      msg = JSON.parse(plaintext) as SignalingPayload;
    } catch {
      // Ignore messages not encrypted with our sessionKey
      return;
    }

    try {
      if (msg.type === 'join' && this.role === 'host' && !this.offerSent) {
        this.offerSent = true;
        this.callbacks.onStep('handshaking', 'Device paired! Creating encrypted WebRTC offer...');
        const pc = this.ensurePeerConnection();
        const dc = pc.createDataChannel('kavach-sync', { ordered: true });
        this.setupDataChannel(dc);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await this.sendSignal({ type: 'offer', sdp: offer });
      } else if (msg.type === 'offer' && this.role === 'joiner') {
        this.callbacks.onStep('handshaking', 'Offer received. Sending encrypted WebRTC answer...');
        const pc = this.ensurePeerConnection();
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        this.remoteDescSet = true;
        await this.flushIceCandidates(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.sendSignal({ type: 'answer', sdp: answer });
      } else if (msg.type === 'answer' && this.role === 'host') {
        this.callbacks.onStep('handshaking', 'Answer received. Establishing direct P2P tunnel...');
        const pc = this.ensurePeerConnection();
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        this.remoteDescSet = true;
        await this.flushIceCandidates(pc);
      } else if (msg.type === 'ice') {
        if (this.pc && this.remoteDescSet) {
          await this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } else {
          this.pendingIce.push(msg.candidate);
        }
      }
    } catch (err) {
      this.fail(err instanceof Error ? err.message : 'Signaling handshake failed.');
    }
  }

  private async flushIceCandidates(pc: RTCPeerConnection) {
    while (this.pendingIce.length > 0) {
      const c = this.pendingIce.shift()!;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // Ignore stale candidate errors
      }
    }
  }

  private async sendEncryptedVault(): Promise<void> {
    if (!this.dc || this.dc.readyState !== 'open' || this.closed) return;
    const rawBytes = new TextEncoder().encode(JSON.stringify(this.localEnvelope));
    const checksum = await sha256Hex(rawBytes);
    const totalChunks = Math.max(1, Math.ceil(rawBytes.length / CHUNK_SIZE));

    const meta: DataChannelControl = {
      kind: 'meta',
      totalChunks,
      totalBytes: rawBytes.length,
      sha256: checksum,
    };
    this.dc.send(JSON.stringify(meta));

    for (let seq = 0; seq < totalChunks; seq++) {
      if (this.closed || this.dc.readyState !== 'open') return;
      const start = seq * CHUNK_SIZE;
      const slice = rawBytes.subarray(start, Math.min(rawBytes.length, start + CHUNK_SIZE));
      // Backpressure guard
      while (this.dc.bufferedAmount > 256 * 1024) {
        await new Promise((r) => setTimeout(r, 15));
        if (this.closed) return;
      }
      const chunkMsg: DataChannelControl = {
        kind: 'chunk',
        seq,
        data: bytesToBase64(slice),
      };
      this.dc.send(JSON.stringify(chunkMsg));
    }

    const doneMsg: DataChannelControl = { kind: 'done' };
    this.dc.send(JSON.stringify(doneMsg));
    this.localSentDone = true;
    this.maybeFinish();
  }

  private async handleDataChannelMessage(raw: string): Promise<void> {
    let msg: DataChannelControl;
    try {
      msg = JSON.parse(raw) as DataChannelControl;
    } catch {
      this.fail('Received corrupted frame over P2P channel.');
      return;
    }

    if (msg.kind === 'error') {
      this.fail(msg.message);
      return;
    }

    if (msg.kind === 'meta') {
      this.expectedMeta = {
        totalChunks: msg.totalChunks,
        totalBytes: msg.totalBytes,
        sha256: msg.sha256,
      };
      this.receivedChunks.clear();
      return;
    }

    if (msg.kind === 'chunk') {
      this.receivedChunks.set(msg.seq, base64ToBytes(msg.data));
      return;
    }

    if (msg.kind === 'done') {
      this.remoteDone = true;
      await this.reassembleAndMerge();
      return;
    }

    if (msg.kind === 'ack-merged') {
      this.remoteMerged = true;
      this.maybeFinish();
    }
  }

  private async reassembleAndMerge(): Promise<void> {
    if (!this.expectedMeta) {
      this.fail('Transfer completed without metadata header.');
      return;
    }

    const { totalChunks, totalBytes, sha256 } = this.expectedMeta;
    if (this.receivedChunks.size !== totalChunks) {
      this.fail(`Incomplete transfer: received ${this.receivedChunks.size}/${totalChunks} chunks.`);
      return;
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (let i = 0; i < totalChunks; i++) {
      const chunk = this.receivedChunks.get(i);
      if (!chunk) {
        this.fail(`Missing chunk #${i}.`);
        return;
      }
      combined.set(chunk, offset);
      offset += chunk.length;
    }
    this.receivedChunks.clear();

    const actualHash = await sha256Hex(combined);
    if (actualHash !== sha256) {
      zeroBytes(combined);
      this.fail('SHA-256 integrity check failed! Transfer aborted.');
      return;
    }

    let remoteEnvelope: VaultEnvelope;
    try {
      const json = new TextDecoder().decode(combined);
      const parsed = JSON.parse(json) as unknown;
      if (!isValidVaultEnvelope(parsed)) {
        throw new Error('Remote payload is not a valid Kavach encrypted vault.');
      }
      remoteEnvelope = parsed;
    } catch (err) {
      this.fail(err instanceof Error ? err.message : 'Invalid remote vault envelope.');
      return;
    } finally {
      zeroBytes(combined);
    }

    this.callbacks.onStep('merging', 'Verified SHA-256 checksum. Decrypting & merging locally...');
    try {
      await this.callbacks.onRemoteVault(remoteEnvelope);
      this.localMerged = true;
      if (this.dc?.readyState === 'open') {
        const ack: DataChannelControl = { kind: 'ack-merged' };
        this.dc.send(JSON.stringify(ack));
      }
      this.maybeFinish();
    } catch (err) {
      this.fail(err instanceof Error ? err.message : 'Merge failed.');
    }
  }

  private maybeFinish() {
    if (this.localSentDone && this.remoteDone && this.localMerged && this.remoteMerged) {
      this.callbacks.onStep('merged', 'Both devices merged and verified!');
      this.callbacks.onComplete();
      // Give ACK a brief moment to flush before closing peer connection & wiping key
      window.setTimeout(() => this.close(), 300);
    }
  }

  private fail(message: string) {
    if (this.closed) return;
    this.callbacks.onStep('error', message);
    this.callbacks.onError(message);
    this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopCountdown();
    this.signaling?.close();
    this.signaling = null;
    try {
      this.dc?.close();
    } catch {
      // Ignore
    }
    this.dc = null;
    try {
      this.pc?.close();
    } catch {
      // Ignore
    }
    this.pc = null;
    if (this.rawSessionKey) {
      zeroBytes(this.rawSessionKey);
      this.rawSessionKey = null;
    }
    this.sessionKey = null;
    this.receivedChunks.clear();
  }
}
