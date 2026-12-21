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
  let styles = 'border-slate-500/30 bg-slate-500/10 text-slate-300';
  let Icon = Clock;

  if (s === 'success' || s === 'passed' || s === 'completed') {
    styles = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400';
    Icon = CheckCircle2;
  } else if (s === 'error' || s === 'failed') {
    styles = 'border-rose-500/30 bg-rose-500/10 text-rose-400';
    Icon = XCircle;
  } else if (s === 'timeout') {
    styles = 'border-amber-500/30 bg-amber-500/10 text-amber-400';
    Icon = AlertTriangle;
  } else if (s === 'running') {
    styles = 'border-sky-500/30 bg-sky-500/10 text-sky-400';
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
      <Icon className={classNames(compact ? 'h-3 w-3' : 'h-3.5 w-3.5', s === 'running' && 'animate-spin')} />
      {s || 'unknown'}
    </span>
  );
};

export const SeverityBadge: React.FC<{ severity: string }> = ({ severity }) => {
  const s = (severity || '').toLowerCase();
  const map: Record<string, string> = {
    critical: 'border-rose-500/40 bg-rose-500/15 text-rose-400',
    high: 'border-orange-500/40 bg-orange-500/15 text-orange-400',
    medium: 'border-amber-500/40 bg-amber-500/15 text-amber-400',
    low: 'border-sky-500/30 bg-sky-500/10 text-sky-400',
    info: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
  };
  return (
    <span
      className={classNames(
        'inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide',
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
    agent: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
    llm: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
    tool: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    retrieval: 'bg-teal-500/15 text-teal-400 border-teal-500/30',
    http: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
    chain: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
    function: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  };
  return (
    <span
      className={classNames(
        'inline-flex items-center rounded border px-1.5 py-0.5 font-mono-num text-[10px] font-medium uppercase',
        map[t] || map.function,
      )}
    >
      {t}
    </span>
  );
};
