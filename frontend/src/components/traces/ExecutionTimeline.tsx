import React, { useMemo } from 'react';
import { AlertCircle } from 'lucide-react';
import type { Span } from '../../types';
import { classNames, formatDuration } from '../../utils/format';
import { SpanTypeBadge } from '../ui/Badges';

interface SpanNode {
  span: Span;
  depth: number;
}

function buildOrderedTree(spans: Span[]): SpanNode[] {
  const byId = new Set(spans.map((s) => s.id));
  const childrenMap = new Map<string | null, Span[]>();
  for (const s of spans) {
    const parent = s.parent_span_id && byId.has(s.parent_span_id) ? s.parent_span_id : null;
    const list = childrenMap.get(parent) || [];
    list.push(s);
    childrenMap.set(parent, list);
  }
  for (const list of childrenMap.values()) {
    list.sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
  }

  const ordered: SpanNode[] = [];
  const visit = (parentId: string | null, depth: number) => {
    const list = childrenMap.get(parentId) || [];
    for (const span of list) {
      ordered.push({ span, depth });
      visit(span.id, depth + 1);
    }
  };
  visit(null, 0);
  return ordered;
}

const barColor = (span: Span): string => {
  if (span.status === 'error') return 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.45)]';
  if (span.status === 'timeout') return 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.4)]';
  switch (span.span_type) {
    case 'llm':
      return 'bg-emerald-300 shadow-[0_0_10px_rgba(110,231,183,0.35)]';
    case 'tool':
      return 'bg-amber-400/90';
    case 'retrieval':
      return 'bg-teal-400/90';
    case 'agent':
      return 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.4)]';
    default:
      return 'bg-stone-400 dark:bg-stone-400/75';
  }
};

export const ExecutionTimeline: React.FC<{
  spans: Span[];
  traceStartTime: string;
  traceDurationMs: number | null;
  selectedSpanId: string | null;
  onSelectSpan: (span: Span) => void;
}> = ({ spans, traceStartTime, traceDurationMs, selectedSpanId, onSelectSpan }) => {
  const ordered = useMemo(() => buildOrderedTree(spans), [spans]);

  const { originMs, totalMs } = useMemo(() => {
    if (spans.length === 0) {
      return { originMs: new Date(traceStartTime).getTime(), totalMs: traceDurationMs || 1 };
    }
    let minStart = new Date(traceStartTime).getTime();
    let maxEnd = minStart + (traceDurationMs || 0);
    for (const s of spans) {
      const st = new Date(s.start_time).getTime();
      const et = s.end_time ? new Date(s.end_time).getTime() : st + (s.duration_ms || 0);
      if (st < minStart) minStart = st;
      if (et > maxEnd) maxEnd = et;
    }
    return { originMs: minStart, totalMs: Math.max(1, maxEnd - minStart) };
  }, [spans, traceStartTime, traceDurationMs]);

  if (spans.length === 0) {
    return (
      <div className="panel p-6 text-center text-sm text-ink-secondary">
        No child spans were recorded for this trace.
      </div>
    );
  }

  return (
    <div className="panel overflow-hidden">
      <div className="grid grid-cols-12 border-b border-line bg-elevated px-4 py-2.5 font-mono-num text-[10.5px] font-medium uppercase tracking-wider text-ink-muted dark:border-white/[0.08] dark:bg-white/[0.025]">
        <div className="col-span-5">Span</div>
        <div className="col-span-2 pr-3 text-right">Duration</div>
        <div className="col-span-5 flex items-center justify-between">
          <span>0 ms</span>
          <span>{formatDuration(totalMs / 2)}</span>
          <span>{formatDuration(totalMs)}</span>
        </div>
      </div>

      <div className="divide-y divide-line dark:divide-white/[0.06]">
        {ordered.map(({ span, depth }) => {
          const st = new Date(span.start_time).getTime();
          const dur = span.duration_ms ?? (span.end_time ? new Date(span.end_time).getTime() - st : 0);
          const leftPct = Math.max(0, Math.min(97, ((st - originMs) / totalMs) * 100));
          const widthPct = Math.max(2, Math.min(100 - leftPct, (dur / totalMs) * 100));
          const isSelected = selectedSpanId === span.id;
          const isFailed = span.status === 'error' || span.status === 'timeout';

          return (
            <button
              key={span.id}
              type="button"
              onClick={() => onSelectSpan(span)}
              className={classNames(
                'grid w-full grid-cols-12 items-center px-4 py-3 text-left transition-colors',
                isSelected ? 'bg-accent-soft' : 'hover:bg-elevated/70 dark:hover:bg-white/[0.03]',
                isFailed && !isSelected && 'bg-rose-500/[0.045]',
              )}
            >
              <div
                className="col-span-5 flex min-w-0 items-center gap-2 pr-2"
                style={{ paddingLeft: `${Math.min(depth, 5) * 16}px` }}
              >
                {depth > 0 && (
                  <span className="h-3 w-2 shrink-0 rounded-bl border-b border-l border-line-strong" />
                )}
                <SpanTypeBadge type={span.span_type} />
                <span
                  className={classNames(
                    'truncate text-xs font-medium',
                    isFailed ? 'text-rose-600 dark:text-rose-300' : 'text-ink',
                  )}
                  title={span.name}
                >
                  {span.name}
                </span>
                {isFailed && <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />}
              </div>

              <div className="col-span-2 pr-3 text-right font-mono-num text-xs text-ink-secondary">
                {formatDuration(span.duration_ms)}
              </div>

              <div className="col-span-5">
                <div className="relative h-5 w-full rounded-full bg-canvas dark:bg-white/[0.045]">
                  <div
                    className={classNames(
                      'absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full transition-all',
                      barColor(span),
                      isSelected && 'ring-2 ring-emerald-400/55',
                    )}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
