import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, RefreshCw, Sparkles } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import type { TraceAnalysisResponse, TraceSummary } from '../types';
import { formatDuration, formatRelativeTime, shortId } from '../utils/format';
import { SeverityBadge, StatusBadge } from '../components/ui/Badges';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/ui/States';

export const FailureIntelligencePage: React.FC = () => {
  const { selectedProjectId } = useApp();
  const [traces, setTraces] = useState<TraceSummary[]>([]);
  const [selectedTraceId, setSelectedTraceId] = useState('');
  const [analysis, setAnalysis] = useState<TraceAnalysisResponse | null>(null);
  const [onlyFailures, setOnlyFailures] = useState(false);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTraces = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listTraces({
        project_id: selectedProjectId || undefined,
        page_size: 40,
      });
      setTraces(res.items);
      const preferred =
        res.items.find((t) => t.status === 'error' || t.status === 'timeout') || res.items[0];
      setSelectedTraceId((curr) => (curr && res.items.some((t) => t.id === curr) ? curr : preferred?.id || ''));
    } catch (err: any) {
      setError(err?.message || 'Failed to load traces.');
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    void loadTraces();
  }, [loadTraces]);

  const runAnalysis = useCallback(async (tid: string, useAi = false) => {
    if (!tid) return;
    if (useAi) setLoadingAi(true);
    else setAnalyzing(true);
    try {
      const res = await api.analyzeTrace(tid, useAi);
      setAnalysis(res);
    } finally {
      setAnalyzing(false);
      setLoadingAi(false);
    }
  }, []);

  useEffect(() => {
    if (selectedTraceId) void runAnalysis(selectedTraceId, false);
  }, [selectedTraceId, runAnalysis]);

  const visibleTraces = onlyFailures
    ? traces.filter((t) => t.status === 'error' || t.status === 'timeout' || t.error_span_count > 0)
    : traces;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Debugging"
        title="Failure Intelligence"
        subtitle="Deterministic evidence-driven diagnostics separating confirmed recorded errors from possible hypotheses."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyFailures((v) => !v)}
              className={onlyFailures ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
            >
              {onlyFailures ? 'Showing Failures Only' : 'Filter Failures Only'}
            </button>
            <button type="button" onClick={() => void loadTraces()} className="btn-secondary text-xs">
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        }
      />

      {loading && <LoadingState label="Loading recorded traces for analysis…" />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadTraces()} />}

      {!loading && !error && traces.length === 0 && (
        <EmptyState
          icon={<AlertTriangle className="h-5 w-5" />}
          title="No traces recorded yet"
          description="Send a trace (try sdk/examples/failing_research_agent.py) to see deterministic findings with supporting span evidence."
          action={
            <Link to="/settings" className="btn-primary">
              Generate API Key
            </Link>
          }
        />
      )}

      {!loading && !error && traces.length > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Trace picker */}
          <div className="space-y-2 lg:col-span-4">
            {visibleTraces.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTraceId(t.id)}
                className={`w-full rounded-2xl border p-4 text-left transition-all ${
                  selectedTraceId === t.id
                    ? 'border-emerald-500/45 bg-obsidian text-white shadow-float'
                    : 'border-line bg-surface text-ink shadow-soft hover:border-line-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold">{t.name}</span>
                  <StatusBadge status={t.status} compact />
                </div>
                <div
                  className={`mt-2 flex items-center justify-between font-mono-num text-[11px] ${
                    selectedTraceId === t.id ? 'text-stone-300' : 'text-ink-muted'
                  }`}
                >
                  <span>{shortId(t.id)} · {formatDuration(t.duration_ms)}</span>
                  <span>{formatRelativeTime(t.start_time)}</span>
                </div>
              </button>
            ))}
          </div>

          {/* Findings */}
          <div className="space-y-4 lg:col-span-8">
            {analyzing && <LoadingState label="Running deterministic failure analysis…" />}
            {!analyzing && analysis && (
              <>
                <div className="panel flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-2xl text-ink">{analysis.trace_name}</h2>
                      <StatusBadge status={analysis.trace_status} compact />
                    </div>
                    <p className="mt-1 text-xs text-ink-secondary">
                      {analysis.finding_count} finding{analysis.finding_count === 1 ? '' : 's'}{' '}
                      detected across recorded spans and metadata.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={loadingAi}
                      onClick={() => void runAnalysis(analysis.trace_id, true)}
                      className="btn-secondary text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-accent" />
                      {loadingAi ? 'Running Gemini…' : 'Gemini Summary'}
                    </button>
                    <Link to={`/traces/${analysis.trace_id}`} className="btn-primary text-xs">
                      Open Timeline <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>

                {analysis.ai_analysis && (
                  <div className="panel border-emerald-500/30 bg-emerald-500/[0.05] p-5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                        <Sparkles className="h-3.5 w-3.5" />
                        Optional AI Summary ({analysis.ai_analysis.provider})
                      </span>
                      <span className="rounded-full border border-emerald-600/20 px-2.5 py-0.5 font-mono-num text-[10px] uppercase text-accent">
                        {analysis.ai_analysis.status}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-ink">{analysis.ai_analysis.summary}</p>
                    <p className="text-[11px] italic text-ink-muted">{analysis.ai_analysis.disclaimer}</p>
                  </div>
                )}

                {analysis.findings.length === 0 ? (
                  <div className="panel p-8 text-center text-sm text-accent">
                    No errors, timeouts, retry loops, missing outputs, or latency outliers found in
                    this trace.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {analysis.findings.map((f) => (
                      <div key={f.id} className="panel p-5 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <SeverityBadge severity={f.severity} />
                          <span className="rounded-md bg-elevated px-2 py-0.5 font-mono-num text-[10px] text-ink-muted border border-line">
                            {f.rule_id}
                          </span>
                          <h3 className="text-sm font-semibold text-ink">{f.title}</h3>
                        </div>

                        <div className="rounded-xl border border-line bg-elevated p-3.5">
                          <div className="mb-1.5 font-mono-num text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                            Confirmed Evidence
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {f.evidence.map((ev, i) => (
                              <div key={i} className="font-mono-num text-[11px]">
                                <span className="text-ink-muted">{ev.field}:</span>{' '}
                                <span className="text-ink">
                                  {typeof ev.value === 'object' ? JSON.stringify(ev.value) : String(ev.value)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          <div>
                            <div className="text-[11px] font-semibold text-ink">
                              Possible Explanation (Hypothesis)
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                              {f.possible_explanation}
                            </p>
                          </div>
                          <div>
                            <div className="text-[11px] font-semibold text-ink">
                              Recommended Action
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                              {f.suggested_action}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
