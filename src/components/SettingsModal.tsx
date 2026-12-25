import React, { useState } from 'react';
import { Bell, KeyRound, Loader2, RotateCcw, Settings, Timer, Wifi, X } from 'lucide-react';
import { DEFAULT_RELAYS, type AppSettings } from '../types';

interface SettingsModalProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onChangeMasterPassword: (newPassword: string) => Promise<void>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onChangeMasterPassword,
  onClose,
}) => {
  const [autoLockMinutes, setAutoLockMinutes] = useState(settings.autoLockMinutes);
  const [backupReminderDays, setBackupReminderDays] = useState(settings.backupReminderDays);
  const [relaysText, setRelaysText] = useState(settings.relays.join('\n'));
  const [turnUrl, setTurnUrl] = useState(settings.turn?.url ?? '');
  const [turnUsername, setTurnUsername] = useState(settings.turn?.username ?? '');
  const [turnCredential, setTurnCredential] = useState(settings.turn?.credential ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const parsedRelays = relaysText
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s.startsWith('wss://'));

    if (parsedRelays.length === 0) {
      setMsg({ kind: 'err', text: 'Provide at least one valid wss:// signaling relay URL.' });
      return;
    }

    const trimmedTurnUrl = turnUrl.trim();
    if (trimmedTurnUrl && !/^turns?:/i.test(trimmedTurnUrl)) {
      setMsg({ kind: 'err', text: 'TURN URL must start with turn: or turns:' });
      return;
    }

    setSavingSettings(true);
    try {
      await onUpdateSettings({
        ...settings,
        autoLockMinutes: Math.max(1, Math.min(60, Number(autoLockMinutes) || 3)),
        backupReminderDays: Math.max(0, Math.min(365, Number(backupReminderDays) || 14)),
        relays: parsedRelays,
        turn: trimmedTurnUrl
          ? {
              url: trimmedTurnUrl,
              username: turnUsername.trim() || undefined,
              credential: turnCredential.trim() || undefined,
            }
          : null,
      });
      setMsg({ kind: 'ok', text: 'Settings saved locally in IndexedDB.' });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to save settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (newPassword.length < 8) {
      setMsg({ kind: 'err', text: 'New master password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setMsg({ kind: 'err', text: 'New passwords do not match.' });
      return;
    }
    setChangingPw(true);
    try {
      await onChangeMasterPassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setMsg({
        kind: 'ok',
        text: 'Master password updated! Vault re-encrypted with a fresh salt and IV.',
      });
    } catch (err) {
      setMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to change master password.',
      });
    } finally {
      setChangingPw(false);
    }
  };

  const lastBackupStr = settings.lastBackupAt
    ? new Date(settings.lastBackupAt).toLocaleDateString()
    : 'Never';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[calc(100dvh-2rem)] sm:max-h-[88dvh] flex flex-col rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-800 bg-slate-900">
          <div className="flex items-center gap-2 min-w-0">
            <Settings className="w-4 h-4 text-emerald-400 shrink-0" />
            <h2 className="text-base font-semibold text-white truncate">Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="shrink-0 p-2 rounded-xl bg-slate-800/90 text-slate-200 hover:text-white hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-5">
          {msg && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs border ${
                msg.kind === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {msg.text}
            </div>
          )}

          {/* General & Signaling Settings */}
          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5 mb-1.5">
                  <Timer className="w-3.5 h-3.5 text-emerald-400" />
                  Auto-lock (minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={autoLockMinutes}
                  onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5 mb-1.5">
                  <Bell className="w-3.5 h-3.5 text-amber-400" />
                  Backup reminder (days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={backupReminderDays}
                  onChange={(e) => setBackupReminderDays(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Last backup: {lastBackupStr} (0 disables reminder)
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-cyan-400" />
                  Signaling Relay URLs (one wss:// per line)
                </label>
                <button
                  type="button"
                  onClick={() => setRelaysText(DEFAULT_RELAYS.join('\n'))}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-emerald-400 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>
              <textarea
                rows={4}
                value={relaysText}
                onChange={(e) => setRelaysText(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 focus:border-emerald-500 focus:outline-none resize-none"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Strict CSP allowlists the default Nostr relays in <code className="text-slate-400">index.html</code>. If adding a self-hosted relay, include its origin in the CSP <code className="text-slate-400">connect-src</code> directive.
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 space-y-2.5">
              <div>
                <p className="text-xs font-medium text-slate-300">
                  Optional TURN Server (for mobile data / strict NAT)
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  Traffic stays DTLS + AES-256-GCM encrypted end-to-end; the TURN server only relays ciphertext.
                </p>
              </div>
              <input
                type="text"
                value={turnUrl}
                onChange={(e) => setTurnUrl(e.target.value)}
                placeholder="turn:relay.example.com:3478 (optional)"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={turnUsername}
                  onChange={(e) => setTurnUsername(e.target.value)}
                  placeholder="Username"
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <input
                  type="password"
                  value={turnCredential}
                  onChange={(e) => setTurnCredential(e.target.value)}
                  placeholder="Credential"
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
            >
              {savingSettings ? 'Saving...' : 'Save Preferences'}
            </button>
          </form>

          {/* Change Master Password */}
          <form
            onSubmit={handlePasswordChange}
            className="pt-4 border-t border-slate-800 space-y-3"
          >
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-400" />
              Change Master Password
            </h3>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New master password (min 8 chars)"
              autoComplete="new-password"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new master password"
              autoComplete="new-password"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={changingPw || !newPassword}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-xs font-semibold text-emerald-300 cursor-pointer"
            >
              {changingPw && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Re-encrypt Vault with New Password
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
