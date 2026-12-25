import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  History,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { AppSettings, Credential } from '../types';

interface VaultViewProps {
  entries: Credential[];
  settings: AppSettings;
  storagePersisted: boolean;
  onAdd: () => void;
  onSelect: (entry: Credential) => void;
  onCopy: (value: string, label: string) => void;
  onOpenSync: () => void;
  onOpenSettings: () => void;
  onLock: () => void;
}

export const VaultView: React.FC<VaultViewProps> = ({
  entries,
  settings,
  storagePersisted,
  onAdd,
  onSelect,
  onCopy,
  onOpenSync,
  onOpenSettings,
  onLock,
}) => {
  const [query, setQuery] = useState('');

  const activeEntries = useMemo(() => {
    const alive = entries.filter((e) => e.deletedAt === null);
    alive.sort((a, b) => b.updatedAt - a.updatedAt);
    const q = query.trim().toLowerCase();
    if (!q) return alive;
    return alive.filter(
      (e) =>
        e.site.toLowerCase().includes(q) ||
        e.username.toLowerCase().includes(q) ||
        (e.url ?? '').toLowerCase().includes(q) ||
        (e.notes ?? '').toLowerCase().includes(q)
    );
  }, [entries, query]);

  const backupOverdue = useMemo(() => {
    if (settings.backupReminderDays <= 0 || activeEntries.length === 0) return false;
    if (!settings.lastBackupAt) return true;
    const ageDays = (Date.now() - settings.lastBackupAt) / (1000 * 60 * 60 * 24);
    return ageDays >= settings.backupReminderDays;
  }, [settings.backupReminderDays, settings.lastBackupAt, activeEntries.length]);

  const totalAlive = entries.filter((e) => e.deletedAt === null).length;

  return (
    <div className="min-h-screen flex flex-col bg-slate-950">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-white leading-tight">Kavach</h1>
              <p className="text-[11px] text-slate-400 truncate">
                {totalAlive} {totalAlive === 1 ? 'entry' : 'entries'} · AES-256-GCM
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenSync}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-emerald-300 transition-colors cursor-pointer"
              title="Sync & Backup"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sync</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title="Settings"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLock}
              className="p-2 rounded-xl bg-slate-900 hover:bg-rose-500/15 border border-slate-800 hover:border-rose-500/30 text-slate-300 hover:text-rose-300 transition-colors cursor-pointer"
              title="Lock Vault Now"
              aria-label="Lock Vault"
            >
              <Lock className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-5 space-y-4 pb-24">
        {/* Banners */}
        {!storagePersisted && (
          <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Persistent storage isn&apos;t granted. Keep encrypted <code className="text-amber-100">.vault.json</code> backups.
            </span>
          </div>
        )}

        {backupOverdue && (
          <button
            type="button"
            onClick={onOpenSync}
            className="w-full flex items-center justify-between gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/15 px-3.5 py-2.5 text-xs text-cyan-200 text-left transition-colors cursor-pointer"
          >
            <span>
              {settings.lastBackupAt
                ? `Last encrypted backup was over ${settings.backupReminderDays} days ago.`
                : 'No backup exported yet. Tap to save your encrypted .vault.json.'}
            </span>
            <span className="font-semibold text-cyan-300 shrink-0">Back up →</span>
          </button>
        )}

        {/* Search + Add */}
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search sites, usernames, notes..."
              className="w-full rounded-xl border border-slate-800 bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white transition-colors shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Add</span>
          </button>
        </div>

        {/* Credential List */}
        {activeEntries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center space-y-3">
            <KeyRound className="w-10 h-10 text-slate-600 mx-auto" />
            <div>
              <p className="text-sm font-medium text-slate-200">
                {query ? 'No matching credentials' : 'Your vault is empty'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {query
                  ? 'Try a different search term.'
                  : 'Add your first credential or sync from another device.'}
              </p>
            </div>
            {!query && (
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onAdd}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Credential
                </button>
                <button
                  type="button"
                  onClick={onOpenSync}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync / Import
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {activeEntries.map((entry) => {
              const initial = (entry.site.trim()[0] || '?').toUpperCase();
              return (
                <div
                  key={entry.id}
                  onClick={() => onSelect(entry)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(entry);
                    }
                  }}
                  className="group flex items-center gap-3.5 rounded-2xl border border-slate-800/80 bg-slate-900/70 hover:bg-slate-900 hover:border-slate-700 p-3.5 transition-all cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/10 border border-emerald-500/20 flex items-center justify-center text-sm font-bold text-emerald-300 shrink-0">
                    {initial}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-white truncate">{entry.site}</p>
                      {entry.history.length > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5 rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400 shrink-0"
                          title={`${entry.history.length} previous version(s)`}
                        >
                          <History className="w-2.5 h-2.5" />
                          {entry.history.length}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 truncate mt-0.5">
                      {entry.username || 'No username'}
                    </p>
                  </div>

                  {/* Quick-copy buttons */}
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {entry.username && (
                      <button
                        type="button"
                        onClick={() => onCopy(entry.username, 'Username')}
                        className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                        title="Copy username (clears in 25s)"
                        aria-label={`Copy username for ${entry.site}`}
                      >
                        <User className="w-4 h-4" />
                      </button>
                    )}
                    {entry.password && (
                      <button
                        type="button"
                        onClick={() => onCopy(entry.password, 'Password')}
                        className="p-2 rounded-xl text-emerald-400 hover:text-emerald-200 hover:bg-emerald-500/15 transition-colors cursor-pointer"
                        title="Copy password (clears in 25s)"
                        aria-label={`Copy password for ${entry.site}`}
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};
