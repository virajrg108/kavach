import { schnorr } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from './crypto';

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

const EPHEMERAL_SIGNALING_KIND = 25050;

export function createEphemeralKeyPair(): { privKey: Uint8Array; pubKeyHex: string } {
  const privKey = schnorr.utils.randomPrivateKey();
  const pubKeyHex = bytesToHex(schnorr.getPublicKey(privKey));
  return { privKey, pubKeyHex };
}

export async function signEphemeralEvent(
  privKey: Uint8Array,
  pubKeyHex: string,
  roomId: string,
  encryptedContent: string
): Promise<NostrEvent> {
  const created_at = Math.floor(Date.now() / 1000);
  const tags: string[][] = [['d', roomId]];
  const serialized = JSON.stringify([0, pubKeyHex, created_at, EPHEMERAL_SIGNALING_KIND, tags, encryptedContent]);
  const idBytes = sha256(new TextEncoder().encode(serialized));
  const id = bytesToHex(idBytes);
  const sigBytes = await schnorr.sign(idBytes, privKey);
  const sig = bytesToHex(sigBytes);

  return {
    id,
    pubkey: pubKeyHex,
    created_at,
    kind: EPHEMERAL_SIGNALING_KIND,
    tags,
    content: encryptedContent,
    sig,
  };
}

export class NostrSignalingClient {
  private sockets = new Map<string, WebSocket>();
  private seenIds = new Set<string>();
  private privKey: Uint8Array;
  public readonly pubKeyHex: string;
  private closed = false;
  private subId: string;
  private relays: string[];
  private roomId: string;
  private onEvent: (event: NostrEvent) => void;
  private onRelayStatus?: (connectedCount: number, total: number) => void;

  constructor(
    relays: string[],
    roomId: string,
    onEvent: (event: NostrEvent) => void,
    onRelayStatus?: (connectedCount: number, total: number) => void
  ) {
    this.relays = relays;
    this.roomId = roomId;
    this.onEvent = onEvent;
    this.onRelayStatus = onRelayStatus;
    const kp = createEphemeralKeyPair();
    this.privKey = kp.privKey;
    this.pubKeyHex = kp.pubKeyHex;
    this.subId = `kv-${roomId.slice(0, 12)}`;
  }

  private emitStatus() {
    let open = 0;
    for (const ws of this.sockets.values()) {
      if (ws.readyState === WebSocket.OPEN) open++;
    }
    this.onRelayStatus?.(open, this.relays.length);
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.relays.length === 0) {
        reject(new Error('No signaling relays configured.'));
        return;
      }

      let resolved = false;
      let failed = 0;

      const timeout = window.setTimeout(() => {
        if (!resolved && !this.closed) {
          reject(new Error('Timed out connecting to signaling relays.'));
        }
      }, 10000);

      for (const url of this.relays) {
        try {
          const ws = new WebSocket(url);
          this.sockets.set(url, ws);

          ws.onopen = () => {
            if (this.closed) {
              ws.close();
              return;
            }
            const since = Math.floor(Date.now() / 1000) - 30;
            ws.send(
              JSON.stringify([
                'REQ',
                this.subId,
                {
                  kinds: [EPHEMERAL_SIGNALING_KIND],
                  '#d': [this.roomId],
                  since,
                },
              ])
            );
            this.emitStatus();
            if (!resolved) {
              resolved = true;
              window.clearTimeout(timeout);
              resolve();
            }
          };

          ws.onmessage = (msg) => {
            if (this.closed) return;
            try {
              const data = JSON.parse(String(msg.data)) as unknown[];
              if (Array.isArray(data) && data[0] === 'EVENT' && data[2]) {
                const ev = data[2] as NostrEvent;
                if (!ev.id || this.seenIds.has(ev.id)) return;
                this.seenIds.add(ev.id);
                // Ignore our own published events
                if (ev.pubkey === this.pubKeyHex) return;
                this.onEvent(ev);
              }
            } catch {
              // Ignore malformed relay messages
            }
          };

          ws.onerror = () => {
            this.emitStatus();
          };

          ws.onclose = () => {
            this.emitStatus();
            failed++;
            if (!resolved && failed >= this.relays.length) {
              window.clearTimeout(timeout);
              reject(new Error('Could not connect to any signaling relay. Check your network or CSP relay allowlist.'));
            }
          };
        } catch {
          failed++;
          if (!resolved && failed >= this.relays.length) {
            window.clearTimeout(timeout);
            reject(new Error('Failed to open WebSocket connection to relays.'));
          }
        }
      }
    });
  }

  async publish(encryptedContent: string): Promise<void> {
    if (this.closed) return;
    const event = await signEphemeralEvent(this.privKey, this.pubKeyHex, this.roomId, encryptedContent);
    this.seenIds.add(event.id);
    const frame = JSON.stringify(['EVENT', event]);

    for (const ws of this.sockets.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(frame);
        } catch {
          // Ignore send errors on individual relays
        }
      }
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const ws of this.sockets.values()) {
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(['CLOSE', this.subId]));
        }
        ws.close();
      } catch {
        // Ignore close errors
      }
    }
    this.sockets.clear();
    this.seenIds.clear();
    this.privKey.fill(0);
  }
}
