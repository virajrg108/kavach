import React, { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { estimatePasswordStrength, generatePassword } from '../lib/crypto';
import type { PasswordGenOptions } from '../types';

interface PasswordGeneratorProps {
  onUse: (password: string) => void;
  initialLength?: number;
}

export const PasswordGenerator: React.FC<PasswordGeneratorProps> = ({
  onUse,
  initialLength = 20,
}) => {
  const [options, setOptions] = useState<PasswordGenOptions>({
    length: initialLength,
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
    excludeAmbiguous: false,
  });
  const [generated, setGenerated] = useState('');

  const regenerate = useCallback((opts: PasswordGenOptions) => {
    setGenerated(generatePassword(opts));
  }, []);

  useEffect(() => {
    regenerate(options);
  }, [options, regenerate]);

  const strength = estimatePasswordStrength(generated);

  const toggle = (key: keyof Omit<PasswordGenOptions, 'length'>) => {
    setOptions((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.uppercase && !next.lowercase && !next.numbers && !next.symbols) {
        return prev;
      }
      return next;
    });
  };

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5 space-y-3">
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate rounded-lg bg-slate-950 px-3 py-2 font-mono text-sm text-emerald-300 border border-slate-800">
          {generated}
        </code>
        <button
          type="button"
          onClick={() => regenerate(options)}
          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
          title="Regenerate"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onUse(generated)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          Use
        </button>
      </div>

      {/* Strength indicator */}
      <div className="flex items-center gap-2">
        <div className="flex-1 grid grid-cols-4 gap-1 h-1.5">
          {[1, 2, 3, 4].map((lvl) => (
            <div
              key={lvl}
              className={`rounded-full transition-colors ${
                strength.score >= lvl ? strength.color : 'bg-slate-800'
              }`}
            />
          ))}
        </div>
        <span className="text-[11px] font-medium text-slate-400 w-18 text-right">
          {strength.label}
        </span>
      </div>

      {/* Length slider */}
      <div className="flex items-center gap-3">
        <label className="text-xs text-slate-300 whitespace-nowrap">
          Length: <span className="font-mono font-semibold text-white">{options.length}</span>
        </label>
        <input
          type="range"
          min={8}
          max={64}
          value={options.length}
          onChange={(e) => setOptions((p) => ({ ...p, length: Number(e.target.value) }))}
          className="flex-1 accent-emerald-500 cursor-pointer"
        />
      </div>

      {/* Character-set toggles */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ['uppercase', 'A-Z'],
            ['lowercase', 'a-z'],
            ['numbers', '0-9'],
            ['symbols', '!@#'],
            ['excludeAmbiguous', 'No 0/O/l/1'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => toggle(key)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
              options[key]
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
};
