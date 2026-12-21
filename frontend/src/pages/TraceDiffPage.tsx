import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, GitCompare } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import type { TraceDiffResponse, TraceSummary } from '../types';
import { formatDuration, shortId } from '../utils/format';
import { SpanTypeBadge, StatusBadge } from '../components/ui/Badges';
import { EmptyState, LoadingState, PageHeader } from '../components/ui/States';

export const TraceDiffPage: React.FC = () => {
  const { selectedProjectId } = useApp();
  const [searchParams] = useSearchParams();
  const [traces, setTraces] = useState<TraceSummary[]>([]);
  const [traceAId, setTraceAId] = useState(searchParams.get('traceA') || '');
  const [traceBId, setTraceBId] = useState(searchParams.get('traceB') || '');
  const [diff, setDiff] = useState<TraceDiffResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .listTraces({ project_id: selectedProjectId || undefined, page_size: 50 })
      .then((res) => {
        if (!active) return;
        setTraces(res.items);
        if (res.items.length >= 2) {
          setTraceAId((curr) => curr || res.items[1].id);
          setTraceBId((curr) => curr || res.items[0].id);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedProjectId]);

  const handleCompare = async (aId = traceAId, bId = traceBId) => {
    if (!aId || !bId) return;
    setComparing(true);
    setError(null);
    try {
      const res = await api.diffTraces(aId, bId);
      setDiff(res);
    } catch (err: any) {
      setError(err?.message || 'Could not compare selected traces.');
    } finally {
      setComparing(false);
    }
  };

  useEffect(() => {
    if (traceAId && traceBId && traceAId !== traceBId) {
      void handleCompare(traceAId, traceBId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traceAId, traceBId]);

  if (loading) return <LoadingState label="Loading traces for comparison…" />;

  if (traces.length < 2) {
    return (
      <div>
        <PageHeader
          title="Trace Diff"
          subtitle="Compare two recorded agent executions side-by-side."
        />
        <EmptyState
          icon={<GitCompare className="h-5 w-5" />}
          title="Need at least two traces to compare"
          description="Run the compare_v1_v2_agents.py example or ingest two traces to inspect execution path, latency, tool, and payload differences."
          action={
            <Link to="/settings" className="btn-primary">
              Configure SDK
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Debugging"
        title="Trace Diff"
        subtitle="Compare execution paths, spans, tools, latency, errors, and payloads between two recorded traces."
      />

      <div className="panel grid grid-cols-1 gap-4 p-5 lg:grid-cols-12 lg:items-end">
        <div className="lg:col-span-5">
          <label htmlFor="diff-a" className="label-text">
            Baseline Trace (A)
          </label>
          <select
            id="diff-a"
            value={traceAId}
            onChange={(e) => setTraceAId(e.target.value)}
            className="input-field"
          >
            {traces.map((t) => (
              <option key={t.id} value={t.id}>
                [{t.status.toUpperCase()}] {t.name} ({shortId(t.id)} · {formatDuration(t.duration_ms)})
              </option>
            ))}
          </select>
        </div>

        <div className="hidden justify-center pb-2 text-ink-muted lg:col-span-1 lg:flex">
          <ArrowRight className="h-4 w-4" />
        </div>

        <div className="lg:col-span-4">
          <label htmlFor="diff-b" className="label-text">
            Candidate Trace (B)
          </label>
          <select
            id="diff-b"
            value={traceBId}
            onChange={(e) => setTraceBId(e.target.value)}
            className="input-field"
          >
            {traces.map((t) => (
              <option key={t.id} value={t.id}>
                [{t.status.toUpperCase()}] {t.name} ({shortId(t.id)} · {formatDuration(t.duration_ms)})
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <button
            type="button"
            disabled={comparing || !traceAId || !traceBId}
            onClick={() => void handleCompare()}
            className="btn-primary w-full"
          >
            <GitCompare className="h-3.5 w-3.5" />
            {comparing ? 'Diffing…' : 'Compare'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {diff && (
        <div className="space-y-6">
          {/* Delta KPIs */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="panel p-4">
              <div className="text-xs text-ink-muted">Status Change</div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <StatusBadge status={diff.trace_a.status} compact />
                <ArrowRight className="h-3 w-3 text-ink-muted" />
                <StatusBadge status={diff.trace_b.status} compact />
              </div>
            </div>

            <div className="panel p-4">
              <div className="text-xs text-ink-muted">Duration Delta</div>
              <div
                className={`mt-2 font-mono-num text-xl font-semibold ${
                  diff.duration_delta_ms !== null && diff.duration_delta_ms < 0
                    ? 'text-accent'
                    : diff.duration_delta_ms !== null && diff.duration_delta_ms > 0
                      ? 'text-rose-600 dark:text-rose-300'
                      : 'text-ink'
                }`}
              >
                {diff.duration_delta_ms !== null
                  ? `${diff.duration_delta_ms > 0 ? '+' : ''}${formatDuration(Math.abs(diff.duration_delta_ms))}${diff.duration_delta_ms < 0 ? ' faster' : diff.duration_delta_ms > 0 ? ' slower' : ''}`
                  : '—'}
              </div>
            </div>

            <div className="panel p-4">
              <div className="text-xs text-ink-muted">Error Spans Delta</div>
              <div
                className={`mt-2 font-mono-num text-xl font-semibold ${
                  diff.error_count_delta < 0
                    ? 'text-emerald-400'
                    : diff.error_count_delta > 0
                      ? 'text-rose-400'
                      : 'text-ink'
                }`}
              >
                {diff.error_count_delta > 0 ? `+${diff.error_count_delta}` : diff.error_count_delta}
              </div>
            </div>

            <div className="panel p-4">
              <div className="text-xs text-ink-muted">Tools Added / Removed</div>
              <div className="mt-2 font-mono-num text-xs">
                <span className="text-emerald-400">+{diff.tools_added.length}</span> /{' '}
                <span className="text-rose-400">-{diff.tools_removed.length}</span>
              </div>
              {(diff.tools_added.length > 0 || diff.tools_removed.length > 0) && (
                <div className="mt-1 truncate font-mono-num text-[10px] text-ink-muted">
                  {[...diff.tools_added.map((t) => `+${t}`), ...diff.tools_removed.map((t) => `-${t}`)].join(' ')}
                </div>
              )}
            </div>
          </div>

          {/* Path Summary */}
          <div className="panel p-4">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Execution Path Summary
            </h2>
            <ul className="space-y-1 text-xs text-ink-secondary">
              {diff.path_summary.map((line, idx) => (
                <li key={idx} className="font-mono-num">
                  • {line}
                </li>
              ))}
            </ul>
          </div>

          {/* Span Diff Table */}
          <div className="panel overflow-hidden">
            <div className="border-b border-line px-4 py-3 text-sm font-semibold text-ink">
              Span-by-Span Comparison
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-elevated/50 text-[11px] uppercase text-ink-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Span</th>
                    <th className="px-3 py-2.5 font-medium">Change</th>
                    <th className="px-3 py-2.5 font-medium">Status (A → B)</th>
                    <th className="px-3 py-2.5 font-medium text-right">Duration A</th>
                    <th className="px-3 py-2.5 font-medium text-right">Duration B</th>
                    <th className="px-4 py-2.5 font-medium text-right">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {diff.span_diffs.map((sd) => {
                    const badgeStyle =
                      sd.change_status === 'added'
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                        : sd.change_status === 'removed'
                          ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                          : sd.change_status === 'modified'
                            ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                            : 'bg-slate-500/10 text-ink-muted border-line';
                    return (
                      <tr key={sd.key}>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <SpanTypeBadge type={sd.span_type} />
                            <span className="font-medium text-ink">{sd.key}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${badgeStyle}`}
                          >
                            {sd.change_status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono-num text-ink-secondary">
                          {sd.status_a || '—'} → {sd.status_b || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-num text-ink-secondary">
                          {formatDuration(sd.duration_a_ms)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-num text-ink-secondary">
                          {formatDuration(sd.duration_b_ms)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num">
                          {sd.duration_delta_ms !== null ? (
                            <span
                              className={
                                sd.duration_delta_ms < 0
                                  ? 'text-emerald-400'
                                  : sd.duration_delta_ms > 0
                                    ? 'text-rose-400'
                                    : 'text-ink-muted'
                              }
                            >
                              {sd.duration_delta_ms > 0 ? '+' : ''}
                              {Math.round(sd.duration_delta_ms)} ms
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payload diffs */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {[
              { title: 'Trace Input Changes', items: diff.input_changes },
              { title: 'Trace Output Changes', items: diff.output_changes },
            ].map((block) => (
              <div key={block.title} className="panel p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  {block.title} ({block.items.length})
                </h3>
                {block.items.length === 0 ? (
                  <p className="text-xs text-ink-muted">Identical payloads.</p>
                ) : (
                  <div className="space-y-2">
                    {block.items.map((c, i) => (
                      <div
                        key={i}
                        className="rounded-md border border-line bg-canvas p-2.5 font-mono-num text-[11px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-ink">{c.path}</span>
                          <span className="uppercase text-ink-muted">{c.change_type}</span>
                        </div>
                {c.before !== undefined && (
                          <div className="mt-1 text-rose-600 dark:text-rose-300">- {JSON.stringify(c.before)}</div>
                        )}
                        {c.after !== undefined && (
                          <div className="mt-0.5 text-accent">+ {JSON.stringify(c.after)}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
