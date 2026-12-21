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
  let styles = 'at-badge-neutral';
  let Icon = Clock;

  if (s === 'success' || s === 'passed' || s === 'completed' || s === 'ok' || s === 'resolved') {
    styles = 'at-badge-emerald';
    Icon = CheckCircle2;
  } else if (s === 'error' || s === 'failed' || s === 'rejected') {
    styles = 'at-badge-rose';
    Icon = XCircle;
  } else if (s === 'timeout' || s === 'warning' || s === 'pending') {
    styles = 'at-badge-amber';
    Icon = AlertTriangle;
  } else if (s === 'running' || s === 'active') {
    styles = 'at-badge-mint';
    Icon = Loader2;
  }

  return (
    <span
      className={classNames(
        'inline-flex items-center gap-1.5 rounded-full font-medium capitalize',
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
    critical: 'at-badge-rose',
    high: 'at-badge-rose',
    medium: 'at-badge-amber',
    low: 'at-badge-emerald',
    info: 'at-badge-neutral',
  };
  return (
    <span
      className={classNames(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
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
    agent: 'at-badge-emerald',
    llm: 'at-badge-mint',
    tool: 'at-badge-amber',
    retrieval: 'at-badge-mint',
    http: 'at-badge-neutral',
    chain: 'at-badge-emerald',
    function: 'at-badge-neutral',
  };
  return (
    <span
      className={classNames(
        'inline-flex items-center rounded-md px-1.5 py-0.5 font-mono-num text-[10px] font-medium uppercase tracking-wide',
        map[t] || map.function,
      )}
    >
      {t}
    </span>
  );
};
