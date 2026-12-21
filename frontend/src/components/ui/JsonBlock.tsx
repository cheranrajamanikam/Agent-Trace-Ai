import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { prettyJson } from '../../utils/format';

export const JsonBlock: React.FC<{
  title?: string;
  data: any;
  maxHeight?: string;
}> = ({ title, data, maxHeight = 'max-h-72' }) => {
  const [copied, setCopied] = useState(false);
  const formatted = prettyJson(data);

  const handleCopy = () => {
    void navigator.clipboard.writeText(formatted);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="overflow-hidden rounded-md border border-line bg-canvas">
      {title && (
        <div className="flex items-center justify-between border-b border-line bg-elevated/60 px-3 py-1.5">
          <span className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
            {title}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-hover hover:text-ink"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}
      <pre
        className={`overflow-auto p-3 font-mono-num text-xs leading-relaxed text-ink-secondary ${maxHeight}`}
      >
        {formatted}
      </pre>
    </div>
  );
};
