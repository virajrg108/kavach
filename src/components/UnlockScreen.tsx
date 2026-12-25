import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { estimatePasswordStrength } from '../lib/crypto';
import { parseVaultFile } from '../lib/backup';
import type { VaultEnvelope } from '../types';

interface UnlockScreenProps {
  mode: 'setup' | 'unlock';
  storagePersisted: boolean;
  storageSupported: boolean;
  onSetup: (password: string) => Promise<void>;
  onUnlock: (password: string) => Promise<void>;
  onImportInitial: (envelope: VaultEnvelope, password: string) => Promise<void>;
}

export const UnlockScreen: React.FC<UnlockScreenProps> = ({
  mode,
  storagePersisted,
  storageSupported,
  onSetup,
  onUnlock,
  onImportInitial,
}) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importingEnvelope, setImportingEnvelope] = useState<VaultEnvelope | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const strength = estimatePasswordStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!password) {
      setError('Please enter a master password.');
      return;
    }

    if (importingEnvelope) {
      setBusy(true);
      try {
        await onImportInitial(importingEnvelope, password);
        setPassword('');
        setImportingEnvelope(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Incorrect password or corrupted vault.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === 'setup') {
      if (password.length < 8) {
        setError('Use at least 8 characters for your master password.');
        return;
      }
      if (password !== confirm) {
        setError('Passwords do not match.');
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'setup') {
        await onSetup(password);
      } else {
        await onUnlock(password);
      }
      setPassword('');
      setConfirm('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : mode === 'unlock'
            ? 'Incorrect master password.'
            : 'Failed to create vault.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const env = await parseVaultFile(file);
      setImportingEnvelope(env);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid backup file.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.12),_transparent_55%)]">
      <div className="w-full max-w-md space-y-5">
        {/* Brand */}
        <div className="text-center space-y-2">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shadow-lg shadow-emerald-950/50">
            <ShieldCheck className="w-8 h-8 text-emerald-400" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Kavach</h1>
          <p className="text-sm text-slate-400">
            Local-first, zero-knowledge password vault
          </p>
        </div>

        {/* Persistent storage warning */}
        {!storagePersisted && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-amber-100">Persistent storage not granted</p>
              <p className="text-amber-200/80 mt-0.5">
                {storageSupported
                  ? 'Your browser may clear IndexedDB under low disk space. Export regular .vault.json backups or install Kavach as a PWA.'
                  : 'This browser does not support Persistent Storage API. Export regular .vault.json backups.'}
              </p>
            </div>
          </div>
        )}

        {/* Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-800 bg-slate-900/90 backdrop-blur p-6 shadow-2xl space-y-4"
        >
          <div>
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400" />
              {importingEnvelope
                ? 'Unlock Imported Backup'
                : mode === 'setup'
                  ? 'Create Your Vault'
                  : 'Unlock Vault'}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {importingEnvelope
                ? 'Enter the master password that encrypted this .vault.json backup.'
                : mode === 'setup'
                  ? 'Your master password derives the AES-256-GCM key via Argon2id (64 MiB). It is never stored anywhere.'
                  : 'Enter your master password to decrypt your local IndexedDB vault in memory.'}
            </p>
          </div>

          <div className="space-y-3">
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Master password"
                autoFocus
                autoComplete={mode === 'setup' && !importingEnvelope ? 'new-password' : 'current-password'}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 pr-11 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {mode === 'setup' && !importingEnvelope && (
              <>
                <div className="flex items-center gap-2 px-1">
                  <div className="flex-1 grid grid-cols-4 gap-1 h-1.5">
                    {[1, 2, 3, 4].map((lvl) => (
                      <div
                        key={lvl}
                        className={`rounded-full ${
                          strength.score >= lvl ? strength.color : 'bg-slate-800'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] text-slate-400">{strength.label}</span>
                </div>

                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Confirm master password"
                  autoComplete="new-password"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-4 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {mode === 'setup' && !importingEnvelope
                  ? 'Deriving key & encrypting...'
                  : 'Decrypting with Argon2id...'}
              </>
            ) : importingEnvelope ? (
              'Import & Unlock Vault'
            ) : mode === 'setup' ? (
              'Create Encrypted Vault'
            ) : (
              'Unlock Vault'
            )}
          </button>

          {mode === 'setup' && (
            <div className="pt-2 border-t border-slate-800">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.vault.json,application/json"
                className="hidden"
                onChange={handleFilePick}
              />
              {importingEnvelope ? (
                <button
                  type="button"
                  onClick={() => {
                    setImportingEnvelope(null);
                    setError(null);
                  }}
                  className="w-full text-center text-xs text-slate-400 hover:text-slate-200 py-1 cursor-pointer"
                >
                  Cancel import & create a new vault instead
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-700 hover:border-slate-600 bg-slate-800/50 hover:bg-slate-800 px-4 py-2.5 text-xs font-medium text-slate-300 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Restore from .vault.json backup
                </button>
              )}
            </div>
          )}
        </form>

        <p className="text-center text-[11px] text-slate-500">
          Zero servers · Zero analytics · Argon2id + AES-256-GCM · Offline PWA
        </p>
      </div>
    </div>
  );
};
