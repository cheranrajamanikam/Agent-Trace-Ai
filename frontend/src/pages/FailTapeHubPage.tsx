import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Coins,
  FileJson,
  Layers,
  ListChecks,
  RefreshCw,
  ShieldAlert,
  ShieldPlus,
  Trash2,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import { formatDuration, shortId } from '../utils/format';
import { SeverityBadge, StatusBadge } from '../components/ui/Badges';
import { GlassCard } from '../components/ui/GlassCard';
import { ErrorState, LoadingState, PageHeader } from '../components/ui/States';

type HubTab = 'cost' | 'families' | 'reviews' | 'contracts' | 'shield';

export const FailTapeHubPage: React.FC = () => {
  const { selectedProjectId, projects } = useApp();
  const [tab, setTab] = useState<HubTab>('cost');
  const [cost, setCost] = useState<any | null>(null);
  const [families, setFamilies] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [shield, setShield] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New tool contract form
  const [toolName, setToolName] = useState('');
  const [inputSchemaText, setInputSchemaText] = useState(
    '{\n  "type": "object",\n  "required": ["id"],\n  "properties": { "id": { "type": "string" } }\n}',
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, f, r, ct, sh] = await Promise.all([
        api.getCostLens(selectedProjectId || undefined),
        api.listFailureFamilies(selectedProjectId || undefined),
        api.listReviews(),
        api.listContracts(selectedProjectId || undefined),
        api.scanShieldWorkspace(40),
      ]);
      setCost(c);
      setFamilies(f);
      setReviews(r);
      setContracts(ct);
      setShield(sh);
    } catch (err: any) {
      setError(err?.message || 'Failed to load FailTape hub data.');
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRebuildFamilies = async () => {
    const res = await api.rebuildFailureFamilies(selectedProjectId || undefined);
    setFamilies(res.families || []);
    setNotice(`Clustered ${res.rebuilt} failure families from recorded errors.`);
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    const projId = selectedProjectId || projects[0]?.id;
    if (!projId || !toolName.trim()) return;
    try {
      const schema = JSON.parse(inputSchemaText);
      await api.upsertContract({ project_id: projId, tool_name: toolName.trim(), input_schema: schema });
      setToolName('');
      setNotice('Saved tool contract schema.');
      void loadAll();
    } catch (err: any) {
      setError(err?.message || 'Invalid JSON schema.');
    }
  };

  const tabs: Array<{ id: HubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'cost', label: 'Cost Lens', icon: Coins },
    { id: 'families', label: `Failure Families (${families.length})`, icon: Layers },
    { id: 'reviews', label: `Review Queue (${reviews.length})`, icon: ListChecks },
    { id: 'contracts', label: `Tool Contracts (${contracts.length})`, icon: FileJson },
    { id: 'shield', label: 'Secret Shield', icon: ShieldAlert },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="FailTape Platform"
        title="Cost, Families, Reviews, Contracts & Shield"
        subtitle="Deterministic cost attribution, error clustering, human triage queues, JSON Schema tool contracts, and secret/injection scanning."
        actions={
          <button type="button" onClick={() => void loadAll()} className="btn-secondary text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        }
      />

      <div className="flex flex-wrap gap-1.5 border-b border-line pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
              tab === t.id
                ? 'border-emerald-400/35 bg-accent-soft text-accent'
                : 'border-transparent text-ink-secondary hover:bg-elevated hover:text-ink'
            }`}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-accent">
          {notice}
        </div>
      )}
      {error && <ErrorState message={error} onRetry={() => void loadAll()} />}
      {loading && <LoadingState label="Analyzing workspace telemetry…" />}

      {!loading && tab === 'cost' && cost && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <GlassCard tilt className="p-5">
              <div className="text-xs text-ink-muted">Total Runs</div>
              <div className="mt-2 font-display text-4xl text-ink">{cost.total_runs}</div>
            </GlassCard>
            <GlassCard tilt className="p-5">
              <div className="text-xs text-ink-muted">Total Tokens</div>
              <div className="mt-2 font-display text-4xl text-ink">{Number(cost.total_tokens || 0).toLocaleString()}</div>
            </GlassCard>
            <GlassCard tilt className="p-5">
              <div className="text-xs text-ink-muted">Total Est. Cost</div>
              <div className="mt-2 font-display text-4xl text-accent">${Number(cost.total_cost_usd || 0).toFixed(5)}</div>
            </GlassCard>
            <GlassCard tilt className="p-5">
              <div className="text-xs text-ink-muted">Avg Cost / Run</div>
              <div className="mt-2 font-display text-4xl text-ink">${Number(cost.avg_cost_per_run_usd || 0).toFixed(5)}</div>
            </GlassCard>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <GlassCard className="p-5">
              <h3 className="mb-3 text-sm font-semibold text-ink">By Model</h3>
              <div className="space-y-2 text-xs font-mono-num">
                {(cost.by_model || []).map((m: any) => (
                  <div key={m.model} className="flex items-center justify-between rounded-xl border border-line bg-elevated/60 px-3.5 py-2">
                    <span className="text-ink">{m.model}</span>
                    <span className="text-ink-secondary">{m.tokens} tok · <strong className="text-accent">${m.cost_usd.toFixed(6)}</strong></span>
                  </div>
                ))}
              </div>
            </GlassCard>
            <GlassCard className="p-5">
              <h3 className="mb-3 text-sm font-semibold text-ink">By Project</h3>
              <div className="space-y-2 text-xs font-mono-num">
                {(cost.by_project || []).map((p: any) => (
                  <div key={p.project_id} className="flex items-center justify-between rounded-xl border border-line bg-elevated/60 px-3.5 py-2">
                    <span className="text-ink">{p.project_name}</span>
                    <span className="text-ink-secondary">{p.runs} runs · <strong className="text-accent">${p.cost_usd.toFixed(6)}</strong></span>
                  </div>
                ))}
              </div>
            </GlassCard>
          </div>
        </div>
      )}

      {!loading && tab === 'families' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => void handleRebuildFamilies()} className="btn-primary text-xs">
              <Layers className="h-3.5 w-3.5" /> Rebuild Failure Families
            </button>
          </div>
          {families.length === 0 ? (
            <GlassCard className="p-8 text-center text-sm text-ink-muted">
              No clustered failure families yet. Click &ldquo;Rebuild Failure Families&rdquo; to fingerprint failed traces.
            </GlassCard>
          ) : (
            <div className="space-y-3">
              {families.map((f) => (
                <GlassCard key={f.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full px-2 py-0.5 font-mono-num text-[10px] at-badge-rose">{f.error_type}</span>
                      {f.tool_name && <span className="rounded-full px-2 py-0.5 font-mono-num text-[10px] at-badge-amber">{f.tool_name}</span>}
                      <span className="font-mono-num text-xs font-semibold text-ink">{f.title}</span>
                    </div>
                    {f.sample_message && <p className="mt-1.5 font-mono-num text-xs text-ink-muted">{f.sample_message}</p>}
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right font-mono-num">
                      <div className="text-lg font-semibold text-rose-600 dark:text-rose-300">{f.occurrence_count}×</div>
                      <div className="text-[10px] text-ink-muted">occurrences</div>
                    </div>
                    {f.sample_trace_id && (
                      <Link to={`/traces/${f.sample_trace_id}`} className="btn-secondary text-xs">
                        Inspect
                      </Link>
                    )}
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && tab === 'reviews' && (
        <div className="space-y-3">
          {reviews.length === 0 ? (
            <GlassCard className="p-8 text-center text-sm text-ink-muted">
              No review items yet. Queue any trace for triage from Trace Detail.
            </GlassCard>
          ) : (
            reviews.map((r) => (
              <GlassCard key={r.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={r.status} compact />
                    <span className="rounded-full px-2 py-0.5 font-mono-num text-[10px] at-badge-mint">{r.label}</span>
                    <Link to={`/traces/${r.trace_id}`} className="font-mono-num text-xs text-accent hover:underline">
                      trace {shortId(r.trace_id)}
                    </Link>
                  </div>
                  {r.notes && <p className="text-xs text-ink-secondary">{r.notes}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {!r.regression_test_id ? (
                    <button
                      type="button"
                      onClick={() => void api.convertReviewToTest(r.id).then(() => loadAll())}
                      className="btn-primary text-xs"
                    >
                      <ShieldPlus className="h-3.5 w-3.5" /> Convert to Test
                    </button>
                  ) : (
                    <Link to="/regressions" className="btn-secondary text-xs">
                      View Test
                    </Link>
                  )}
                </div>
              </GlassCard>
            ))
          )}
        </div>
      )}

      {!loading && tab === 'contracts' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <GlassCard className="p-5 lg:col-span-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">Register Tool Contract</h3>
            <form onSubmit={handleCreateContract} className="space-y-3">
              <div>
                <label className="label-text">Tool Name</label>
                <input
                  type="text"
                  required
                  value={toolName}
                  onChange={(e) => setToolName(e.target.value)}
                  placeholder="lookup_customer"
                  className="input-field font-mono-num text-xs"
                />
              </div>
              <div>
                <label className="label-text">Input JSON Schema</label>
                <textarea
                  rows={6}
                  value={inputSchemaText}
                  onChange={(e) => setInputSchemaText(e.target.value)}
                  className="input-field font-mono-num text-xs"
                />
              </div>
              <button type="submit" className="btn-primary w-full text-xs">
                Save Contract
              </button>
            </form>
          </GlassCard>
          <div className="space-y-3 lg:col-span-7">
            {contracts.length === 0 ? (
              <GlassCard className="p-8 text-center text-sm text-ink-muted">
                No tool contracts registered yet.
              </GlassCard>
            ) : (
              contracts.map((c) => (
                <GlassCard key={c.id} className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-mono-num text-sm font-semibold text-ink">{c.tool_name}</span>
                      <span className={`ml-2 rounded-full px-2 py-0.5 font-mono-num text-[10px] ${c.violation_count > 0 ? 'at-badge-rose' : 'at-badge-emerald'}`}>
                        {c.violation_count} violations
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void api.deleteContract(c.id).then(() => loadAll())}
                      className="rounded-full p-1.5 text-ink-muted hover:text-rose-400"
                      aria-label={`Delete contract ${c.tool_name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <pre className="mt-2 overflow-auto rounded-xl border border-line bg-elevated/60 p-2.5 font-mono-num text-[11px] text-ink-secondary">
                    {JSON.stringify(c.input_schema, null, 2)}
                  </pre>
                </GlassCard>
              ))
            )}
          </div>
        </div>
      )}

      {!loading && tab === 'shield' && shield && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <GlassCard className="p-4">
              <div className="text-xs text-ink-muted">Traces Scanned</div>
              <div className="mt-1 font-display text-3xl text-ink">{shield.scanned_traces}</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-xs text-ink-muted">Flagged Traces</div>
              <div className="mt-1 font-display text-3xl text-amber-600 dark:text-amber-300">{shield.flagged_traces}</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-xs text-ink-muted">Secret Leaks</div>
              <div className="mt-1 font-display text-3xl text-rose-600 dark:text-rose-300">{shield.total_secret_leaks}</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-xs text-ink-muted">Prompt Injections</div>
              <div className="mt-1 font-display text-3xl text-rose-600 dark:text-rose-300">{shield.total_prompt_injections}</div>
            </GlassCard>
          </div>
          {shield.results.length === 0 ? (
            <GlassCard className="p-8 text-center text-sm text-accent">
              No secret leaks or prompt injection patterns detected across {shield.scanned_traces} scanned traces.
            </GlassCard>
          ) : (
            shield.results.map((r: any) => (
              <GlassCard key={r.trace_id} className="space-y-2 p-5">
                <div className="flex items-center justify-between">
                  <Link to={`/traces/${r.trace_id}`} className="font-semibold text-ink hover:text-accent">
                    {r.trace_name} <span className="font-mono-num text-xs text-ink-muted">({shortId(r.trace_id)})</span>
                  </Link>
                  <SeverityBadge severity={r.highest_severity} />
                </div>
                {r.findings.map((f: any, idx: number) => (
                  <div key={idx} className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] px-3 py-2 text-xs">
                    <span className="font-mono-num text-[10px] font-semibold uppercase text-rose-700 dark:text-rose-300">
                      {f.category} · {f.rule_id}
                    </span>{' '}
                    <span className="text-ink-muted">@ {f.location}</span>
                    <div className="mt-1 font-mono-num text-[11px] text-ink-secondary">{f.evidence}</div>
                    <div className="mt-0.5 text-[11px] text-ink-muted">{f.recommendation}</div>
                  </div>
                ))}
              </GlassCard>
            ))
          )}
        </div>
      )}
      <div className="sr-only">{formatDuration(0)}</div>
    </div>
  );
};
