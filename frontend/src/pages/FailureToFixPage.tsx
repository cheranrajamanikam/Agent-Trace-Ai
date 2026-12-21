import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Wrench, XCircle } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import { formatTimestamp, shortId } from '../utils/format';
import { JsonBlock } from '../components/ui/JsonBlock';
import { PageHeader } from '../components/ui/States';

export const FailureToFixPage: React.FC = () => {
  const { selectedProjectId } = useApp();
  const [traces, setTraces] = useState<any[]>([]);
  const [workflows, setWorkflows] = useState<any[]>([]);
  const [selectedTraceId, setSelectedTraceId] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const [tr, wfs] = await Promise.all([
      api.listTraces({ project_id: selectedProjectId || undefined, page_size: 40 }),
      api.listRemediations(),
    ]);
    setTraces(tr.items);
    const fail = tr.items.find((t) => t.status === 'error' || t.status === 'timeout') || tr.items[0];
    setSelectedTraceId((c) => c || fail?.id || '');
    setWorkflows(wfs);
  }, [selectedProjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleStart = async () => {
    if (!selectedTraceId) return;
    setCreating(true);
    try {
      await api.createRemediation(selectedTraceId);
      await load();
    } finally {
      setCreating(false);
    }
  };

  const handleDecision = async (wfId: string, decision: 'approve' | 'reject') => {
    await api.decideRemediation(wfId, decision);
    await load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Debugging"
        title="Failure-to-Fix Automation"
        subtitle="Guided pipeline from failure evidence to sanitized regression test, proposed patch, and explicit human approval."
      />

      <div className="panel flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label className="label-text">Select Trace to Remediate</label>
          <select value={selectedTraceId} onChange={(e) => setSelectedTraceId(e.target.value)} className="input-field">
            {traces.map((t) => (
              <option key={t.id} value={t.id}>
                [{t.status.toUpperCase()}] {t.name} ({shortId(t.id)})
              </option>
            ))}
          </select>
        </div>
        <button type="button" disabled={creating || !selectedTraceId} onClick={() => void handleStart()} className="btn-primary">
          <Wrench className="h-3.5 w-3.5" />
          {creating ? 'Generating Workflow…' : 'Create Fix Workflow'}
        </button>
      </div>

      <div className="space-y-4">
        {workflows.map((wf) => (
          <div key={wf.id} className="panel p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">{wf.title}</h3>
                <div className="font-mono-num text-[11px] text-ink-muted">
                  Created {formatTimestamp(wf.created_at)} · Baseline: {wf.verification_json?.baseline_summary}
                </div>
              </div>
              <span className="rounded-full border border-line bg-elevated px-3 py-1 font-mono-num text-[10px] uppercase text-ink-secondary">
                {wf.status}
              </span>
            </div>

            <JsonBlock title="Proposed Patch (Requires Human Approval — Never Auto-Applied)" data={wf.proposed_patch} dark />

            {wf.status === 'awaiting_approval' ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void handleDecision(wf.id, 'approve')} className="btn-primary text-xs">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve Remediation
                </button>
                <button type="button" onClick={() => void handleDecision(wf.id, 'reject')} className="btn-danger text-xs">
                  <XCircle className="h-3.5 w-3.5" /> Reject
                </button>
              </div>
            ) : (
              <div className="text-xs text-ink-secondary">
                Decision recorded by <strong>{wf.approved_by_email}</strong> at {formatTimestamp(wf.approved_at)}.
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
