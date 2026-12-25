import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  Trash2,
  X,
} from 'lucide-react';
import type { Credential } from '../types';

interface CredentialDetailProps {
  credential: Credential;
  onCopy: (value: string, label: string) => void;
  onEdit: () => void;
  onDelete: () => Promise<void>;
  onClose: () => void;
}

function formatDateTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export const CredentialDetail: React.FC<CredentialDetailProps> = ({
  credential,
  onCopy,
  onEdit,
  onDelete,
  onClose,
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [revealedHistoryIdx, setRevealedHistoryIdx] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const safeUrl =
    credential.url && /^https?:\/\//i.test(credential.url) ? credential.url : null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[calc(100dvh-2rem)] sm:max-h-[88dvh] flex flex-col rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 border-b border-slate-800 bg-slate-900">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-white truncate">{credential.site}</h2>
            {safeUrl ? (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 truncate max-w-full"
              >
                <span className="truncate">{credential.url}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ) : credential.url ? (
              <p className="text-xs text-slate-400 truncate">{credential.url}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close credential details"
            className="shrink-0 p-2 rounded-xl bg-slate-800/90 text-slate-200 hover:text-white hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Username */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-slate-500">Username</p>
              <p className="text-sm text-slate-100 truncate mt-0.5">
                {credential.username || <span className="text-slate-600">None</span>}
              </p>
            </div>
            {credential.username && (
              <button
                type="button"
                onClick={() => onCopy(credential.username, 'Username')}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer shrink-0"
                title="Copy username (clears in 25s)"
              >
                <Copy className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Password */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-slate-500">Password</p>
              <p className="font-mono text-sm text-emerald-300 break-all mt-0.5">
                {credential.password
                  ? showPassword
                    ? credential.password
                    : '•'.repeat(Math.min(20, Math.max(8, credential.password.length)))
                  : <span className="text-slate-600 font-sans">None</span>}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {credential.password && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopy(credential.password, 'Password')}
                    className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
                    title="Copy password (clears in 25s)"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Notes */}
          {credential.notes && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-slate-500 mb-1">Notes</p>
              <p className="text-sm text-slate-200 whitespace-pre-wrap break-words">
                {credential.notes}
              </p>
            </div>
          )}

          {/* Metadata */}
          <div className="flex items-center gap-4 text-[11px] text-slate-500 px-1">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3" />
              Updated {formatDateTime(credential.updatedAt)}
            </span>
          </div>

          {/* Expandable Version History Timeline */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-slate-200 hover:bg-slate-800/40 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <History className="w-4 h-4 text-emerald-400" />
                Version History
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                  {credential.history.length}
                </span>
              </span>
              {historyOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {historyOpen && (
              <div className="border-t border-slate-800 p-4 space-y-3">
                {credential.history.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-2">
                    No previous versions saved yet.
                  </p>
                ) : (
                  <div className="relative pl-4 border-l border-slate-700 space-y-4">
                    {credential.history.map((item, idx) => {
                      const revealed = revealedHistoryIdx === idx;
                      return (
                        <div key={`${item.changedAt}-${idx}`} className="relative space-y-1.5">
                          <span className="absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-4 ring-slate-950" />
                          <p className="text-[11px] font-medium text-slate-400">
                            {formatDateTime(item.changedAt)}
                          </p>
                          <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400 truncate">
                                User: <span className="text-slate-200">{item.username || '—'}</span>
                              </span>
                              {item.username && (
                                <button
                                  type="button"
                                  onClick={() => onCopy(item.username, 'Previous username')}
                                  className="text-slate-400 hover:text-emerald-400 cursor-pointer"
                                  title="Copy previous username"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400 truncate font-mono">
                                Pass:{' '}
                                <span className="text-emerald-300">
                                  {revealed
                                    ? item.password || '—'
                                    : item.password
                                      ? '••••••••••••'
                                      : '—'}
                                </span>
                              </span>
                              {item.password && (
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setRevealedHistoryIdx(revealed ? null : idx)}
                                    className="text-slate-400 hover:text-slate-200 cursor-pointer"
                                  >
                                    {revealed ? (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onCopy(item.password, 'Previous password')}
                                    className="text-slate-400 hover:text-emerald-400 cursor-pointer"
                                    title="Copy previous password"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                            {item.notes && (
                              <p className="text-slate-400 whitespace-pre-wrap break-words pt-1 border-t border-slate-800">
                                {item.notes}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-t border-slate-800 bg-slate-900">
          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-rose-300">Move to tombstone?</span>
              <button
                type="button"
                onClick={async () => {
                  await onDelete();
                  onClose();
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white cursor-pointer"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </button>
          )}

          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-medium text-white transition-colors cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
            Edit
          </button>
        </div>
      </div>
    </div>
  );
};
