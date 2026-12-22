import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Disc3,
  GitCompare,
  Play,
  ShieldPlus,
  Sparkles,
} from 'lucide-react';
import { api } from '../services/api';
import type { Span, TraceAnalysisResponse, TraceDetail } from '../types';
import { formatDuration, formatTimestamp } from '../utils/format';
import { ExecutionTimeline } from '../components/traces/ExecutionTimeline';
import { SeverityBadge, SpanTypeBadge, StatusBadge } from '../components/ui/Badges';
import { JsonBlock } from '../components/ui/JsonBlock';
import { ErrorState, LoadingState } from '../components/ui/States';

export const TraceDetailPage: React.FC = () => {
  const { traceId = '' } = useParams();
  const navigate = useNavigate();

  const [trace, setTrace] = useState<TraceDetail | null>(null);
  const [selectedSpan, setSelectedSpan] = useState<Span | null>(null);
  const [analysis, setAnalysis] = useState<TraceAnalysisResponse | null>(null);
  const [activeTab, setActiveTab] = useState<'timeline' | 'intelligence' | 'io' | 'collab'>('timeline');
  const [annotations, setAnnotations] = useState<any[]>([]);
  const [newComment, setNewComment] = useState('');
  const [translations, setTranslations] = useState<any[]>([]);
  const [targetLang, setTargetLang] = useState('en');
  const [translating, setTranslating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingAi, setLoadingAi] = useState(false);
  const [creatingReg, setCreatingReg] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [detail, detAnalysis, anns, trans] = await Promise.all([
        api.getTrace(traceId),
        api.analyzeTrace(traceId, false),
        api.listAnnotations(traceId).catch(() => []),
        api.listTranslations(traceId).catch(() => []),
      ]);
      setTrace(detail);
      setAnalysis(detAnalysis);
      setAnnotations(anns);
      setTranslations(trans);
      const firstErr = detail.spans.find((s) => s.status === 'error' || s.status === 'timeout');
      setSelectedSpan(firstErr || detail.spans[0] || null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load trace detail.');
    } finally {
      setLoading(false);
    }
  }, [traceId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRunGemini = async () => {
    setLoadingAi(true);
    try {
      const res = await api.analyzeTrace(traceId, true);
      setAnalysis(res);
    } finally {
      setLoadingAi(false);
    }
  };

  const handleCreateRegression = async () => {
    if (!trace) return;
    setCreatingReg(true);
    try {
      await api.createRegressionFromTrace(trace.id, {
        name: `Regression: ${trace.name}`,
      });
      navigate('/regressions');
    } finally {
      setCreatingReg(false);
    }
  };

  const handleCreateTape = async () => {
    if (!trace) return;
    const tape = await api.createTapeFromTrace(trace.id);
    navigate(`/tapes?tapeId=${tape.id}`);
  };

  if (loading) return <LoadingState label="Loading trace timeline & failure analysis…" />;
  if (error || !trace) return <ErrorState message={error || 'Trace not found.'} onRetry={() => void loadData()} />;

  const findingCount = analysis?.finding_count ?? 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <Link
            to="/traces"
            className="mb-2 inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Trace Explorer
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl text-ink sm:text-4xl">{trace.name}</h1>
            <StatusBadge status={trace.status} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num text-xs text-ink-muted">
            <span>ID: {trace.id}</span>
            <span>Duration: {formatDuration(trace.duration_ms)}</span>
            <span>Started: {formatTimestamp(trace.start_time)}</span>
            {trace.model_name && <span>Model: {trace.model_name}</span>}
            {trace.total_tokens !== null && <span>Tokens: {trace.total_tokens}</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCreateTape()}
            className="btn-secondary"
          >
            <Disc3 className="h-3.5 w-3.5 text-accent" />
            Record Tape
          </button>
          <Link to={`/replay?traceId=${trace.id}`} className="btn-secondary">
            <Play className="h-3.5 w-3.5" />
            Replay Studio
          </Link>
          <Link to={`/diff?traceA=${trace.id}`} className="btn-secondary">
            <GitCompare className="h-3.5 w-3.5" />
            Compare
          </Link>
          <button
            type="button"
            disabled={creatingReg}
            onClick={() => void handleCreateRegression()}
            className="btn-primary"
          >
            <ShieldPlus className="h-3.5 w-3.5" />
            {creatingReg ? 'Creating…' : 'Create Regression Test'}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-line">
        {[
          { id: 'timeline', label: `Execution Timeline (${trace.spans.length})` },
          { id: 'intelligence', label: `Failure Intelligence (${findingCount})` },
          { id: 'io', label: 'Trace Input / Output & Metadata' },
          { id: 'collab', label: `Notes & Translation (${annotations.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`border-b-2 px-4 py-2.5 text-xs font-medium transition-colors ${
              activeTab === tab.id
                ? 'border-accent text-accent'
                : 'border-transparent text-ink-secondary hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Execution Timeline + Synchronized Span Detail */}
      {activeTab === 'timeline' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <div className="space-y-4 xl:col-span-7">
            <ExecutionTimeline
              spans={trace.spans}
              traceStartTime={trace.start_time}
              traceDurationMs={trace.duration_ms}
              selectedSpanId={selectedSpan?.id || null}
              onSelectSpan={setSelectedSpan}
            />

            {trace.error_message && (
              <div className="panel border-rose-500/30 bg-rose-500/[0.06] p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-4 w-4" />
                  Trace Error: {trace.error_type || trace.status}
                </div>
                <p className="mt-1.5 font-mono-num text-xs text-rose-700 dark:text-rose-200">{trace.error_message}</p>
                {trace.error_traceback && (
                  <pre className="mt-3 max-h-48 overflow-auto rounded-xl border border-rose-500/25 bg-surface p-3.5 font-mono-num text-[11px] text-rose-800 dark:bg-[#0b0d0c] dark:text-rose-200">
                    {trace.error_traceback}
                  </pre>
                )}
              </div>
            )}
          </div>

          <div className="xl:col-span-5">
            {selectedSpan ? (
              <div className="panel space-y-4 p-4">
                <div className="border-b border-line pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <SpanTypeBadge type={selectedSpan.span_type} />
                    <StatusBadge status={selectedSpan.status} compact />
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-ink">{selectedSpan.name}</h3>
                  <div className="mt-1.5 grid grid-cols-2 gap-2 font-mono-num text-[11px] text-ink-secondary">
                    <div>Duration: {formatDuration(selectedSpan.duration_ms)}</div>
                    <div>
                      Share:{' '}
                      {trace.duration_ms && selectedSpan.duration_ms
                        ? `${Math.min(100, (selectedSpan.duration_ms / trace.duration_ms) * 100).toFixed(1)}%`
                        : '—'}
                    </div>
                    {selectedSpan.tool_name && <div>Tool: {selectedSpan.tool_name}</div>}
                    {selectedSpan.model_name && <div>Model: {selectedSpan.model_name}</div>}
                    {(selectedSpan.tokens_in !== null || selectedSpan.tokens_out !== null) && (
                      <div className="col-span-2">
                        Tokens: {selectedSpan.tokens_in ?? 0} in / {selectedSpan.tokens_out ?? 0} out
                      </div>
                    )}
                  </div>
                </div>

                {selectedSpan.error_message && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.07] p-3.5">
                    <div className="text-[11px] font-semibold uppercase text-rose-700 dark:text-rose-300">
                      {selectedSpan.error_type || 'Span Error'}
                    </div>
                    <p className="mt-1 font-mono-num text-xs text-rose-700 dark:text-rose-200">
                      {selectedSpan.error_message}
                    </p>
                  </div>
                )}

                <JsonBlock title="Span Input" data={selectedSpan.input_data} />
                <JsonBlock title="Span Output" data={selectedSpan.output_data} />
                {selectedSpan.error_traceback && (
                  <JsonBlock title="Traceback" data={selectedSpan.error_traceback} maxHeight="max-h-48" />
                )}
                {Object.keys(selectedSpan.metadata_json || {}).length > 0 && (
                  <JsonBlock title="Metadata" data={selectedSpan.metadata_json} maxHeight="max-h-40" />
                )}
              </div>
            ) : (
              <div className="panel p-6 text-center text-xs text-ink-secondary">
                Select a span in the timeline to inspect its input, output, metadata, and errors.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Failure Intelligence */}
      {activeTab === 'intelligence' && analysis && (
        <div className="space-y-5">
          <div className="panel flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Deterministic Analysis ({analysis.finding_count} finding
                {analysis.finding_count === 1 ? '' : 's'})
              </h2>
              <p className="text-xs text-ink-secondary">
                Findings present recorded evidence alongside possible explanations — never confirmed
                root causes.
              </p>
            </div>
            <button
              type="button"
              disabled={loadingAi}
              onClick={() => void handleRunGemini()}
              className="btn-secondary"
            >
              <Sparkles className="h-3.5 w-3.5 text-accent" />
              {loadingAi ? 'Running Gemini…' : 'Run Gemini Analysis'}
            </button>
          </div>

          {analysis.ai_analysis && (
            <div className="panel border-emerald-500/30 bg-emerald-500/[0.05] p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-accent">
                  <Sparkles className="h-4 w-4" />
                  Optional AI-Assisted Summary ({analysis.ai_analysis.provider})
                </div>
                <span className="rounded-full border border-emerald-600/25 px-2.5 py-0.5 font-mono-num text-[10px] uppercase text-accent">
                  {analysis.ai_analysis.status}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-ink">{analysis.ai_analysis.summary}</p>
              {analysis.ai_analysis.hypotheses.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold uppercase text-ink-muted">Hypotheses</div>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-ink-secondary">
                    {analysis.ai_analysis.hypotheses.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>
              )}
              {analysis.ai_analysis.recommended_checks.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold uppercase text-ink-muted">
                    Recommended Checks
                  </div>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-ink-secondary">
                    {analysis.ai_analysis.recommended_checks.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-[11px] italic text-ink-muted">{analysis.ai_analysis.disclaimer}</p>
            </div>
          )}

          {analysis.findings.length === 0 ? (
            <div className="panel p-8 text-center text-sm text-emerald-400">
              No failures, timeouts, retry loops, missing outputs, or latency outliers were detected
              in this trace.
            </div>
          ) : (
            <div className="space-y-4">
              {analysis.findings.map((f) => (
                <div key={f.id} className="panel p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={f.severity} />
                        <span className="rounded bg-elevated px-2 py-0.5 font-mono-num text-[10px] text-ink-muted">
                          {f.rule_id}
                        </span>
                        <h3 className="text-sm font-semibold text-ink">{f.title}</h3>
                      </div>
                    </div>
                    {f.affected_span_id && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = trace.spans.find((s) => s.id === f.affected_span_id);
                          if (target) {
                            setSelectedSpan(target);
                            setActiveTab('timeline');
                          }
                        }}
                        className="text-xs font-medium text-accent hover:underline"
                      >
                        Jump to span →
                      </button>
                    )}
                  </div>

                  <div className="rounded-md border border-line bg-canvas p-3">
                    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                      Recorded Evidence
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {f.evidence.map((ev, idx) => (
                        <div key={idx} className="font-mono-num text-[11px]">
                          <span className="text-ink-muted">{ev.field}:</span>{' '}
                          <span className="text-ink-secondary">
                            {typeof ev.value === 'object' ? JSON.stringify(ev.value) : String(ev.value)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                      <div className="text-[11px] font-semibold text-ink-secondary">
                        Possible Explanation (Hypothesis)
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                        {f.possible_explanation}
                      </p>
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold text-ink-secondary">
                        Suggested Debugging Action
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                        {f.suggested_action}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Trace IO */}
      {activeTab === 'io' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <JsonBlock title="Trace Input" data={trace.input_data} maxHeight="max-h-96" />
          <JsonBlock title="Trace Output" data={trace.output_data} maxHeight="max-h-96" />
          <div className="lg:col-span-2">
            <JsonBlock title="Trace Metadata" data={trace.metadata_json} maxHeight="max-h-72" />
          </div>
        </div>
      )}

      {/* Tab 4: Collaborative Annotations & Multilingual Translation */}
      {activeTab === 'collab' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="panel space-y-4 p-5">
            <h2 className="text-sm font-semibold text-ink">Collaborative Investigation Notes</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newComment.trim()) return;
                void api
                  .createAnnotation(trace.id, { comment: newComment.trim(), investigation_status: 'investigating' })
                  .then((created) => {
                    setAnnotations((prev) => [created, ...prev]);
                    setNewComment('');
                  });
              }}
              className="flex gap-2"
            >
              <input
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Add shared investigation note…"
                className="input-field flex-1 text-xs"
              />
              <button type="submit" className="btn-primary text-xs">Post</button>
            </form>
            <div className="space-y-2">
              {annotations.length === 0 ? (
                <p className="text-xs text-ink-muted">No notes posted yet.</p>
              ) : (
                annotations.map((a) => (
                  <div key={a.id} className="rounded-xl border border-line bg-elevated p-3 text-xs">
                    <div className="flex justify-between text-[11px] text-ink-muted">
                      <span className="font-semibold text-ink">{a.author_name}</span>
                      <span>{formatTimestamp(a.created_at)}</span>
                    </div>
                    <p className="mt-1 text-ink-secondary">{a.comment}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="panel space-y-4 p-5">
            <h2 className="text-sm font-semibold text-ink">Multilingual Trace Translation</h2>
            <div className="flex gap-2">
              <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)} className="input-field text-xs">
                <option value="en">English (en)</option>
                <option value="hi">Hindi (hi)</option>
                <option value="kn">Kannada (kn)</option>
                <option value="ta">Tamil (ta)</option>
                <option value="es">Spanish (es)</option>
                <option value="fr">French (fr)</option>
              </select>
              <button
                type="button"
                disabled={translating}
                onClick={() => {
                  setTranslating(true);
                  void api
                    .translateTrace(trace.id, targetLang)
                    .then((tr) => setTranslations((prev) => [tr, ...prev.filter((x) => x.target_language !== tr.target_language)]))
                    .finally(() => setTranslating(false));
                }}
                className="btn-primary shrink-0 text-xs"
              >
                {translating ? 'Translating…' : 'Translate'}
              </button>
            </div>
            <div className="space-y-3">
              {translations.map((tr) => (
                <div key={tr.id} className="rounded-xl border border-line bg-elevated p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between font-mono-num text-[10px] text-accent">
                    <span>{tr.source_language} → {tr.target_language}</span>
                    <span>{tr.provider}</span>
                  </div>
                  <p className="text-ink">{tr.translated_summary}</p>
                </div>
              ))}
              {translations.length === 0 && (
                <p className="text-xs text-ink-muted">
                  Originals are always preserved separately. Redaction runs before external translation.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
