import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FlaskConical, Play, Plus, Trash2, XCircle } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import type { Evaluation, EvaluationCriterion, EvaluationRun } from '../types';
import { formatDuration, formatTimestamp } from '../utils/format';
import { EmptyState, LoadingState, PageHeader } from '../components/ui/States';

const DEFAULT_CRITERIA: EvaluationCriterion[] = [
  { id: 'c1', name: 'Output Presence', type: 'output_presence', config: {}, weight: 1 },
  { id: 'c2', name: 'No Execution Errors', type: 'no_errors', config: {}, weight: 2 },
  { id: 'c3', name: 'Tool Execution Success', type: 'tool_execution_success', config: {}, weight: 2 },
  { id: 'c4', name: 'Latency <= 2000 ms', type: 'max_duration_ms', config: { threshold_ms: 2000 }, weight: 1 },
];

export const EvaluationLabPage: React.FC = () => {
  const { projects, selectedProjectId } = useApp();
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [runs, setRuns] = useState<EvaluationRun[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [thresholdMs, setThresholdMs] = useState('2000');
  const [expectedText, setExpectedText] = useState('');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listEvaluations(selectedProjectId || undefined);
      setEvaluations(list);
      if (list.length > 0 && !list.some((e) => e.id === selectedId)) {
        setSelectedId(list[0].id);
      }
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProjectId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedId) {
      setRuns([]);
      return;
    }
    api.listEvaluationRuns(selectedId).then(setRuns).catch(() => setRuns([]));
  }, [selectedId]);

  const activeEval = evaluations.find((e) => e.id === selectedId) || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const projectId = selectedProjectId || projects[0]?.id;
    if (!projectId) return;
    const criteria: EvaluationCriterion[] = DEFAULT_CRITERIA.map((c) =>
      c.type === 'max_duration_ms'
        ? { ...c, name: `Latency <= ${thresholdMs || 2000} ms`, config: { threshold_ms: Number(thresholdMs || 2000) } }
        : c,
    );
    if (expectedText.trim()) {
      criteria.push({
        id: 'c5',
        name: `Contains "${expectedText.trim()}"`,
        type: 'expected_output_contains',
        config: { text: expectedText.trim() },
        weight: 1,
      });
    }
    const created = await api.createEvaluation({
      project_id: projectId,
      name: name.trim(),
      description: description.trim() || undefined,
      criteria,
      use_ai_judge: false,
    });
    setShowCreate(false);
    setName('');
    setDescription('');
    setExpectedText('');
    await loadData();
    setSelectedId(created.id);
  };

  const handleRun = async () => {
    if (!activeEval) return;
    setRunning(true);
    setError(null);
    try {
      const run = await api.runEvaluation(activeEval.id, { limit: 25 });
      setRuns((prev) => [run, ...prev]);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to run evaluation.');
    } finally {
      setRunning(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this evaluation suite and all run history?')) return;
    await api.deleteEvaluation(id);
    if (selectedId === id) setSelectedId('');
    await loadData();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Quality"
        title="Evaluation Lab"
        subtitle="Score recorded traces using deterministic evaluators and track quality across runs."
        actions={
          <button type="button" onClick={() => setShowCreate((v) => !v)} className="btn-primary">
            <Plus className="h-3.5 w-3.5" />
            New Evaluation Suite
          </button>
        }
      />

      {showCreate && (
        <form onSubmit={handleCreate} className="panel space-y-4 p-5">
          <h2 className="text-sm font-semibold text-ink">Create Deterministic Evaluation Suite</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label-text">Suite Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Production Reliability Baseline"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Max Latency Threshold (ms)</label>
              <input
                type="number"
                value={thresholdMs}
                onChange={(e) => setThresholdMs(e.target.value)}
                className="input-field font-mono-num"
              />
            </div>
            <div>
              <label className="label-text">Description</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Checks output presence, errors, tools, and latency"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Optional Expected Output Substring</label>
              <input
                value={expectedText}
                onChange={(e) => setExpectedText(e.target.value)}
                placeholder="approved"
                className="input-field"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Create Suite
            </button>
          </div>
        </form>
      )}

      {loading && <LoadingState label="Loading evaluation suites…" />}

      {!loading && evaluations.length === 0 && (
        <EmptyState
          icon={<FlaskConical className="h-5 w-5" />}
          title="No evaluation suites yet"
          description="Create an evaluation suite with deterministic criteria to benchmark recorded agent executions."
        />
      )}

      {!loading && evaluations.length > 0 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            {evaluations.map((ev) => (
              <div
                key={ev.id}
                onClick={() => setSelectedId(ev.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && setSelectedId(ev.id)}
                className={`cursor-pointer rounded-lg border p-3.5 transition-colors ${
                  selectedId === ev.id
                    ? 'border-accent bg-accent-soft'
                    : 'border-line bg-surface hover:bg-hover/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-ink">{ev.name}</div>
                    <div className="mt-0.5 text-[11px] text-ink-muted">
                      {ev.criteria_json.length} criteria · {ev.run_count} runs
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDelete(ev.id);
                    }}
                    className="rounded p-1 text-ink-muted hover:text-rose-400"
                    title="Delete evaluation"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {ev.latest_run && (
                  <div className="mt-2 flex items-center justify-between font-mono-num text-[11px]">
                    <span className="text-accent">
                      Avg score: {(ev.latest_run.average_score * 100).toFixed(1)}%
                    </span>
                    <span className="text-ink-secondary">
                      {ev.latest_run.passed_traces}/{ev.latest_run.total_traces} passed
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-4 lg:col-span-8">
            {activeEval && (
              <>
                <div className="panel flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-ink">{activeEval.name}</h2>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {activeEval.criteria_json.map((c) => (
                        <span
                          key={c.id}
                          className="rounded border border-line bg-canvas px-2 py-0.5 font-mono-num text-[10px] text-ink-secondary"
                        >
                          {c.name} (w={c.weight})
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => void handleRun()}
                    className="btn-primary shrink-0"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {running ? 'Evaluating…' : 'Run Evaluation'}
                  </button>
                </div>

                {error && (
                  <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-400">
                    {error}
                  </div>
                )}

                {runs.map((run) => (
                  <div key={run.id} className="panel overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-elevated/40 px-4 py-3 text-xs">
                      <div className="flex items-center gap-4 font-mono-num">
                        <span className="font-semibold text-accent">
                          Score: {(run.average_score * 100).toFixed(1)}%
                        </span>
                        <span className="text-ink-secondary">
                          Passed: {run.passed_traces}/{run.total_traces}
                        </span>
                      </div>
                      <span className="font-mono-num text-[11px] text-ink-muted">
                        {formatTimestamp(run.created_at)}
                      </span>
                    </div>

                    <div className="divide-y divide-line">
                      {run.results_json.map((r) => (
                        <div key={r.trace_id} className="p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {r.passed ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                              ) : (
                                <XCircle className="h-4 w-4 text-rose-400" />
                              )}
                              <span className="text-xs font-semibold text-ink">{r.trace_name}</span>
                              <span className="font-mono-num text-[11px] text-ink-muted">
                                {formatDuration(r.duration_ms)}
                              </span>
                            </div>
                            <span className="font-mono-num text-xs font-semibold text-ink">
                              {(r.score * 100).toFixed(0)}%
                            </span>
                          </div>
                          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {r.criteria.map((c) => (
                              <div
                                key={c.criterion_id}
                                className="rounded border border-line bg-canvas px-2.5 py-1.5 text-[11px]"
                              >
                                <span className={c.passed ? 'text-emerald-400' : 'text-rose-400'}>
                                  {c.passed ? '✓' : '✗'} {c.criterion_name}
                                </span>
                                <div className="text-ink-muted">{c.evidence}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
