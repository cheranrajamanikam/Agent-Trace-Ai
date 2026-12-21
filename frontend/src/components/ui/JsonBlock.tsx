import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { prettyJson } from '../../utils/format';

export const JsonBlock: React.FC<{
  title?: string;
  data: any;
  maxHeight?: string;
  dark?: boolean;
}> = ({ title, data, maxHeight = 'max-h-72', dark = false }) => {
  const [copied, setCopied] = useState(false);
  const formatted = prettyJson(data);

  const handleCopy = () => {
    void navigator.clipboard.writeText(formatted);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className={
        dark
          ? 'overflow-hidden rounded-2xl border border-white/[0.09] bg-[#080b09]/92 text-emerald-50 shadow-glass backdrop-blur-xl'
          : 'overflow-hidden rounded-xl border border-line bg-elevated dark:border-white/[0.08] dark:bg-[#090c0a]/88'
      }
    >
      {title && (
        <div
          className={
            dark
              ? 'flex items-center justify-between border-b border-white/[0.08] bg-white/[0.025] px-4 py-2.5'
              : 'flex items-center justify-between border-b border-line bg-surface/80 px-3.5 py-2 dark:border-white/[0.07] dark:bg-white/[0.025]'
          }
        >
          <span
            className={
              dark
                ? 'font-mono-num text-[11px] font-medium uppercase tracking-wider text-stone-400'
                : 'text-[11px] font-medium uppercase tracking-wider text-ink-muted'
            }
          >
            {title}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className={
              dark
                ? 'inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-0.5 text-[11px] text-stone-300 transition-colors hover:border-emerald-400/40 hover:text-emerald-300'
                : 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-ink-muted transition-colors hover:bg-hover hover:text-ink'
            }
          >
            {copied ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}
      <pre
        className={`overflow-auto p-4 font-mono-num text-xs leading-relaxed ${
          dark ? 'text-stone-200' : 'text-ink-secondary'
        } ${maxHeight}`}
      >
        {formatted}
      </pre>
    </div>
  );
};
