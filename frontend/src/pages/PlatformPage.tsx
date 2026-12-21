import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Plug, Shield, Users } from 'lucide-react';
import { api } from '../services/api';
import { formatTimestamp } from '../utils/format';
import { PageHeader } from '../components/ui/States';

export const PlatformPage: React.FC = () => {
  const [tab, setTab] = useState<'team' | 'plugins' | 'alerts' | 'audit'>('team');
  const [membersData, setMembersData] = useState<any>({ members: [], invitations: [] });
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('viewer');
  const [catalog, setCatalog] = useState<any[]>([]);
  const [installed, setInstalled] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [ruleName, setRuleName] = useState('');
  const [ruleThreshold, setRuleThreshold] = useState('1000');

  const load = useCallback(async () => {
    const [m, cat, inst, rl, ev] = await Promise.all([
      api.listMembers(),
      api.getPluginCatalog(),
      api.listPlugins(),
      api.listAlertRules(),
      api.listAlertEvents(),
    ]);
    setMembersData(m);
    setCatalog(cat);
    setInstalled(inst);
    setRules(rl);
    setEvents(ev);
    api.listAuditLogs().then(setAuditLogs).catch(() => setAuditLogs([]));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    await api.inviteMember(inviteEmail.trim(), inviteRole);
    setInviteEmail('');
    await load();
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) return;
    await api.createAlertRule({
      name: ruleName.trim(),
      metric: 'latency_ms',
      operator: 'gt',
      threshold: Number(ruleThreshold || 1000),
      severity: 'high',
    });
    setRuleName('');
    await load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform"
        title="Team, Plugins, Alerts & Audit"
        subtitle="Workspace RBAC governance, verified plugin lifecycle, alert rules, and immutable audit trail."
      />

      <div className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-surface p-1 shadow-soft">
        {[
          { id: 'team', label: 'Team & RBAC', icon: Users },
          { id: 'plugins', label: 'Plugin Marketplace', icon: Plug },
          { id: 'alerts', label: 'Alerts & Rules', icon: Bell },
          { id: 'audit', label: 'Audit Logs', icon: Shield },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
              tab === t.id ? 'bg-obsidian text-white' : 'text-ink-secondary hover:text-ink'
            }`}
          >
            <t.icon className="h-3.5 w-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'team' && (
        <div className="space-y-5">
          <form onSubmit={handleInvite} className="panel flex flex-col gap-3 p-5 sm:flex-row">
            <input required type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="teammate@company.com" className="input-field flex-1" />
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="input-field sm:w-44">
              <option value="viewer">viewer</option>
              <option value="analyst">analyst</option>
              <option value="developer">developer</option>
              <option value="auditor">auditor</option>
              <option value="admin">admin</option>
            </select>
            <button type="submit" className="btn-primary">Invite Member</button>
          </form>

          <div className="panel divide-y divide-line overflow-hidden">
            {membersData.members.map((m: any) => (
              <div key={m.id} className="flex items-center justify-between px-5 py-3.5 text-xs">
                <div>
                  <div className="font-semibold text-ink">{m.name}</div>
                  <div className="text-ink-muted">{m.email}</div>
                </div>
                <span className="rounded-full border border-emerald-600/20 bg-emerald-500/10 px-3 py-0.5 font-mono-num text-[11px] uppercase text-accent">
                  {m.role}
                </span>
              </div>
            ))}
            {membersData.invitations.map((inv: any) => (
              <div key={inv.id} className="flex items-center justify-between bg-elevated/60 px-5 py-3 text-xs">
                <span className="text-ink-secondary">{inv.email} (invited)</span>
                <span className="font-mono-num text-[10px] uppercase text-ink-muted">{inv.role} · {inv.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'plugins' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {catalog.map((p) => {
            const inst = installed.find((i) => i.plugin_id === p.plugin_id);
            return (
              <div key={p.plugin_id} className="panel flex flex-col justify-between p-5 space-y-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-full border border-emerald-600/20 bg-emerald-500/10 px-2.5 py-0.5 font-mono-num text-[10px] text-accent">
                      {p.tested_status}
                    </span>
                    <span className="font-mono-num text-[10px] text-ink-muted">v{p.version}</span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-ink">{p.name}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{p.description}</p>
                </div>
                <div className="flex gap-2">
                  {!inst ? (
                    <button
                      type="button"
                      onClick={() => void api.installPlugin(p.plugin_id).then(load)}
                      className="btn-primary w-full text-xs"
                    >
                      Install Plugin
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void api.updatePlugin(inst.id, { enabled: !inst.enabled }).then(load)}
                        className="btn-secondary flex-1 text-xs"
                      >
                        {inst.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void api.uninstallPlugin(inst.id).then(load)}
                        className="btn-danger text-xs"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'alerts' && (
        <div className="space-y-5">
          <form onSubmit={handleCreateRule} className="panel flex flex-col gap-3 p-5 sm:flex-row">
            <input required value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="High latency alert (> 1000 ms)" className="input-field flex-1" />
            <input type="number" value={ruleThreshold} onChange={(e) => setRuleThreshold(e.target.value)} className="input-field font-mono-num sm:w-36" />
            <button type="submit" className="btn-primary">Add Rule</button>
          </form>

          <div className="panel divide-y divide-line overflow-hidden">
            {rules.length === 0 ? (
              <div className="p-6 text-center text-xs text-ink-muted">No alert rules configured yet.</div>
            ) : (
              rules.map((r) => (
                <div key={r.id} className="flex items-center justify-between px-5 py-3 text-xs">
                  <span className="font-medium text-ink">{r.name}</span>
                  <span className="font-mono-num text-ink-muted">{r.metric} {r.operator} {r.threshold}</span>
                </div>
              ))
            )}
          </div>

          <div className="panel divide-y divide-line overflow-hidden">
            {events.length === 0 ? (
              <div className="p-6 text-center text-xs text-ink-muted">No alert events triggered.</div>
            ) : (
              events.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                  <span>{e.message}</span>
                  {e.status === 'open' ? (
                    <button type="button" onClick={() => void api.resolveAlertEvent(e.id).then(load)} className="btn-secondary text-[11px]">
                      Resolve
                    </button>
                  ) : (
                    <span className="font-mono-num text-[10px] uppercase text-accent">resolved</span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="panel divide-y divide-line overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-ink-muted">No audit entries recorded yet.</div>
          ) : (
            auditLogs.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                <div>
                  <span className="font-mono-num font-semibold text-ink">{a.action}</span>
                  <span className="ml-2 text-ink-muted">{a.actor_email || 'system'}</span>
                </div>
                <span className="font-mono-num text-[11px] text-ink-muted">{formatTimestamp(a.created_at)}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
