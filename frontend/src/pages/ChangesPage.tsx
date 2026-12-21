import React, { useCallback, useEffect, useState } from 'react';
import { GitCommit, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import { formatTimestamp } from '../utils/format';
import { EmptyState, PageHeader } from '../components/ui/States';

export const ChangesPage: React.FC = () => {
  const { projects, selectedProjectId } = useApp();
  const [items, setItems] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [changeType, setChangeType] = useState('release');
  const [versionRef, setVersionRef] = useState('');
  const [agentName, setAgentName] = useState('');

  const load = useCallback(async () => {
    const list = await api.listChanges(selectedProjectId || undefined);
    setItems(list);
  }, [selectedProjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const pid = selectedProjectId || projects[0]?.id;
    if (!pid) return;
    await api.createChange({
      project_id: pid,
      title: title.trim(),
      change_type: changeType,
      version_ref: versionRef.trim() || undefined,
      agent_name: agentName.trim() || undefined,
    });
    setTitle('');
    setVersionRef('');
    setShowForm(false);
    await load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence"
        title="Causal Change Ledger"
        subtitle="Correlate releases, prompt edits, model swaps, and config changes with before/after reliability metrics."
        actions={
          <button type="button" onClick={() => setShowForm((v) => !v)} className="btn-primary text-xs">
            <Plus className="h-3.5 w-3.5" /> Log Change
          </button>
        }
      />

      {showForm && (
        <form onSubmit={handleCreate} className="panel grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Upgraded prompt template v2" className="input-field lg:col-span-2" />
          <select value={changeType} onChange={(e) => setChangeType(e.target.value)} className="input-field">
            <option value="release">release</option>
            <option value="prompt_version">prompt_version</option>
            <option value="model_change">model_change</option>
            <option value="tool_config">tool_config</option>
            <option value="env_config">env_config</option>
          </select>
          <input value={versionRef} onChange={(e) => setVersionRef(e.target.value)} placeholder="v2.1.0" className="input-field font-mono-num" />
          <input value={agentName} onChange={(e) => setAgentName(e.target.value)} placeholder="Agent name (optional)" className="input-field sm:col-span-2" />
          <button type="submit" className="btn-primary sm:col-span-2">Save Change Event</button>
        </form>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={<GitCommit className="h-5 w-5" />}
          title="No changes logged yet"
          description="Record deployments, prompt versions, or model updates to inspect temporal correlation with failure rate and latency shifts."
        />
      ) : (
        <div className="space-y-4">
          {items.map((c) => (
            <div key={c.id} className="panel p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-emerald-600/20 bg-emerald-500/10 px-2.5 py-0.5 font-mono-num text-[10px] font-semibold uppercase text-accent">
                      {c.change_type}
                    </span>
                    <h3 className="text-sm font-semibold text-ink">{c.title}</h3>
                    {c.version_ref && <span className="font-mono-num text-xs text-ink-muted">{c.version_ref}</span>}
                  </div>
                  <div className="mt-1 font-mono-num text-[11px] text-ink-muted">
                    {formatTimestamp(c.occurred_at)} · confidence: {c.correlation?.correlation_confidence}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void api.deleteChange(c.id).then(load)}
                  className="rounded-full p-1.5 text-ink-muted hover:text-rose-600 dark:hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 font-mono-num text-xs sm:grid-cols-4">
                <div className="rounded-xl bg-elevated p-3 border border-line">Before: {c.correlation?.before?.count ?? 0} traces</div>
                <div className="rounded-xl bg-elevated p-3 border border-line">After: {c.correlation?.after?.count ?? 0} traces</div>
                <div className="rounded-xl bg-elevated p-3 border border-line">Fail Δ: {c.correlation?.failure_rate_delta_pct ?? '—'}%</div>
                <div className="rounded-xl bg-elevated p-3 border border-line">Latency Δ: {c.correlation?.latency_delta_ms ?? '—'} ms</div>
              </div>
              <p className="text-[11px] italic text-ink-muted">{c.correlation?.disclaimer}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
