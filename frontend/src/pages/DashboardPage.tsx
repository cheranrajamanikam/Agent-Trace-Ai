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
  const { selectedProjectId, projects, theme } = useApp();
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
    projects.find((p) => p.id === selectedProjectId)?.name || 'all projects';

  return (
    <div>
      <PageHeader
        eyebrow="Overview"
        title="Observability Dashboard"
        subtitle={`Real database-backed execution metrics for ${activeProjectName}.`}
        actions={
          <button type="button" onClick={() => void loadMetrics()} className="btn-secondary text-xs">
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
          <JsonBlock title="Python SDK Quickstart" data={SDK_SNIPPET} maxHeight="max-h-96" dark />
        </div>
      )}

      {!loading && !error && metrics && metrics.total_traces > 0 && (
        <div className="space-y-6">
          {/* KPI Grid — Editorial serif numerals inspired by reference */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="panel p-5">
              <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                <span>Total Executions</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-accent">
                  <Activity className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-3 font-display text-5xl leading-none text-ink">
                {metrics.total_traces}
              </div>
              <div className="mt-2 font-mono-num text-[11px] text-ink-muted">
                {metrics.total_spans} recorded spans
              </div>
            </div>

            <div className="panel p-5">
              <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                <span>Success Rate</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-3 font-display text-5xl leading-none text-accent">
                {metrics.success_rate.toFixed(1)}%
              </div>
              <div className="mt-2 font-mono-num text-[11px] text-ink-muted">
                {metrics.success_count} succeeded runs
              </div>
            </div>

            <div className="panel p-5">
              <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                <span>Failed / Timeout</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600">
                  <AlertTriangle className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-3 font-display text-5xl leading-none text-rose-600">
                {metrics.error_count + metrics.timeout_count}
              </div>
              <div className="mt-2 font-mono-num text-[11px] text-ink-muted">
                {metrics.error_count} errors · {metrics.timeout_count} timeouts
              </div>
            </div>

            <div className="panel p-5">
              <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                <span>Average Latency</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-elevated text-ink-secondary">
                  <Clock className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-3 font-display text-5xl leading-none text-ink">
                {formatDuration(metrics.avg_duration_ms)}
              </div>
              <div className="mt-2 font-mono-num text-[11px] text-ink-muted">
                P95: {formatDuration(metrics.p95_duration_ms)}
              </div>
            </div>
          </div>

          {/* Trend + Error Distribution */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="panel p-6 lg:col-span-8">
              <div className="mb-5">
                <h2 className="text-sm font-semibold text-ink">Execution Activity (14 Days)</h2>
                <p className="text-xs text-ink-muted">
                  Daily succeeded vs. failed recorded traces
                </p>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.daily_trend}>
                    <CartesianGrid
                      stroke={theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(17,19,18,0.07)'}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(v: string) => v.slice(5)}
                      tick={{ fill: '#7a827d', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#7a827d', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={30}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: theme === 'dark' ? '#141716' : '#ffffff',
                        border: theme === 'dark' ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(17,19,18,0.1)',
                        borderRadius: '12px',
                        boxShadow: '0 8px 24px rgba(17,19,18,0.08)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="success" stackId="a" fill="#10b981" name="Success" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="error" stackId="a" fill="#e11d48" name="Error / Timeout" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="panel p-6 lg:col-span-4">
              <h2 className="text-sm font-semibold text-ink">Error Distribution</h2>
              <p className="mb-5 text-xs text-ink-muted">
                Observed exception types &amp; failing tools
              </p>
              {metrics.error_distribution.length === 0 ? (
                <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-line text-xs text-ink-muted">
                  No errors recorded in this scope.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {metrics.error_distribution.map((item) => {
                    const maxCount = metrics.error_distribution[0]?.count || 1;
                    const pct = Math.max(8, (item.count / maxCount) * 100);
                    return (
                      <div key={`${item.category}-${item.label}`}>
                        <div className="mb-1.5 flex items-center justify-between text-xs">
                          <span className="truncate pr-2 font-mono-num text-ink-secondary">
                            {item.label}
                          </span>
                          <span className="font-mono-num font-semibold text-rose-600">
                            {item.count}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-elevated">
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

          {/* Recent traces + Projects */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="panel overflow-hidden lg:col-span-8">
              <div className="flex items-center justify-between border-b border-line px-6 py-4">
                <h2 className="text-sm font-semibold text-ink">Recent Traces</h2>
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
                  <thead className="border-b border-line bg-elevated/60 text-[11px] uppercase tracking-wider text-ink-muted">
                    <tr>
                      <th className="px-6 py-3 font-medium">Trace</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-3 py-3 font-medium">Model</th>
                      <th className="px-3 py-3 font-medium text-right">Duration</th>
                      <th className="px-6 py-3 font-medium text-right">Started</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {metrics.recent_traces.map((t) => (
                      <tr key={t.id} className="transition-colors hover:bg-elevated/60">
                        <td className="px-6 py-3.5">
                          <Link
                            to={`/traces/${t.id}`}
                            className="font-semibold text-ink hover:text-accent"
                          >
                            {t.name}
                          </Link>
                          <div className="font-mono-num text-[11px] text-ink-muted">
                            {shortId(t.id)} · {t.span_count} spans
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <StatusBadge status={t.status} compact />
                        </td>
                        <td className="px-3 py-3.5 font-mono-num text-ink-secondary">
                          {t.model_name || '—'}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono-num text-ink">
                          {formatDuration(t.duration_ms)}
                        </td>
                        <td className="px-6 py-3.5 text-right text-ink-muted">
                          {formatRelativeTime(t.start_time)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="panel p-6 lg:col-span-4">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">Projects</h2>
                <Link to="/settings" className="text-xs font-medium text-accent hover:underline">
                  Manage
                </Link>
              </div>
              <div className="space-y-3">
                {metrics.projects_summary.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-2xl border border-line bg-elevated px-4 py-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="truncate text-xs font-semibold text-ink">{p.name}</span>
                      <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-medium uppercase text-ink-muted">
                        {p.environment}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono-num text-[11px] text-ink-secondary">
                      <span>{p.trace_count} traces</span>
                      <span className={p.error_count > 0 ? 'text-rose-600' : 'text-accent'}>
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
