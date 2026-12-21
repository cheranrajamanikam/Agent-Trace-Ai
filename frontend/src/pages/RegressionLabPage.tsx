import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Play, Plus, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import type { RegressionRun, RegressionTest, TraceSummary } from '../types';
import { formatTimestamp, shortId } from '../utils/format';
import { EmptyState, LoadingState, PageHeader } from '../components/ui/States';

export const RegressionLabPage: React.FC = () => {
  const { projects, selectedProjectId } = useApp();
  const [tests, setTests] = useState<RegressionTest[]>([]);
  const [traces, setTraces] = useState<TraceSummary[]>([]);
  const [selectedTestId, setSelectedTestId] = useState<string>('');
  const [runs, setRuns] = useState<RegressionRun[]>([]);
  const [targetTraceId, setTargetTraceId] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const [newName, setNewName] = useState('');
  const [newTargetName, setNewTargetName] = useState('');
  const [newMaxDur, setNewMaxDur] = useState('2000');
  const [newReqKeys, setNewReqKeys] = useState('');
  const [newForbidErrors, setNewForbidErrors] = useState('TimeoutError');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [tList, trRes] = await Promise.all([
        api.listRegressions(selectedProjectId || undefined),
        api.listTraces({ project_id: selectedProjectId || undefined, page_size: 50 }),
      ]);
      setTests(tList);
      setTraces(trRes.items);
      if (tList.length > 0 && !tList.some((t) => t.id === selectedTestId)) {
        setSelectedTestId(tList[0].id);
      }
      if (trRes.items.length > 0 && !targetTraceId) {
        setTargetTraceId(trRes.items[0].id);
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
    if (!selectedTestId) {
      setRuns([]);
      return;
    }
    api.listRegressionRuns(selectedTestId).then(setRuns).catch(() => setRuns([]));
  }, [selectedTestId]);

  const activeTest = tests.find((t) => t.id === selectedTestId) || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const projectId = selectedProjectId || projects[0]?.id;
    if (!projectId) return;
    const created = await api.createRegression({
      project_id: projectId,
      name: newName.trim(),
      target_trace_name: newTargetName.trim() || undefined,
      expectations: {
        expect_status: 'success',
        max_duration_ms: newMaxDur ? Number(newMaxDur) : null,
        forbid_error_types: newForbidErrors
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        require_all_tools_succeed: true,
        required_output_keys: newReqKeys
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        output_contains: [],
        min_spans: 1,
      },
    });
    setShowCreate(false);
    setNewName('');
    setNewTargetName('');
    await loadData();
    setSelectedTestId(created.id);
  };

  const handleRun = async () => {
    if (!activeTest) return;
    setRunning(true);
    try {
      const run = await api.runRegression(activeTest.id, targetTraceId || undefined);
      setRuns((prev) => [run, ...prev]);
      await loadData();
    } finally {
      setRunning(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this regression test and its run history?')) return;
    await api.deleteRegression(id);
    if (selectedTestId === id) setSelectedTestId('');
    await loadData();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Quality"
        title="Regression Lab"
        subtitle="Turn recorded failures into repeatable deterministic assertions against stored traces."
        actions={
          <button type="button" onClick={() => setShowCreate((v) => !v)} className="btn-primary">
            <Plus className="h-3.5 w-3.5" />
            New Regression Test
          </button>
        }
      />

      {showCreate && (
        <form onSubmit={handleCreate} className="panel space-y-4 p-5">
          <h2 className="text-sm font-semibold text-ink">Create Regression Test</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="label-text">Test Name</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="No shipping timeouts"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Target Trace Name</label>
              <input
                value={newTargetName}
                onChange={(e) => setNewTargetName(e.target.value)}
                placeholder="order-fulfillment-agent"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Max Duration (ms)</label>
              <input
                type="number"
                value={newMaxDur}
                onChange={(e) => setNewMaxDur(e.target.value)}
                className="input-field font-mono-num"
              />
            </div>
            <div>
              <label className="label-text">Forbidden Error Types (comma-separated)</label>
              <input
                value={newForbidErrors}
                onChange={(e) => setNewForbidErrors(e.target.value)}
                placeholder="TimeoutError, KeyError"
                className="input-field font-mono-num"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Required Output Keys (comma-separated)</label>
              <input
                value={newReqKeys}
                onChange={(e) => setNewReqKeys(e.target.value)}
                placeholder="status, carrier, eta_days"
                className="input-field font-mono-num"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Create Test
            </button>
          </div>
        </form>
      )}

      {loading && <LoadingState label="Loading regression tests…" />}

      {!loading && tests.length === 0 && (
        <EmptyState
          icon={<ShieldCheck className="h-5 w-5" />}
          title="No regression tests yet"
          description="Open any failed trace in Trace Explorer and click 'Create Regression Test', or create one manually above."
        />
      )}

      {!loading && tests.length > 0 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            {tests.map((t) => (
              <div
                key={t.id}
                onClick={() => setSelectedTestId(t.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && setSelectedTestId(t.id)}
                className={`cursor-pointer rounded-lg border p-3.5 transition-colors ${
                  selectedTestId === t.id
                    ? 'border-accent bg-accent-soft'
                    : 'border-line bg-surface hover:bg-hover/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-ink">{t.name}</div>
                    <div className="mt-0.5 truncate font-mono-num text-[11px] text-ink-muted">
                      Target: {t.target_trace_name || 'any'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDelete(t.id);
                    }}
                    className="rounded p-1 text-ink-muted hover:text-rose-400"
                    title="Delete test"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px]">
                  {t.latest_run ? (
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        t.latest_run.passed ? 'text-accent' : 'text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      {t.latest_run.passed ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <XCircle className="h-3 w-3" />
                      )}
                      {t.latest_run.passed ? 'Passed' : 'Failed'}
                    </span>
                  ) : (
                    <span className="text-ink-muted">Not run yet</span>
                  )}
                  <span className="font-mono-num text-ink-muted">
                    {t.run_count} runs · {t.fail_count} fails
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-4 lg:col-span-8">
            {activeTest && (
              <>
                <div className="panel space-y-4 p-5">
                  <div>
                    <h2 className="text-base font-semibold text-ink">{activeTest.name}</h2>
                    {activeTest.description && (
                      <p className="mt-1 text-xs text-ink-secondary">{activeTest.description}</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-3 rounded-md border border-line bg-canvas p-3 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <label htmlFor="reg-trace" className="label-text">
                        Evaluate Against Recorded Trace
                      </label>
                      <select
                        id="reg-trace"
                        value={targetTraceId}
                        onChange={(e) => setTargetTraceId(e.target.value)}
                        className="input-field text-xs"
                      >
                        <option value="">Latest matching trace ({activeTest.target_trace_name || 'any'})</option>
                        {traces.map((tr) => (
                          <option key={tr.id} value={tr.id}>
                            [{tr.status.toUpperCase()}] {tr.name} ({shortId(tr.id)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => void handleRun()}
                      className="btn-primary"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {running ? 'Running…' : 'Run Test'}
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {runs.map((run) => (
                    <div key={run.id} className="panel p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            run.passed ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {run.passed ? (
                            <CheckCircle2 className="h-4 w-4" />
                          ) : (
                            <XCircle className="h-4 w-4" />
                          )}
                          {run.summary}
                        </span>
                        <span className="font-mono-num text-[11px] text-ink-muted">
                          {formatTimestamp(run.created_at)}
                        </span>
                      </div>

                      <div className="divide-y divide-line rounded-md border border-line bg-canvas">
                        {run.assertion_results_json.map((a, idx) => (
                          <div key={idx} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                            <div>
                              <span
                                className={`font-mono-num font-semibold ${
                                  a.passed ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                [{a.passed ? 'PASS' : 'FAIL'}] {a.name}
                              </span>
                              <div className="mt-0.5 text-[11px] text-ink-secondary">
                                {a.evidence}
                              </div>
                            </div>
                            <span className="shrink-0 font-mono-num text-[10px] text-ink-muted">
                              exp: {JSON.stringify(a.expected)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  {runs.length === 0 && (
                    <div className="panel p-6 text-center text-xs text-ink-muted">
                      Click &ldquo;Run Test&rdquo; above to execute deterministic assertions and record evidence.
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
