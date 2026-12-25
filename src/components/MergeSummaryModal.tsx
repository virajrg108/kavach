import React from 'react';
import { CheckCircle2, GitMerge } from 'lucide-react';
import type { MergeSummary } from '../types';

interface MergeSummaryModalProps {
  summary: MergeSummary;
  onClose: () => void;
}

export const MergeSummaryModal: React.FC<MergeSummaryModalProps> = ({ summary, onClose }) => {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 flex items-center justify-center">
            <GitMerge className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">Merge Complete</h2>
            <p className="text-xs text-slate-400">{summary.sourceLabel}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-center">
            <p className="text-2xl font-bold text-emerald-400">{summary.added}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Added</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-center">
            <p className="text-2xl font-bold text-cyan-400">{summary.updated}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Updated</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-center">
            <p className="text-2xl font-bold text-amber-400">{summary.historyPreserved}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">History Snapshots</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-center">
            <p className="text-2xl font-bold text-rose-400">{summary.deleted}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Deleted</p>
          </div>
        </div>

        <p className="text-xs text-slate-400 text-center flex items-center justify-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          {summary.added} added, {summary.updated} updated, {summary.historyPreserved} history snapshot
          {summary.historyPreserved === 1 ? '' : 's'} preserved, {summary.deleted} deleted
        </p>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  );
};
