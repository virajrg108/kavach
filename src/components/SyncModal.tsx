import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  Loader2,
  QrCode,
  ScanLine,
  Share2,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { canShareFiles, downloadVaultFile, parseVaultFile, shareVaultFile } from '../lib/backup';
import { base64ToBytes } from '../lib/crypto';
import { createPairingData, P2PSyncSession, parsePairingCode } from '../lib/sync';
import { QrScanner } from './QrScanner';
import type { PairingData, SyncStep, TurnConfig, VaultEnvelope } from '../types';

interface SyncModalProps {
  relays: string[];
  turn?: TurnConfig | null;
  getCurrentEnvelope: () => Promise<VaultEnvelope>;
  onRemoteVault: (envelope: VaultEnvelope, sourceLabel: string) => Promise<void>;
  onBackupDone: () => void;
  onSyncDone: () => void;
  onClose: () => void;
}

const STEP_ORDER: { id: SyncStep; label: string }[] = [
  { id: 'connecting-relay', label: 'Connecting to relay' },
  { id: 'handshaking', label: 'Handshaking (E2EE)' },
  { id: 'transferring', label: 'Transferring encrypted vault' },
  { id: 'merged', label: 'Merged' },
];

function stepIndex(step: SyncStep): number {
  if (step === 'waiting-scan') return 0;
  if (step === 'connecting-relay') return 0;
  if (step === 'handshaking') return 1;
  if (step === 'transferring' || step === 'merging') return 2;
  if (step === 'merged') return 3;
  return -1;
}

export const SyncModal: React.FC<SyncModalProps> = ({
  relays,
  turn,
  getCurrentEnvelope,
  onRemoteVault,
  onBackupDone,
  onSyncDone,
  onClose,
}) => {
  const [tab, setTab] = useState<'qr' | 'file'>('qr');
  const [qrMode, setQrMode] = useState<'choose' | 'host' | 'scan'>('choose');
  const [pairing, setPairing] = useState<PairingData | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [step, setStep] = useState<SyncStep>('idle');
  const [detail, setDetail] = useState<string>('');
  const [countdown, setCountdown] = useState<number>(120);
  const [copiedPairing, setCopiedPairing] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileMessage, setFileMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [dragging, setDragging] = useState(false);

  const sessionRef = useRef<P2PSyncSession | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const shareSupported = canShareFiles();

  const stopSession = () => {
    sessionRef.current?.close();
    sessionRef.current = null;
  };

  useEffect(() => {
    return () => {
      stopSession();
    };
  }, []);

  const startHosting = async () => {
    stopSession();
    setQrMode('host');
    setStep('connecting-relay');
    setDetail('Generating one-time session key...');
    setCountdown(120);

    try {
      const envelope = await getCurrentEnvelope();
      const { pairing: p, rawSessionKey } = createPairingData(relays);
      setPairing(p);

      const url = await QRCode.toDataURL(JSON.stringify(p), {
        width: 260,
        margin: 2,
        color: { dark: '#020617', light: '#f8fafc' },
        errorCorrectionLevel: 'M',
      });
      setQrDataUrl(url);

      const session = new P2PSyncSession('host', p, rawSessionKey, envelope, {
        onStep: (s, d) => {
          setStep(s);
          if (d) setDetail(d);
        },
        onRemoteVault: async (remoteEnv) => {
          await onRemoteVault(remoteEnv, 'QR P2P Sync');
        },
        onComplete: () => {
          onSyncDone();
        },
        onError: (msg) => {
          setDetail(msg);
        },
        onCountdown: (secs) => setCountdown(secs),
      }, turn);
      sessionRef.current = session;
      await session.start();
    } catch (err) {
      setStep('error');
      setDetail(err instanceof Error ? err.message : 'Failed to start pairing session.');
    }
  };

  const handleScanned = async (rawText: string) => {
    stopSession();
    let parsed: PairingData;
    try {
      parsed = parsePairingCode(rawText);
    } catch (err) {
      setStep('error');
      setDetail(err instanceof Error ? err.message : 'Invalid QR pairing code.');
      setQrMode('host');
      return;
    }

    setPairing(parsed);
    setQrMode('host'); // reuse live status view
    setQrDataUrl(null);
    setStep('connecting-relay');
    setDetail('Connecting to signaling relay...');

    try {
      const envelope = await getCurrentEnvelope();
      const rawKey = base64ToBytes(parsed.sessionKey);
      const session = new P2PSyncSession('joiner', parsed, rawKey, envelope, {
        onStep: (s, d) => {
          setStep(s);
          if (d) setDetail(d);
        },
        onRemoteVault: async (remoteEnv) => {
          await onRemoteVault(remoteEnv, 'QR P2P Sync');
        },
        onComplete: () => {
          onSyncDone();
        },
        onError: (msg) => {
          setDetail(msg);
        },
      }, turn);
      sessionRef.current = session;
      await session.start();
    } catch (err) {
      setStep('error');
      setDetail(err instanceof Error ? err.message : 'Failed to join pairing session.');
    }
  };

  const handleCopyPairing = async () => {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(pairing));
      setCopiedPairing(true);
      window.setTimeout(() => setCopiedPairing(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleExportDownload = async () => {
    setFileBusy(true);
    setFileMessage(null);
    try {
      const env = await getCurrentEnvelope();
      const name = downloadVaultFile(env);
      onBackupDone();
      setFileMessage({ kind: 'ok', text: `Downloaded encrypted backup: ${name}` });
    } catch (err) {
      setFileMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Export failed.',
      });
    } finally {
      setFileBusy(false);
    }
  };

  const handleExportShare = async () => {
    setFileBusy(true);
    setFileMessage(null);
    try {
      const env = await getCurrentEnvelope();
      const shared = await shareVaultFile(env);
      if (shared) {
        onBackupDone();
        setFileMessage({ kind: 'ok', text: 'Encrypted backup shared successfully.' });
      }
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') {
        setFileMessage({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Share failed.',
        });
      }
    } finally {
      setFileBusy(false);
    }
  };

  const handleImportFile = async (file: File) => {
    setFileBusy(true);
    setFileMessage(null);
    try {
      const env = await parseVaultFile(file);
      await onRemoteVault(env, `File Import (${file.name})`);
      setFileMessage({ kind: 'ok', text: `Imported & processed ${file.name}` });
    } catch (err) {
      setFileMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to import file.',
      });
    } finally {
      setFileBusy(false);
    }
  };

  const activeIdx = stepIndex(step);
  const mins = Math.floor(countdown / 60);
  const secs = countdown % 60;

  return (
    <div
      onClick={() => {
        stopSession();
        onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[calc(100dvh-2rem)] sm:max-h-[88dvh] flex flex-col rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-800 bg-slate-900">
          <div className="flex items-center gap-2 min-w-0">
            <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
            <h2 className="text-base font-semibold text-white truncate">Sync & Backup</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopSession();
              onClose();
            }}
            aria-label="Close sync modal"
            className="shrink-0 p-2 rounded-xl bg-slate-800/90 text-slate-200 hover:text-white hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="shrink-0 grid grid-cols-2 gap-1 p-2 border-b border-slate-800 bg-slate-950/60">
          <button
            type="button"
            onClick={() => setTab('qr')}
            className={`flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'qr'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            QR P2P Sync
          </button>
          <button
            type="button"
            onClick={() => {
              stopSession();
              setQrMode('choose');
              setTab('file');
            }}
            className={`flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'file'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <FileJson className="w-3.5 h-3.5" />
            File Export / Import
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
          {tab === 'qr' && (
            <>
              {qrMode === 'choose' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Zero-trust, single-scan pairing over ephemeral Nostr WebSocket relays. All WebRTC signaling is AES-256-GCM encrypted with the QR session key, and only encrypted vault blobs ever cross the P2P DataChannel.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => void startHosting()}
                      className="flex flex-col items-center gap-2.5 p-5 rounded-2xl border border-slate-700 bg-slate-950/70 hover:border-emerald-500/60 hover:bg-emerald-500/5 transition-all cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-xl bg-emerald-500/15 flex items-center justify-center">
                        <QrCode className="w-6 h-6 text-emerald-400" />
                      </div>
                      <div className="text-center">
                        <p className="text-sm font-semibold text-white">Show QR to Sync</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">Desktop / Host device</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStep('idle');
                        setDetail('');
                        setQrMode('scan');
                      }}
                      className="flex flex-col items-center gap-2.5 p-5 rounded-2xl border border-slate-700 bg-slate-950/70 hover:border-emerald-500/60 hover:bg-emerald-500/5 transition-all cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-xl bg-cyan-500/15 flex items-center justify-center">
                        <ScanLine className="w-6 h-6 text-cyan-400" />
                      </div>
                      <div className="text-center">
                        <p className="text-sm font-semibold text-white">Scan QR to Sync</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">Phone / Scanner device</p>
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {qrMode === 'scan' && (
                <QrScanner
                  onScan={(txt) => void handleScanned(txt)}
                  onCancel={() => setQrMode('choose')}
                />
              )}

              {qrMode === 'host' && (
                <div className="space-y-4">
                  {/* QR code display (for host while waiting) */}
                  {qrDataUrl && (step === 'waiting-scan' || step === 'connecting-relay') && (
                    <div className="flex flex-col items-center gap-3">
                      <div className="p-3 rounded-2xl bg-slate-50 shadow-xl">
                        <img
                          src={qrDataUrl}
                          alt="Kavach sync pairing QR code"
                          className="w-56 h-56 block"
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 rounded-full">
                          Expires in {mins}:{String(secs).padStart(2, '0')}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyPairing}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded-full cursor-pointer"
                        >
                          {copiedPairing ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              Copied!
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy Pairing Code
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Live status steps */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2.5">
                    {STEP_ORDER.map((s, idx) => {
                      const done = step === 'merged' || activeIdx > idx;
                      const current = activeIdx === idx && step !== 'merged' && step !== 'error' && step !== 'expired';
                      return (
                        <div key={s.id} className="flex items-center gap-2.5 text-xs">
                          {done ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : current ? (
                            <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                          ) : (
                            <span className="w-4 h-4 rounded-full border border-slate-700 shrink-0" />
                          )}
                          <span
                            className={
                              done
                                ? 'text-emerald-300 font-medium'
                                : current
                                  ? 'text-white font-medium'
                                  : 'text-slate-500'
                            }
                          >
                            {s.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {detail && (
                    <p
                      className={`text-xs text-center rounded-lg px-3 py-2 border ${
                        step === 'error' || step === 'expired'
                          ? 'text-rose-300 bg-rose-500/10 border-rose-500/30'
                          : step === 'merged'
                            ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                            : 'text-slate-300 bg-slate-800/50 border-slate-700/60'
                      }`}
                    >
                      {detail}
                    </p>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        stopSession();
                        setQrMode('choose');
                        setStep('idle');
                        setDetail('');
                      }}
                      className="flex-1 py-2.5 rounded-xl border border-slate-700 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                    >
                      {step === 'merged' ? 'Done' : 'Cancel'}
                    </button>
                    {(step === 'error' || step === 'expired') && (
                      <button
                        type="button"
                        onClick={() => void startHosting()}
                        className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                      >
                        New QR Session
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'file' && (
            <div className="space-y-4">
              {/* Export */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">Export Encrypted Backup</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Downloads a fresh AES-256-GCM encrypted <code className="text-emerald-300">.vault.json</code> file with a new random 12-byte IV.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {shareSupported && (
                    <button
                      type="button"
                      disabled={fileBusy}
                      onClick={() => void handleExportShare()}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                      Share (Quick Share / AirDrop)
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={fileBusy}
                    onClick={() => void handleExportDownload()}
                    className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60 ${
                      shareSupported
                        ? 'border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100'
                        : 'flex-1 bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    <Download className="w-4 h-4" />
                    Download .vault.json
                  </button>
                </div>
              </div>

              {/* Import */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleImportFile(file);
                }}
                className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                  dragging
                    ? 'border-emerald-400 bg-emerald-500/10'
                    : 'border-slate-700 bg-slate-950/40'
                }`}
              >
                <Upload className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-white">Import & Merge .vault.json</p>
                <p className="text-xs text-slate-400 mt-1">
                  Drag and drop a backup file here, or browse from your device. Uses the lossless merge engine.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.vault.json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImportFile(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={fileBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white cursor-pointer"
                >
                  {fileBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  Choose Backup File
                </button>
              </div>

              {fileMessage && (
                <div
                  className={`rounded-xl px-3.5 py-2.5 text-xs border ${
                    fileMessage.kind === 'ok'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {fileMessage.text}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
