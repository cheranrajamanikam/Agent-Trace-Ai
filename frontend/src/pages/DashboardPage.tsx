import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import type { DashboardMetrics } from '../types';
import { formatDuration, formatRelativeTime, shortId } from '../utils/format';
import { StatusBadge } from '../components/ui/Badges';
import { JsonBlock } from '../components/ui/JsonBlock';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/ui/States';

const SDK_SNIPPET = `from agenttrace import AgentTrace

client = AgentTrace(
    api_key="YOUR_PROJECT_API_KEY",
    endpoint="http://127.0.0.1:8000"
)

with client.trace("customer-support-agent", input={"ticket": "refund"}) as trace:
    with trace.span("retrieve-customer", span_type="tool", tool_name="customer_db") as s:
        s.set_output({"tier": "pro"})
    with trace.span("generate-response", span_type="llm", model="gemini-2.5-flash") as s:
        s.set_output({"reply": "Your refund is approved."})
    trace.set_output({"status": "approved"})`;

export const DashboardPage: React.FC = () => {
  const { selectedProjectId, projects } = useApp();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getDashboardMetrics(selectedProjectId || undefined);
      setMetrics(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const activeProjectName =
    projects.find((p) => p.id === selectedProjectId)?.name || 'All projects';

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={`Real-time database-backed observability overview for ${activeProjectName}.`}
        actions={
          <button type="button" onClick={() => void loadMetrics()} className="btn-secondary">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        }
      />

      {loading && <LoadingState label="Computing metrics from recorded traces…" />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadMetrics()} />}

      {!loading && !error && metrics && metrics.total_traces === 0 && (
        <div className="space-y-6">
          <EmptyState
            icon={<Terminal className="h-5 w-5" />}
            title="No traces recorded yet"
            description="AgentTrace AI never displays fake metrics. Generate a project API key and run the Python SDK or an example agent to populate this dashboard with real execution data."
            action={
              <Link to="/settings" className="btn-primary">
                Create API Key &amp; Configure SDK
                <ArrowRight className="h-4 w-4" />
              </Link>
            }
          />
          <JsonBlock title="Python SDK Quickstart" data={SDK_SNIPPET} maxHeight="max-h-96" />
        </div>
      )}

      {!loading && !error && metrics && metrics.total_traces > 0 && (
        <div className="space-y-6">
          {/* KPI Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="panel p-4">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <span>Total Traces</span>
                <Activity className="h-4 w-4 text-accent" />
              </div>
              <div className="mt-2 font-mono-num text-2xl font-semibold text-ink">
                {metrics.total_traces}
              </div>
              <div className="mt-1 text-xs text-ink-muted">
                {metrics.total_spans} recorded spans
              </div>
            </div>

            <div className="panel p-4">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <span>Success Rate</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="mt-2 font-mono-num text-2xl font-semibold text-emerald-400">
                {metrics.success_rate.toFixed(1)}%
              </div>
              <div className="mt-1 text-xs text-ink-muted">
                {metrics.success_count} succeeded executions
              </div>
            </div>

            <div className="panel p-4">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <span>Failed / Timeout</span>
                <AlertTriangle className="h-4 w-4 text-rose-400" />
              </div>
              <div className="mt-2 font-mono-num text-2xl font-semibold text-rose-400">
                {metrics.error_count + metrics.timeout_count}
              </div>
              <div className="mt-1 text-xs text-ink-muted">
                {metrics.error_count} errors · {metrics.timeout_count} timeouts
              </div>
            </div>

            <div className="panel p-4">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <span>Average Latency</span>
                <Clock className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-2 font-mono-num text-2xl font-semibold text-ink">
                {formatDuration(metrics.avg_duration_ms)}
              </div>
              <div className="mt-1 text-xs text-ink-muted">
                P95: {formatDuration(metrics.p95_duration_ms)}
              </div>
            </div>
          </div>

          {/* Trend + Error Distribution */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="panel p-5 lg:col-span-8">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Execution Volume (14 Days)</h2>
                  <p className="text-xs text-ink-muted">Daily succeeded vs failed recorded traces</p>
                </div>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.daily_trend}>
                    <CartesianGrid stroke="rgba(148,163,184,0.12)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(v: string) => v.slice(5)}
                      tick={{ fill: '#94a3b8', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#94a3b8', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={32}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0e1219',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="success" stackId="a" fill="#10b981" name="Success" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="error" stackId="a" fill="#f43f5e" name="Error / Timeout" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="panel p-5 lg:col-span-4">
              <h2 className="text-sm font-semibold text-ink">Error Distribution</h2>
              <p className="mb-4 text-xs text-ink-muted">Observed exception types &amp; failing tools</p>
              {metrics.error_distribution.length === 0 ? (
                <div className="flex h-48 items-center justify-center rounded-md border border-dashed border-line text-xs text-ink-muted">
                  No errors recorded in this scope.
                </div>
              ) : (
                <div className="space-y-3">
                  {metrics.error_distribution.map((item) => {
                    const maxCount = metrics.error_distribution[0]?.count || 1;
                    const pct = Math.max(8, (item.count / maxCount) * 100);
                    return (
                      <div key={`${item.category}-${item.label}`}>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <span className="truncate pr-2 font-mono-num text-ink-secondary">
                            {item.label}
                          </span>
                          <span className="font-mono-num font-semibold text-rose-400">
                            {item.count}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                          <div
                            className="h-full rounded-full bg-rose-500/80"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Recent traces + Projects summary */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="panel overflow-hidden lg:col-span-8">
              <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
                <h2 className="text-sm font-semibold text-ink">Recent Activity</h2>
                <Link
                  to="/traces"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  Open Trace Explorer
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-elevated/40 text-[11px] uppercase tracking-wider text-ink-muted">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">Trace</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">Model</th>
                      <th className="px-3 py-2.5 font-medium text-right">Duration</th>
                      <th className="px-5 py-2.5 font-medium text-right">Started</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {metrics.recent_traces.map((t) => (
                      <tr key={t.id} className="hover:bg-hover/50">
                        <td className="px-5 py-3">
                          <Link
                            to={`/traces/${t.id}`}
                            className="font-medium text-ink hover:text-accent"
                          >
                            {t.name}
                          </Link>
                          <div className="font-mono-num text-[11px] text-ink-muted">
                            {shortId(t.id)} · {t.span_count} spans
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge status={t.status} compact />
                        </td>
                        <td className="px-3 py-3 font-mono-num text-ink-secondary">
                          {t.model_name || '—'}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num text-ink-secondary">
                          {formatDuration(t.duration_ms)}
                        </td>
                        <td className="px-5 py-3 text-right text-ink-muted">
                          {formatRelativeTime(t.start_time)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="panel p-5 lg:col-span-4">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">Projects</h2>
                <Link to="/settings" className="text-xs text-accent hover:underline">
                  Manage
                </Link>
              </div>
              <div className="space-y-2.5">
                {metrics.projects_summary.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-md border border-line bg-canvas/70 px-3.5 py-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="truncate text-xs font-medium text-ink">{p.name}</span>
                      <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] uppercase text-ink-muted">
                        {p.environment}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono-num text-[11px] text-ink-secondary">
                      <span>{p.trace_count} traces</span>
                      <span className={p.error_count > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                        {p.trace_count > 0 ? `${p.success_rate}% ok` : 'no traces'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
