import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Disc3 as DiscIcon,
  Download,
  FileCode2,
  GitFork,
  LocateFixed,
  RefreshCw,
  Wand2,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import { formatDuration, formatTimestamp, prettyJson, shortId } from '../utils/format';
import { StatusBadge } from '../components/ui/Badges';
import { GlassCard } from '../components/ui/GlassCard';
import { JsonBlock } from '../components/ui/JsonBlock';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/ui/States';

export const TapesPage: React.FC = () => {
  const { selectedProjectId } = useApp();
  const [searchParams] = useSearchParams();
  const initialTapeId = searchParams.get('tapeId') || '';

  const [tapes, setTapes] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialTapeId);
  const [selectedTape, setSelectedTape] = useState<any | null>(null);
  const [goodTapeId, setGoodTapeId] = useState<string>('');
  const [fwtResult, setFwtResult] = useState<any | null>(null);

  const [forkStepIdx, setForkStepIdx] = useState<number>(0);
  const [forkOverrideText, setForkOverrideText] = useState<string>('{}');
  const [forkNotes, setForkNotes] = useState<string>('');

  const [generated, setGenerated] = useState<{
    test_filename: string;
    fixture_filename: string;
    pytest_code: string;
    tape_json: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTapes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listTapes(selectedProjectId || undefined);
      setTapes(list);
      const target = initialTapeId && list.some((t) => t.id === initialTapeId)
        ? initialTapeId
        : list[0]?.id || '';
      setSelectedId((curr) => (curr && list.some((t) => t.id === curr) ? curr : target));
      const passing = list.find((t) => t.status === 'success');
      if (passing) setGoodTapeId((curr) => curr || passing.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to load FailTape recordings.');
    } finally {
      setLoading(false);
    }
  }, [initialTapeId, selectedProjectId]);

  useEffect(() => {
    void loadTapes();
  }, [loadTapes]);

  useEffect(() => {
    if (!selectedId) {
      setSelectedTape(null);
      return;
    }
    void api.getTape(selectedId).then((t) => {
      setSelectedTape(t);
      setForkStepIdx(0);
      setForkOverrideText(prettyJson(t.steps?.[0]?.response ?? {}));
      setGenerated(null);
      setFwtResult(null);
    }).catch(() => {});
  }, [selectedId]);

  const handleFirstWrongTurn = async () => {
    if (!selectedTape || !goodTapeId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.computeFirstWrongTurn({
        good_tape_id: goodTapeId,
        bad_tape_id: selectedTape.id,
      });
      setFwtResult(res);
      if (typeof res.step_index === 'number') {
        setForkStepIdx(res.step_index);
        setForkOverrideText(prettyJson(res.good_step?.response ?? selectedTape.steps?.[res.step_index]?.response ?? {}));
      }
    } catch (err: any) {
      setError(err?.message || 'Could not compute First Wrong Turn.');
    } finally {
      setBusy(false);
    }
  };

  const handleFork = async () => {
    if (!selectedTape) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      let parsed: any;
      try {
        parsed = JSON.parse(forkOverrideText);
      } catch {
        setError('Fork override response must be valid JSON.');
        setBusy(false);
        return;
      }
      const forked = await api.forkTape(selectedTape.id, {
        step_index: forkStepIdx,
        override_response: parsed,
        notes: forkNotes || `Forked at step ${forkStepIdx}`,
      });
      setMessage(`Created offline fork tape ${shortId(forked.id)} at step ${forkStepIdx}. No live tools executed.`);
      await loadTapes();
      setSelectedId(forked.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to fork tape.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateTest = async () => {
    if (!selectedTape) return;
    setBusy(true);
    setError(null);
    try {
      const bundle = await api.generateTapeTest(selectedTape.id, {
        test_name: selectedTape.agent_name,
      });
      setGenerated(bundle);
      setMessage(`Generated ${bundle.test_filename} + ${bundle.fixture_filename}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate pytest test.');
    } finally {
      setBusy(false);
    }
  };

  const downloadFile = (filename: string, content: string, mime = 'text/plain') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="FailTape Studio"
        title="Failure → First Wrong Turn → Fork → Test"
        subtitle="Record every model and tool call, pinpoint the first divergence, fork offline safely, and export runnable pytest regression tests."
        actions={
          <button type="button" onClick={() => void loadTapes()} className="btn-secondary text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        }
      />

      {/* Explicit 4-step workflow guide */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { step: '01', label: 'Failure Tape', desc: 'Recorded model & tool steps', active: !!selectedTape },
          { step: '02', label: 'First Wrong Turn', desc: 'Exact divergence vs good run', active: !!fwtResult?.found },
          { step: '03', label: 'Fork Point', desc: 'Edit step response offline', active: !!selectedTape?.parent_tape_id },
          { step: '04', label: 'Offline Test', desc: 'Pytest file + tape fixture', active: !!generated },
        ].map((item) => (
          <GlassCard key={item.step} className="flex items-center gap-3 p-3.5">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border font-mono-num text-[11px] font-semibold ${
                item.active
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-accent'
                  : 'border-line bg-elevated text-ink-muted'
              }`}
            >
              {item.step}
            </span>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-ink">{item.label}</div>
              <div className="truncate text-[10.5px] text-ink-muted">{item.desc}</div>
            </div>
          </GlassCard>
        ))}
      </div>

      {error && <ErrorState message={error} onRetry={() => void loadTapes()} />}
      {message && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-accent">
          {message}
        </div>
      )}

      {loading && <LoadingState label="Loading recorded tapes…" />}
      {!loading && tapes.length === 0 && (
        <EmptyState
          icon={<DiscIcon className="h-5 w-5" />}
          title="No FailTape recordings yet"
          description="Open any trace in Trace Explorer and click 'Record Tape', or upload a recording using TapeRecorder in the FailTape Python/TypeScript SDK."
        />
      )}

      {!loading && tapes.length > 0 && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Tape List */}
          <GlassCard className="overflow-hidden xl:col-span-4">
            <div className="border-b border-line px-4 py-3 font-mono-num text-[10.5px] uppercase tracking-wider text-ink-muted">
              Recorded Tapes ({tapes.length})
            </div>
            <div className="max-h-[640px] divide-y divide-line overflow-y-auto">
              {tapes.map((t) => {
                const isSel = t.id === selectedId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      isSel ? 'bg-accent-soft' : 'hover:bg-elevated/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-ink">{t.agent_name}</span>
                      <StatusBadge status={t.status} compact />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 font-mono-num text-[10.5px] text-ink-muted">
                      <span>{shortId(t.id)}</span>
                      <span>{t.step_count} steps</span>
                      <span>{formatDuration(t.total_duration_ms)}</span>
                      <span>${Number(t.total_cost_usd || 0).toFixed(4)}</span>
                    </div>
                    {t.parent_tape_id && (
                      <div className="mt-1 inline-flex items-center gap-1 font-mono-num text-[10px] text-accent">
                        <GitFork className="h-3 w-3" /> Forked from {shortId(t.parent_tape_id)} @ step {t.fork_step_index}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </GlassCard>

          {/* Inspector & Workflow Actions */}
          <div className="space-y-5 xl:col-span-8">
            {selectedTape && (
              <>
                <GlassCard className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="font-display text-3xl text-ink">{selectedTape.agent_name}</h2>
                        <StatusBadge status={selectedTape.status} />
                      </div>
                      <div className="mt-1 font-mono-num text-[11px] text-ink-muted">
                        ID: {selectedTape.id} · {formatTimestamp(selectedTape.created_at)} · Cost: $
                        {Number(selectedTape.total_cost_usd || 0).toFixed(5)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGenerateTest()}
                      className="btn-primary text-xs"
                    >
                      <FileCode2 className="h-3.5 w-3.5" />
                      Failure → Pytest
                    </button>
                  </div>

                  {/* Step 2: First Wrong Turn */}
                  <div className="mt-5 rounded-xl border border-line bg-elevated/60 p-4">
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-ink">
                      <LocateFixed className="h-3.5 w-3.5 text-accent" />
                      First Wrong Turn (compare against a passing tape)
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={goodTapeId}
                        onChange={(e) => setGoodTapeId(e.target.value)}
                        aria-label="Select passing baseline tape"
                        className="input-field max-w-xs text-xs"
                      >
                        <option value="">Select baseline tape…</option>
                        {tapes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.agent_name} ({t.status} · {shortId(t.id)})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy || !goodTapeId}
                        onClick={() => void handleFirstWrongTurn()}
                        className="btn-secondary text-xs"
                      >
                        <Wand2 className="h-3.5 w-3.5" /> Find Divergence
                      </button>
                    </div>
                    {fwtResult && (
                      <div className="mt-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 text-xs">
                        <div className="font-mono-num text-[11px] font-semibold text-accent">
                          {fwtResult.found
                            ? `Diverged at step ${fwtResult.step_index} (${fwtResult.divergence_kind})`
                            : 'Identical step sequence'}
                        </div>
                        <p className="mt-1 text-ink-secondary">{fwtResult.summary}</p>
                      </div>
                    )}
                  </div>

                  {/* Steps Timeline */}
                  <div className="mt-5 space-y-2">
                    <div className="font-mono-num text-[10.5px] uppercase tracking-wider text-ink-muted">
                      Recorded Steps ({selectedTape.steps?.length || 0})
                    </div>
                    {(selectedTape.steps || []).map((s: any, idx: number) => {
                      const isDivergent = fwtResult?.found && fwtResult.step_index === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setForkStepIdx(idx);
                            setForkOverrideText(prettyJson(s.response ?? {}));
                          }}
                          className={`w-full rounded-xl border p-3 text-left transition-colors ${
                            isDivergent
                              ? 'border-rose-500/50 bg-rose-500/[0.08]'
                              : forkStepIdx === idx
                                ? 'border-emerald-500/45 bg-emerald-500/[0.07]'
                                : 'border-line bg-elevated/40 hover:bg-elevated'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono-num text-xs">
                            <span className="font-semibold text-ink">
                              #{idx} · {s.kind}:{s.name}
                              {isDivergent && <span className="ml-2 text-rose-600 dark:text-rose-300">← FIRST WRONG TURN</span>}
                            </span>
                            <span className="text-ink-muted">
                              {formatDuration(s.duration_ms)}
                              {s.error_type ? ` · ${s.error_type}` : ''}
                            </span>
                          </div>
                          <div className="mt-1.5 grid grid-cols-1 gap-2 font-mono-num text-[11px] text-ink-secondary sm:grid-cols-2">
                            <div className="truncate">req: {JSON.stringify(s.request)}</div>
                            <div className="truncate">res: {JSON.stringify(s.response)}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </GlassCard>

                {/* Step 3: Fork Point */}
                {(selectedTape.steps?.length || 0) > 0 && (
                  <GlassCard className="space-y-3 p-5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                        <GitFork className="h-4 w-4 text-accent" />
                        Fork Point (Step #{forkStepIdx}) — Offline Override
                      </div>
                      <span className="rounded-full px-2.5 py-0.5 font-mono-num text-[10px] at-badge-emerald">
                        NETWORK BLOCKED
                      </span>
                    </div>
                    <textarea
                      rows={5}
                      value={forkOverrideText}
                      onChange={(e) => setForkOverrideText(e.target.value)}
                      aria-label="Fork step override JSON"
                      className="input-field font-mono-num text-xs"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={forkNotes}
                        onChange={(e) => setForkNotes(e.target.value)}
                        placeholder="Reason for fork override (e.g. 'Mock valid pro tier response')"
                        className="input-field flex-1 text-xs"
                      />
                      <button type="button" disabled={busy} onClick={() => void handleFork()} className="btn-primary text-xs">
                        <GitFork className="h-3.5 w-3.5" /> Create Fork Tape
                      </button>
                    </div>
                  </GlassCard>
                )}

                {/* Step 4: Generated Pytest Test */}
                {generated && (
                  <GlassCard className="space-y-3 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-ink">Generated Offline Regression Test</h3>
                        <p className="font-mono-num text-[11px] text-ink-muted">
                          {generated.test_filename} + {generated.fixture_filename}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(generated.pytest_code);
                            setCopiedCode(true);
                            setTimeout(() => setCopiedCode(false), 1500);
                          }}
                          className="btn-secondary text-xs"
                        >
                          {copiedCode ? <Check className="h-3.5 w-3.5 text-accent" /> : <Copy className="h-3.5 w-3.5" />}
                          {copiedCode ? 'Copied' : 'Copy pytest'}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadFile(generated.test_filename, generated.pytest_code, 'text/x-python')}
                          className="btn-secondary text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> Download .py
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadFile(generated.fixture_filename, generated.tape_json, 'application/json')}
                          className="btn-primary text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> Download .tape.json
                        </button>
                      </div>
                    </div>
                    <JsonBlock title={generated.test_filename} data={generated.pytest_code} maxHeight="max-h-96" dark />
                  </GlassCard>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
