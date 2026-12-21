import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pause, Play, Radio, Trash2 } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { formatDuration, formatTimestamp, shortId } from '../utils/format';
import { StatusBadge } from '../components/ui/Badges';
import { EmptyState, PageHeader } from '../components/ui/States';

import type { LiveEvent } from '../types';

export const LiveMonitorPage: React.FC = () => {
  const { streamStatus, liveEvents, clearLiveEvents } = useApp();
  const [paused, setPaused] = useState(false);
  const [frozenEvents, setFrozenEvents] = useState<LiveEvent[]>([]);

  const handleTogglePause = () => {
    setPaused((prev) => {
      if (!prev) {
        setFrozenEvents(liveEvents);
        return true;
      }
      return false;
    });
  };

  const handleClear = () => {
    clearLiveEvents();
    setFrozenEvents([]);
  };

  const displayedEvents = paused ? frozenEvents : liveEvents;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Observability"
        title="Live Monitor"
        subtitle="Real-time Server-Sent Events (SSE) stream of newly ingested traces in your active workspace."
        actions={
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${
                streamStatus === 'connected'
                  ? 'border-emerald-600/25 bg-emerald-500/12 text-accent'
                  : streamStatus === 'connecting'
                    ? 'border-amber-600/25 bg-amber-500/12 text-amber-800 dark:text-amber-300'
                    : 'border-rose-600/25 bg-rose-500/12 text-rose-700 dark:text-rose-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  streamStatus === 'connected'
                    ? 'bg-emerald-400'
                    : streamStatus === 'connecting'
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-rose-400'
                }`}
              />
              {streamStatus === 'connected'
                ? 'SSE Connected'
                : streamStatus === 'connecting'
                  ? 'Reconnecting to backend…'
                  : 'Disconnected'}
            </span>
            <button
              type="button"
              onClick={handleTogglePause}
              className="btn-secondary"
            >
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button type="button" onClick={handleClear} className="btn-ghost border border-line">
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        }
      />

      {displayedEvents.length === 0 ? (
        <EmptyState
          icon={<Radio className="h-5 w-5" />}
          title="Waiting for live trace events…"
          description={
            streamStatus === 'connected'
              ? 'Connected to the FastAPI SSE event broker. Run a Python SDK agent script and incoming traces will appear here instantly.'
              : 'Live SSE connection is currently unavailable. Verify the backend is running on port 8000.'
          }
        />
      ) : (
        <div className="panel divide-y divide-line overflow-hidden">
          {displayedEvents.map((ev, idx) => (
            <div
              key={`${ev.data.trace_id || idx}-${ev.timestamp}`}
              className="flex flex-col gap-2 px-5 py-3.5 hover:bg-hover/40 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={ev.data.status || 'unknown'} compact />
                  <Link
                    to={ev.data.trace_id ? `/traces/${ev.data.trace_id}` : '/traces'}
                    className="text-sm font-medium text-ink hover:text-accent"
                  >
                    {ev.data.name || 'Unnamed Trace'}
                  </Link>
                  <span className="rounded bg-elevated px-1.5 py-0.5 font-mono-num text-[10px] text-ink-muted">
                    {ev.event}
                  </span>
                </div>
                <div className="font-mono-num text-[11px] text-ink-muted">
                  {ev.data.trace_id ? shortId(ev.data.trace_id) : '—'} ·{' '}
                  {ev.data.project_name || 'Project'} · {ev.data.span_count ?? 0} spans
                  {ev.data.model_name ? ` · ${ev.data.model_name}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-4 font-mono-num text-xs text-ink-secondary">
                <span>{formatDuration(ev.data.duration_ms)}</span>
                <span className="text-ink-muted">{formatTimestamp(ev.timestamp)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
