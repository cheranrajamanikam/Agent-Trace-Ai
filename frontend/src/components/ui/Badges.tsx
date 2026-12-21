import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  XCircle,
} from 'lucide-react';
import { classNames } from '../../utils/format';

export const StatusBadge: React.FC<{ status: string; compact?: boolean }> = ({
  status,
  compact = false,
}) => {
  const s = (status || '').toLowerCase();
  let styles =
    'border-stone-400/30 bg-stone-500/10 text-stone-700 dark:text-stone-300';
  let Icon = Clock;

  if (s === 'success' || s === 'passed' || s === 'completed') {
    styles =
      'border-emerald-600/20 bg-emerald-500/12 text-emerald-700 [data-theme=dark]:text-emerald-300';
    Icon = CheckCircle2;
  } else if (s === 'error' || s === 'failed') {
    styles =
      'border-rose-600/20 bg-rose-500/10 text-rose-700 [data-theme=dark]:text-rose-300';
    Icon = XCircle;
  } else if (s === 'timeout') {
    styles =
      'border-amber-600/25 bg-amber-500/12 text-amber-800 [data-theme=dark]:text-amber-300';
    Icon = AlertTriangle;
  } else if (s === 'running') {
    styles =
      'border-sky-600/25 bg-sky-500/12 text-sky-700 [data-theme=dark]:text-sky-300';
    Icon = Loader2;
  }

  return (
    <span
      className={classNames(
        'inline-flex items-center gap-1.5 rounded-full border font-medium capitalize',
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs',
        styles,
      )}
    >
      <Icon
        className={classNames(
          compact ? 'h-3 w-3' : 'h-3.5 w-3.5',
          s === 'running' && 'animate-spin',
        )}
      />
      {s || 'unknown'}
    </span>
  );
};

export const SeverityBadge: React.FC<{ severity: string }> = ({ severity }) => {
  const s = (severity || '').toLowerCase();
  const map: Record<string, string> = {
    critical: 'border-rose-600/25 bg-rose-500/12 text-rose-700',
    high: 'border-orange-600/25 bg-orange-500/12 text-orange-700',
    medium: 'border-amber-600/25 bg-amber-500/12 text-amber-800',
    low: 'border-emerald-600/20 bg-emerald-500/10 text-emerald-700',
    info: 'border-stone-500/25 bg-stone-500/10 text-stone-700',
  };
  return (
    <span
      className={classNames(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
        map[s] || map.info,
      )}
    >
      {s}
    </span>
  );
};

export const SpanTypeBadge: React.FC<{ type: string }> = ({ type }) => {
  const t = (type || 'function').toLowerCase();
  const map: Record<string, string> = {
    agent: 'bg-emerald-500/12 text-emerald-700 border-emerald-600/20',
    llm: 'bg-indigo-500/10 text-indigo-700 border-indigo-600/20',
    tool: 'bg-amber-500/12 text-amber-800 border-amber-600/25',
    retrieval: 'bg-teal-500/12 text-teal-700 border-teal-600/20',
    http: 'bg-sky-500/12 text-sky-700 border-sky-600/20',
    chain: 'bg-emerald-500/10 text-emerald-800 border-emerald-600/20',
    function: 'bg-stone-500/10 text-stone-700 border-stone-500/20',
  };
  return (
    <span
      className={classNames(
        'inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono-num text-[10px] font-medium uppercase tracking-wide',
        map[t] || map.function,
      )}
    >
      {t}
    </span>
  );
};
