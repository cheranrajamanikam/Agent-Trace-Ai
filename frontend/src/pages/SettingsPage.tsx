import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Plus, Save, Trash2 } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api, API_BASE_URL } from '../services/api';
import type { APIKey, APIKeyCreated } from '../types';
import { formatTimestamp } from '../utils/format';
import { JsonBlock } from '../components/ui/JsonBlock';
import { PageHeader } from '../components/ui/States';

export const SettingsPage: React.FC = () => {
  const { projects, refreshProjects } = useApp();
  const [selectedId, setSelectedId] = useState('');
  const [apiKeys, setApiKeys] = useState<APIKey[]>([]);
  const [createdKey, setCreatedKey] = useState<APIKeyCreated | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectEnv, setNewProjectEnv] = useState('development');
  const [newKeyName, setNewKeyName] = useState('local-sdk-key');

  const [webhookUrl, setWebhookUrl] = useState('');
  const [redactionKeysText, setRedactionKeysText] = useState('');
  const [savingProj, setSavingProj] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    if (projects.length > 0 && !projects.some((p) => p.id === selectedId)) {
      setSelectedId(projects[0].id);
    }
  }, [projects, selectedId]);

  const activeProject = projects.find((p) => p.id === selectedId) || null;

  useEffect(() => {
    if (!activeProject) return;
    setWebhookUrl(activeProject.replay_webhook_url || '');
    setRedactionKeysText((activeProject.redaction_keys || []).join(', '));
  }, [activeProject]);

  const loadKeys = useCallback(async (projectId: string) => {
    if (!projectId) return;
    const list = await api.listApiKeys(projectId);
    setApiKeys(list);
  }, []);

  useEffect(() => {
    if (selectedId) void loadKeys(selectedId);
  }, [selectedId, loadKeys]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    const created = await api.createProject({
      name: newProjectName.trim(),
      environment: newProjectEnv,
    });
    setNewProjectName('');
    await refreshProjects();
    setSelectedId(created.id);
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    setSavingProj(true);
    setSaveMessage(null);
    try {
      await api.updateProject(activeProject.id, {
        replay_webhook_url: webhookUrl.trim() || null,
        redaction_keys: redactionKeysText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      await refreshProjects();
      setSaveMessage('Project settings saved.');
    } finally {
      setSavingProj(false);
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !newKeyName.trim()) return;
    const created = await api.createApiKey(selectedId, newKeyName.trim());
    setCreatedKey(created);
    setCopiedKey(false);
    await loadKeys(selectedId);
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!selectedId || !window.confirm('Revoke this API key immediately?')) return;
    await api.revokeApiKey(selectedId, keyId);
    await loadKeys(selectedId);
  };

  const sdkSnippet = `from agenttrace import AgentTrace

client = AgentTrace(
    api_key="${createdKey ? createdKey.raw_key : 'YOUR_PROJECT_API_KEY'}",
    endpoint="${API_BASE_URL}",
)

with client.trace("my-agent", input={"prompt": "Hello"}) as trace:
    with trace.span("call-llm", span_type="llm", model="gemini-2.5-flash") as span:
        span.set_output({"text": "Hi there!"})
    trace.set_output({"reply": "Hi there!"})`;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Settings"
        title="Settings & API Keys"
        subtitle="Manage projects, hashed ingestion API keys, sensitive-field redaction, and Replay webhooks."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Project list + create */}
        <div className="space-y-4 lg:col-span-4">
          <div className="panel space-y-2 p-4">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Projects ({projects.length})
            </h2>
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedId(p.id);
                  setCreatedKey(null);
                  setSaveMessage(null);
                }}
                className={`flex w-full items-center justify-between rounded-md border px-3 py-2.5 text-left text-xs transition-colors ${
                  selectedId === p.id
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-canvas text-ink-secondary hover:bg-hover'
                }`}
              >
                <span className="truncate font-medium">{p.name}</span>
                <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] uppercase text-ink-muted">
                  {p.environment}
                </span>
              </button>
            ))}
          </div>

          <form onSubmit={handleCreateProject} className="panel space-y-3 p-4">
            <h3 className="text-xs font-semibold text-ink">Create New Project</h3>
            <input
              required
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="Support Agent Prod"
              className="input-field text-xs"
            />
            <select
              aria-label="Project environment"
              value={newProjectEnv}
              onChange={(e) => setNewProjectEnv(e.target.value)}
              className="input-field text-xs"
            >
              <option value="development">development</option>
              <option value="staging">staging</option>
              <option value="production">production</option>
            </select>
            <button type="submit" className="btn-secondary w-full text-xs">
              <Plus className="h-3.5 w-3.5" />
              Create Project
            </button>
          </form>
        </div>

        {/* Right: Active Project API Keys + Security Settings */}
        <div className="space-y-5 lg:col-span-8">
          {activeProject && (
            <>
              <div className="panel space-y-4 p-5">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-accent" />
                  <h2 className="text-sm font-semibold text-ink">
                    API Keys — {activeProject.name}
                  </h2>
                </div>
                <p className="text-xs text-ink-secondary">
                  Keys are stored as SHA-256 hashes. Raw values are shown exactly once at creation.
                </p>

                <form onSubmit={handleCreateKey} className="flex flex-col gap-2 sm:flex-row">
                  <input
                    required
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    placeholder="Key label (e.g. windows-dev-sdk)"
                    className="input-field flex-1 text-xs"
                  />
                  <button type="submit" className="btn-primary shrink-0 text-xs">
                    <Plus className="h-3.5 w-3.5" />
                    Generate API Key
                  </button>
                </form>

                {createdKey && (
                  <div className="rounded-xl border border-emerald-600/30 bg-emerald-500/10 p-4">
                    <div className="mb-1.5 text-xs font-semibold text-accent-ink">
                      Copy your new API key now — it will not be shown again:
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 overflow-x-auto rounded bg-canvas px-3 py-2 font-mono-num text-xs text-ink">
                        {createdKey.raw_key}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(createdKey.raw_key);
                          setCopiedKey(true);
                        }}
                        className="btn-secondary shrink-0 text-xs"
                      >
                        {copiedKey ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedKey ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="divide-y divide-line rounded-md border border-line bg-canvas">
                  {apiKeys.length === 0 ? (
                    <div className="px-4 py-5 text-center text-xs text-ink-muted">
                      No API keys created for this project yet.
                    </div>
                  ) : (
                    apiKeys.map((k) => (
                      <div
                        key={k.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-medium text-ink">{k.name}</div>
                          <div className="font-mono-num text-[11px] text-ink-muted">
                            {k.key_prefix}•••••••• · Created {formatTimestamp(k.created_at)}
                            {k.last_used_at ? ` · Last used ${formatTimestamp(k.last_used_at)}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeKey(k.id)}
                          className="btn-danger px-2.5 py-1 text-[11px]"
                        >
                          <Trash2 className="h-3 w-3" />
                          Revoke
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <form onSubmit={handleSaveProject} className="panel space-y-4 p-5">
                <h2 className="text-sm font-semibold text-ink">Redaction &amp; Replay Webhook</h2>
                <div>
                  <label className="label-text">
                    Custom Sensitive Redaction Keys (comma-separated)
                  </label>
                  <input
                    value={redactionKeysText}
                    onChange={(e) => setRedactionKeysText(e.target.value)}
                    placeholder="internal_billing_pin, customer_ssn"
                    className="input-field font-mono-num text-xs"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Added to built-in redaction keys (password, api_key, token, authorization, sk-*, AIza*, etc.).
                  </p>
                </div>

                <div>
                  <label className="label-text">
                    Optional Live Replay Webhook URL (Replay Studio Mode 3)
                  </label>
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://your-agent.example.com/replay"
                    className="input-field font-mono-num text-xs"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-emerald-400">{saveMessage || ''}</span>
                  <button type="submit" disabled={savingProj} className="btn-primary text-xs">
                    <Save className="h-3.5 w-3.5" />
                    {savingProj ? 'Saving…' : 'Save Settings'}
                  </button>
                </div>
              </form>

              <JsonBlock title="Python SDK Snippet" data={sdkSnippet} maxHeight="max-h-72" />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
