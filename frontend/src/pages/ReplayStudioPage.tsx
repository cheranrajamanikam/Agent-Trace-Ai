import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, History, Play, ShieldAlert, Wrench } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api, ApiError } from '../services/api';
import type { ReplayRecord, TraceDetail, TraceSummary } from '../types';
import { formatDuration, formatTimestamp, shortId } from '../utils/format';
import { SpanTypeBadge, StatusBadge } from '../components/ui/Badges';
import { JsonBlock } from '../components/ui/JsonBlock';
import { EmptyState, LoadingState, PageHeader } from '../components/ui/States';

type Mode = 'recorded_reconstruction' | 'simulated_execution' | 'live_reexecution';

export const ReplayStudioPage: React.FC = () => {
  const { selectedProjectId, projects } = useApp();
  const [searchParams] = useSearchParams();
  const [traces, setTraces] = useState<TraceSummary[]>([]);
  const [selectedTraceId, setSelectedTraceId] = useState(searchParams.get('traceId') || '');
  const [traceDetail, setTraceDetail] = useState<TraceDetail | null>(null);
  const [mode, setMode] = useState<Mode>('recorded_reconstruction');
  const [inputOverrideText, setInputOverrideText] = useState('');
  const [spanOverrides, setSpanOverrides] = useState<
    Record<string, { enabled: boolean; status: string; outputText: string; durationMs: string }>
  >({});
  const [confirmLive, setConfirmLive] = useState(false);
  const [notes, setNotes] = useState('');
  const [result, setResult] = useState<ReplayRecord | null>(null);
  const [history, setHistory] = useState<ReplayRecord[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .listTraces({ project_id: selectedProjectId || undefined, page_size: 50 })
      .then((res) => {
        if (!active) return;
        setTraces(res.items);
        if (!selectedTraceId && res.items.length > 0) {
          const preferred = res.items.find((t) => t.status === 'error') || res.items[0];
          setSelectedTraceId(preferred.id);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProjectId]);

  const loadSelectedTrace = useCallback(async (tid: string) => {
    if (!tid) return;
    setError(null);
    const [detail, replays] = await Promise.all([api.getTrace(tid), api.listReplays(tid)]);
    setTraceDetail(detail);
    setHistory(replays);
    setResult(replays[0] || null);
    setInputOverrideText('');
    const initOverrides: Record<
      string,
      { enabled: boolean; status: string; outputText: string; durationMs: string }
    > = {};
    for (const s of detail.spans) {
      initOverrides[s.id] = {
        enabled: s.status === 'error' || s.status === 'timeout',
        status: 'success',
        outputText: JSON.stringify({ simulated: true, recovered: true }),
        durationMs: s.duration_ms ? String(Math.round(s.duration_ms)) : '50',
      };
    }
    setSpanOverrides(initOverrides);
  }, []);

  useEffect(() => {
    if (selectedTraceId) void loadSelectedTrace(selectedTraceId);
  }, [selectedTraceId, loadSelectedTrace]);

  const activeProject = projects.find((p) => p.id === traceDetail?.project_id);

  const handleRunReplay = async () => {
    if (!traceDetail) return;
    setError(null);
    setRunning(true);
    try {
      let inputOverrides: Record<string, any> | null = null;
      if (mode !== 'recorded_reconstruction' && inputOverrideText.trim()) {
        try {
          inputOverrides = JSON.parse(inputOverrideText);
        } catch {
          throw new Error('Input overrides must be valid JSON.');
        }
      }

      const payloadOverrides: Record<string, any> = {};
      if (mode === 'simulated_execution') {
        for (const [spanId, cfg] of Object.entries(spanOverrides)) {
          if (!cfg.enabled) continue;
          let parsedOut: any = undefined;
          if (cfg.outputText.trim()) {
            try {
              parsedOut = JSON.parse(cfg.outputText);
            } catch {
              parsedOut = cfg.outputText;
            }
          }
          payloadOverrides[spanId] = {
            status: cfg.status,
            output_data: parsedOut,
            duration_ms: cfg.durationMs ? Number(cfg.durationMs) : undefined,
          };
        }
      }

      const rec = await api.replayTrace(traceDetail.id, {
        mode,
        input_overrides: inputOverrides,
        span_overrides: payloadOverrides,
        confirm_live_execution: confirmLive,
        notes: notes.trim() || undefined,
      });
      setResult(rec);
      setHistory((prev) => [rec, ...prev]);
    } catch (err: any) {
      setError(err instanceof ApiError ? err.message : err?.message || 'Replay failed.');
    } finally {
      setRunning(false);
    }
  };

  if (loading) return <LoadingState label="Loading traces for Replay Studio…" />;

  if (traces.length === 0) {
    return (
      <div>
        <PageHeader
          title="Replay Studio"
          subtitle="Reconstruct recorded traces, simulate fixes deterministically, or trigger authorized live replays."
        />
        <EmptyState
          icon={<Play className="h-5 w-5" />}
          title="No traces available to replay"
          description="Record at least one trace with the Python SDK before opening Replay Studio."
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
        title="Replay Studio"
        subtitle="Explicitly separated modes: never claims a recorded reconstruction was re-executed."
      />

      {/* Trace & Mode Picker */}
      <div className="panel space-y-4 p-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <label htmlFor="replay-trace-select" className="label-text">
              Source Trace
            </label>
            <select
              id="replay-trace-select"
              value={selectedTraceId}
              onChange={(e) => setSelectedTraceId(e.target.value)}
              className="input-field"
            >
              {traces.map((t) => (
                <option key={t.id} value={t.id}>
                  [{t.status.toUpperCase()}] {t.name} ({shortId(t.id)} · {formatDuration(t.duration_ms)})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-7">
            <div className="label-text">Replay Mode</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                { id: 'recorded_reconstruction', label: '1. Recorded Reconstruction', icon: History },
                { id: 'simulated_execution', label: '2. Simulated Execution', icon: Wrench },
                { id: 'live_reexecution', label: '3. Authorized Live', icon: ShieldAlert },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMode(m.id as Mode);
                    setError(null);
                  }}
                  className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                    mode === m.id
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink'
                  }`}
                >
                  <m.icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{m.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Mode-specific controls */}
        {mode === 'recorded_reconstruction' && (
          <div className="rounded-xl border border-emerald-600/20 bg-emerald-500/[0.06] px-4 py-3 text-xs text-accent-ink">
            Reconstructs the exact stored execution timeline from the database.{' '}
            <strong>No tools, external APIs, or LLM calls will be executed.</strong>
          </div>
        )}

        {mode === 'simulated_execution' && traceDetail && (
          <div className="space-y-4 rounded-md border border-line bg-canvas/60 p-4">
            <div className="text-xs text-ink-secondary">
              Override inputs or mock specific span outputs/statuses to simulate how the agent
              behaves without executing real tool calls.
            </div>

            <div>
              <label htmlFor="sim-input-override" className="label-text">
                Optional Input Overrides (JSON object)
              </label>
              <textarea
                id="sim-input-override"
                rows={2}
                value={inputOverrideText}
                onChange={(e) => setInputOverrideText(e.target.value)}
                placeholder='{"postal_code": "10001"}'
                className="input-field font-mono-num text-xs"
              />
            </div>

            <div className="space-y-2">
              <div className="label-text">Span Mock Overrides</div>
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {traceDetail.spans.map((s) => {
                  const cfg = spanOverrides[s.id] || {
                    enabled: false,
                    status: 'success',
                    outputText: '{}',
                    durationMs: '50',
                  };
                  return (
                    <div
                      key={s.id}
                      className="rounded-md border border-line bg-surface p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 font-medium text-ink">
                          <input
                            type="checkbox"
                            checked={cfg.enabled}
                            onChange={(e) =>
                              setSpanOverrides((prev) => ({
                                ...prev,
                                [s.id]: { ...cfg, enabled: e.target.checked },
                              }))
                            }
                            className="rounded border-line accent-emerald-600"
                          />
                          <SpanTypeBadge type={s.span_type} />
                          <span>{s.name}</span>
                        </label>
                        <StatusBadge status={s.status} compact />
                      </div>
                      {cfg.enabled && (
                        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
                          <select
                            aria-label={`Simulated status for ${s.name}`}
                            value={cfg.status}
                            onChange={(e) =>
                              setSpanOverrides((prev) => ({
                                ...prev,
                                [s.id]: { ...cfg, status: e.target.value },
                              }))
                            }
                            className="input-field text-xs"
                          >
                            <option value="success">success</option>
                            <option value="error">error</option>
                            <option value="timeout">timeout</option>
                          </select>
                          <input
                            type="number"
                            aria-label={`Simulated duration for ${s.name}`}
                            value={cfg.durationMs}
                            onChange={(e) =>
                              setSpanOverrides((prev) => ({
                                ...prev,
                                [s.id]: { ...cfg, durationMs: e.target.value },
                              }))
                            }
                            placeholder="Duration ms"
                            className="input-field font-mono-num text-xs"
                          />
                          <input
                            type="text"
                            aria-label={`Simulated output for ${s.name}`}
                            value={cfg.outputText}
                            onChange={(e) =>
                              setSpanOverrides((prev) => ({
                                ...prev,
                                [s.id]: { ...cfg, outputText: e.target.value },
                              }))
                            }
                            placeholder='{"mock": true}'
                            className="input-field font-mono-num text-xs sm:col-span-2"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {mode === 'live_reexecution' && (
          <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4 text-xs">
            <div className="flex items-start gap-2 text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <strong>Safeguarded Live Re-execution:</strong> Sends an explicit HTTP POST to this
                project&apos;s configured <code>replay_webhook_url</code>. AgentTrace never runs
                recorded tool calls automatically.
              </div>
            </div>
            <div className="font-mono-num text-ink-secondary">
              Configured webhook:{' '}
              {activeProject?.replay_webhook_url ? (
                <span className="text-accent">{activeProject.replay_webhook_url}</span>
              ) : (
                <span className="text-rose-600">
                  Not configured — add one in{' '}
                  <Link to="/settings" className="underline">
                    Settings &amp; Keys
                  </Link>
                </span>
              )}
            </div>
            <label className="flex items-center gap-2 text-ink">
              <input
                type="checkbox"
                checked={confirmLive}
                onChange={(e) => setConfirmLive(e.target.checked)}
                className="accent-amber-500"
              />
              I explicitly authorize sending this trace payload to the configured webhook endpoint.
            </label>
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional replay note (e.g. 'Testing fallback response after tool timeout')"
            className="input-field max-w-md text-xs"
          />
          <button
            type="button"
            disabled={running || !traceDetail}
            onClick={() => void handleRunReplay()}
            className="btn-primary"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running…' : 'Execute Replay'}
          </button>
        </div>

        {error && (
          <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
            {error}
          </div>
        )}
      </div>

      {/* Latest Replay Result */}
      {result && (
        <div className="space-y-4">
          <div className="panel p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-sm font-semibold text-ink">
                  {result.diff_summary_json.mode_label || result.mode}
                </h2>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    result.executed_live
                      ? 'border-amber-600/25 bg-amber-500/12 text-amber-800'
                      : 'border-emerald-600/20 bg-emerald-500/12 text-accent'
                  }`}
                >
                  {result.executed_live ? 'LIVE WEBHOOK EXECUTED' : 'NON-LIVE (NO TOOLS RUN)'}
                </span>
              </div>
              <span className="font-mono-num text-[11px] text-ink-muted">
                {formatTimestamp(result.created_at)}
              </span>
            </div>

            <p className="mt-3 text-xs text-ink-secondary">
              {result.diff_summary_json.honesty_notice}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-md border border-line bg-canvas p-3">
                <div className="text-[10px] uppercase text-ink-muted">Original Status</div>
                <div className="mt-1">
                  <StatusBadge status={result.diff_summary_json.original_status || 'unknown'} compact />
                </div>
              </div>
              <div className="rounded-md border border-line bg-canvas p-3">
                <div className="text-[10px] uppercase text-ink-muted">Result Status</div>
                <div className="mt-1">
                  <StatusBadge status={result.diff_summary_json.result_status || 'unknown'} compact />
                </div>
              </div>
              <div className="rounded-md border border-line bg-canvas p-3">
                <div className="text-[10px] uppercase text-ink-muted">Original Duration</div>
                <div className="mt-1 font-mono-num text-sm font-semibold text-ink">
                  {formatDuration(result.diff_summary_json.original_duration_ms)}
                </div>
              </div>
              <div className="rounded-md border border-line bg-canvas p-3">
                <div className="text-[10px] uppercase text-ink-muted">Result Duration</div>
                <div className="mt-1 font-mono-num text-sm font-semibold text-accent">
                  {formatDuration(result.diff_summary_json.result_duration_ms)}
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <JsonBlock
                title="Original Output"
                data={result.diff_summary_json.original_output}
                maxHeight="max-h-56"
              />
              <JsonBlock
                title="Replay / Simulated Output"
                data={result.diff_summary_json.result_output}
                maxHeight="max-h-56"
              />
            </div>

            {/* Reconstructed Timeline Table */}
            <div className="mt-4 overflow-x-auto rounded-md border border-line">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-elevated/50 text-[11px] uppercase text-ink-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Span</th>
                    <th className="px-3 py-2 font-medium">Type</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium text-right">Duration</th>
                    <th className="px-3 py-2 font-medium">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {result.result_timeline_json.map((entry: any) => (
                    <tr key={entry.span_id}>
                      <td className="px-3 py-2 font-medium text-ink">{entry.name}</td>
                      <td className="px-3 py-2">
                        <SpanTypeBadge type={entry.span_type} />
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={entry.status} compact />
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-ink-secondary">
                        {formatDuration(entry.duration_ms)}
                      </td>
                      <td className="px-3 py-2 text-ink-muted">
                        {entry.simulated_override ? (
                          <span className="inline-flex items-center gap-1 text-accent">
                            <CheckCircle2 className="h-3 w-3" /> Mocked override
                          </span>
                        ) : (
                          'Recorded'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {history.length > 1 && (
            <div className="panel p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Replay History ({history.length})
              </h3>
              <div className="space-y-1.5">
                {history.slice(0, 6).map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setResult(h)}
                    className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-xs ${
                      result.id === h.id
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-canvas text-ink-secondary hover:bg-hover'
                    }`}
                  >
                    <span>
                      {h.diff_summary_json.mode_label || h.mode}
                      {h.notes ? ` — ${h.notes}` : ''}
                    </span>
                    <span className="font-mono-num text-[11px]">{formatTimestamp(h.created_at)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
