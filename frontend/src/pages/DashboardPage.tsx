import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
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
  Bell,
  CheckCircle2,
  Clock,
  Coins,
  Cpu,
  Network,
  RefreshCw,
  Terminal,
  Wrench,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import type { DashboardMetrics } from '../types';
import { classNames, formatDuration, formatRelativeTime, shortId } from '../utils/format';
import { StatusBadge } from '../components/ui/Badges';
import { GlassCard } from '../components/ui/GlassCard';
import { CircularGauge, Sparkline } from '../components/ui/MiniVisuals';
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
    with trace.span("generate-response", span_type="llm", model="gemini-3.1-flash-lite") as s:
        s.set_output({"reply": "Your refund is approved."})
    trace.set_output({"status": "approved"})`;

interface AgentMapNode {
  id: string;
  label: string;
  type: string;
  calls: number;
  errors: number;
}

interface AgentMapEdge {
  source: string;
  target: string;
  calls: number;
  errors: number;
}

interface AgentMapData {
  nodes: AgentMapNode[];
  edges: AgentMapEdge[];
}

interface AlertEventItem {
  id: string;
  rule_name?: string;
  metric?: string;
  severity?: string;
  status?: string;
  message?: string;
  created_at?: string;
}

const MiniTopologyPreview: React.FC<{ data: AgentMapData | null; isDark: boolean }> = ({
  data,
  isDark,
}) => {
  const layout = useMemo(() => {
    const nodes = data?.nodes || [];
    const edges = data?.edges || [];
    if (nodes.length === 0) return null;

    const cols: Record<string, number> = { agent: 62, llm: 185, tool: 308 };
    const counts: Record<string, number> = { agent: 0, llm: 0, tool: 0 };
    const limited: AgentMapNode[] = [];

    for (const type of ['agent', 'llm', 'tool']) {
      const bucket = nodes.filter((n) => (n.type in cols ? n.type : 'tool') === type).slice(0, 4);
      limited.push(...bucket);
    }

    const pos = new Map<string, { x: number; y: number }>();
    for (const n of limited) {
      const t = n.type in cols ? n.type : 'tool';
      const idx = counts[t]++;
      const bucketLen = limited.filter((x) => (x.type in cols ? x.type : 'tool') === t).length;
      const totalSpan = Math.max(1, bucketLen - 1) * 56;
      const startY = 104 - totalSpan / 2;
      pos.set(n.id, { x: cols[t], y: startY + idx * 56 });
    }

    const visibleEdges = edges.filter((e) => pos.has(e.source) && pos.has(e.target));
    return { limited, visibleEdges, pos };
  }, [data]);

  if (!layout) {
    return (
      <div className="flex h-44 flex-col items-center justify-center rounded-2xl border border-dashed border-line px-4 text-center text-xs text-ink-muted dark:border-white/[0.1]">
        <Network className="mb-2 h-4 w-4 text-emerald-500/70 dark:text-emerald-400/70" />
        No recorded agent-to-tool handoffs in this scope yet.
      </div>
    );
  }

  return (
    <svg viewBox="0 0 370 208" className="h-[208px] w-full" fill="none" role="img" aria-label="Agent topology preview">
      <defs>
        <filter id="dash-edge-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Column captions */}
      {[
        { x: 62, label: 'AGENTS' },
        { x: 185, label: 'MODELS' },
        { x: 308, label: 'TOOLS' },
      ].map((col) => (
        <text
          key={col.label}
          x={col.x}
          y="16"
          textAnchor="middle"
          fill={isDark ? 'rgba(168,179,173,0.65)' : '#7a827d'}
          fontSize="8.5"
          fontFamily="JetBrains Mono, monospace"
          letterSpacing="1.2"
        >
          {col.label}
        </text>
      ))}

      {layout.visibleEdges.map((e, i) => {
        const s = layout.pos.get(e.source)!;
        const d = layout.pos.get(e.target)!;
        const isErr = e.errors > 0;
        const midX = (s.x + d.x) / 2;
        return (
          <path
            key={`${e.source}-${e.target}-${i}`}
            d={`M ${s.x + 42} ${s.y} C ${midX} ${s.y}, ${midX} ${d.y}, ${d.x - 42} ${d.y}`}
            stroke={isErr ? '#fb7185' : '#34d399'}
            strokeOpacity={isErr ? 0.72 : 0.42}
            strokeWidth={Math.min(2.6, 1.1 + e.calls * 0.25)}
            filter={isDark ? 'url(#dash-edge-glow)' : undefined}
          />
        );
      })}

      {layout.limited.map((n) => {
        const p = layout.pos.get(n.id)!;
        const isErr = n.errors > 0;
        const stroke = isErr
          ? 'rgba(251,113,133,0.7)'
          : n.type === 'agent'
            ? 'rgba(52,211,153,0.65)'
            : n.type === 'llm'
              ? 'rgba(110,231,183,0.38)'
              : 'rgba(255,255,255,0.18)';
        const fill = isDark
          ? n.type === 'agent'
            ? 'rgba(16,185,129,0.14)'
            : 'rgba(22,28,25,0.92)'
          : n.type === 'agent'
            ? '#ecfdf5'
            : '#ffffff';
        const lightStroke = isErr
          ? '#e11d48'
          : n.type === 'agent'
            ? '#0f9d68'
            : 'rgba(17,19,18,0.14)';

        return (
          <g key={n.id}>
            <rect
              x={p.x - 44}
              y={p.y - 17}
              width="88"
              height="34"
              rx="10"
              fill={fill}
              stroke={isDark ? stroke : lightStroke}
              strokeWidth="1.2"
            />
            <text
              x={p.x}
              y={p.y - 2}
              textAnchor="middle"
              fill={isDark ? '#f3f6f4' : '#111312'}
              fontSize="9"
              fontWeight="600"
            >
              {n.label.length > 12 ? `${n.label.slice(0, 11)}…` : n.label}
            </text>
            <text
              x={p.x}
              y={p.y + 10}
              textAnchor="middle"
              fill={isErr ? (isDark ? '#fda4af' : '#be123c') : isDark ? '#6ee7b7' : '#0f9d68'}
              fontSize="7.5"
              fontFamily="JetBrains Mono, monospace"
            >
              {n.calls}c{n.errors > 0 ? ` · ${n.errors}e` : ''}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

export const DashboardPage: React.FC = () => {
  const { selectedProjectId, projects, theme, streamStatus } = useApp();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [agentMap, setAgentMap] = useState<AgentMapData | null>(null);
  const [alerts, setAlerts] = useState<AlertEventItem[]>([]);
  const [chartView, setChartView] = useState<'volume' | 'latency'>('volume');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isDark = theme === 'dark';

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [metricsData, mapData, alertData] = await Promise.all([
        api.getDashboardMetrics(selectedProjectId || undefined),
        api.getAgentMap(selectedProjectId || undefined).catch(() => null),
        api.listAlertEvents().catch(() => []),
      ]);
      setMetrics(metricsData);
      setAgentMap(mapData as AgentMapData | null);
      setAlerts(Array.isArray(alertData) ? alertData : []);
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

  const trendSeries = useMemo(() => {
    const daily = metrics?.daily_trend || [];
    return {
      total: daily.map((d) => d.total),
      error: daily.map((d) => d.error),
      latency: daily.map((d) => Math.round(d.avg_duration_ms || 0)),
    };
  }, [metrics]);

  const openAlerts = useMemo(
    () => alerts.filter((a) => (a.status || '').toLowerCase() !== 'resolved'),
    [alerts],
  );

  const tooltipStyle: React.CSSProperties = isDark
    ? {
        backgroundColor: 'rgba(11, 14, 12, 0.94)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        borderRadius: '14px',
        boxShadow: '0 14px 36px rgba(0, 0, 0, 0.6)',
        color: '#f3f6f4',
        fontSize: '12px',
        backdropFilter: 'blur(14px)',
      }
    : {
        backgroundColor: '#ffffff',
        border: '1px solid rgba(17, 19, 18, 0.1)',
        borderRadius: '14px',
        boxShadow: '0 8px 24px rgba(17, 19, 18, 0.08)',
        color: '#111312',
        fontSize: '12px',
      };

  const failureCount = (metrics?.error_count || 0) + (metrics?.timeout_count || 0);
  const failureRate =
    metrics?.failure_rate ??
    (metrics && metrics.total_traces > 0 ? (failureCount / metrics.total_traces) * 100 : 0);
  const toolFailureRate = metrics?.tool_failure_rate ?? 0;
  const p99Duration = metrics?.p99_duration_ms ?? 0;
  const totalTokens = metrics?.total_tokens ?? 0;
  const estimatedCost = metrics?.estimated_cost_usd ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title="Observability Dashboard"
        subtitle={`Real database-backed execution intelligence for ${activeProjectName}.`}
        actions={
          <>
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-elevated px-3 py-1.5 font-mono-num text-[11px] text-ink-secondary dark:border-white/[0.09] dark:bg-white/[0.035]">
              <span
                className={classNames(
                  'h-1.5 w-1.5 rounded-full',
                  streamStatus === 'connected'
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                    : streamStatus === 'connecting'
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-stone-500',
                )}
              />
              {streamStatus === 'connected'
                ? 'Stream live'
                : streamStatus === 'connecting'
                  ? 'Connecting'
                  : 'Snapshot'}
            </span>
            <button type="button" onClick={() => void loadMetrics()} className="btn-secondary text-xs">
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </>
        }
      />

      {loading && <LoadingState label="Computing metrics from recorded traces…" />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadMetrics()} />}

      {!loading && !error && metrics && metrics.total_traces === 0 && (
        <div className="space-y-6">
          <EmptyState
            icon={<Terminal className="h-5 w-5" />}
            title="No traces recorded yet"
            description="AgentTrace AI never displays fake metrics. Generate a project API key and run the Python SDK or `npm run examples` to stream real execution telemetry into this black-glass dashboard."
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link to="/settings" className="btn-primary">
                  Create API Key &amp; Configure SDK
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link to="/app/docs" className="btn-secondary">
                  SDK Documentation
                </Link>
              </div>
            }
          />
          <JsonBlock title="Python SDK Quickstart" data={SDK_SNIPPET} maxHeight="max-h-96" dark />
        </div>
      )}

      {!loading && !error && metrics && metrics.total_traces > 0 && (
        <div className="space-y-5">
          {/* Primary Floating 3D Black-Glass KPI Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <GlassCard tilt maxTilt={3} className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                <span>Total Executions</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-accent">
                  <Activity className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <div>
                  <div className="font-display text-5xl leading-none text-ink">
                    {metrics.total_traces.toLocaleString()}
                  </div>
                  <div className="mt-2 font-mono-num text-[11px] text-ink-muted">
                    {metrics.total_spans.toLocaleString()} recorded spans
                  </div>
                </div>
                <div className="w-24 shrink-0 pb-0.5">
                  <Sparkline data={trendSeries.total} color="emerald" height={36} />
                </div>
              </div>
            </GlassCard>

            <GlassCard tilt maxTilt={3} className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                <span>Success Rate</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-accent">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-display text-5xl leading-none text-accent">
                    {metrics.success_rate.toFixed(1)}%
                  </div>
                  <div className="mt-2 font-mono-num text-[11px] text-ink-muted">
                    {metrics.success_count.toLocaleString()} succeeded runs
                  </div>
                </div>
                <CircularGauge
                  value={metrics.success_rate}
                  size={66}
                  strokeWidth={5.5}
                  color={metrics.success_rate >= 85 ? 'emerald' : metrics.success_rate >= 65 ? 'amber' : 'rose'}
                  label={`${Math.round(metrics.success_rate)}%`}
                />
              </div>
            </GlassCard>

            <GlassCard tilt maxTilt={3} glow={failureCount > 0 ? 'rose' : 'emerald'} className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                <span>Failed / Timeout</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <div>
                  <div className="font-display text-5xl leading-none text-rose-600 dark:text-rose-300">
                    {failureCount.toLocaleString()}
                  </div>
                  <div className="mt-2 font-mono-num text-[11px] text-ink-muted">
                    {failureRate.toFixed(1)}% rate · {metrics.error_count} err · {metrics.timeout_count} t/o
                  </div>
                </div>
                <div className="w-24 shrink-0 pb-0.5">
                  <Sparkline data={trendSeries.error} color={failureCount > 0 ? 'rose' : 'neutral'} height={36} />
                </div>
              </div>
            </GlassCard>

            <GlassCard tilt maxTilt={3} className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
                <span>Average Latency</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-elevated text-ink-secondary dark:border-white/[0.1] dark:bg-white/[0.04]">
                  <Clock className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <div>
                  <div className="font-display text-5xl leading-none text-ink">
                    {formatDuration(metrics.avg_duration_ms)}
                  </div>
                  <div className="mt-2 font-mono-num text-[11px] text-ink-muted">
                    P95 {formatDuration(metrics.p95_duration_ms)} · P99 {formatDuration(p99Duration)}
                  </div>
                </div>
                <div className="w-24 shrink-0 pb-0.5">
                  <Sparkline data={trendSeries.latency} color="neutral" height={36} />
                </div>
              </div>
            </GlassCard>
          </div>

          {/* Unified Secondary Telemetry Strip */}
          <GlassCard className="grid grid-cols-2 divide-x divide-y divide-line overflow-hidden dark:divide-white/[0.07] sm:grid-cols-4 sm:divide-y-0">
            <div className="flex items-center gap-3 px-5 py-3.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-accent">
                <Cpu className="h-4 w-4" />
              </span>
              <div>
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-ink-muted">Tokens Recorded</div>
                <div className="font-mono-num text-sm font-semibold text-ink">
                  {totalTokens.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 px-5 py-3.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-accent">
                <Coins className="h-4 w-4" />
              </span>
              <div>
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-ink-muted">Est. Cost (USD)</div>
                <div className="font-mono-num text-sm font-semibold text-ink">
                  ${estimatedCost.toFixed(4)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 px-5 py-3.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                <Wrench className="h-4 w-4" />
              </span>
              <div>
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-ink-muted">Tool Failure Rate</div>
                <div className="font-mono-num text-sm font-semibold text-ink">
                  {toolFailureRate.toFixed(1)}%
                </div>
              </div>
            </div>

            <Link
              to="/platform"
              className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-elevated/60 dark:hover:bg-white/[0.03]"
            >
              <span
                className={classNames(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border',
                  openAlerts.length > 0
                    ? 'border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                    : 'border-emerald-500/20 bg-emerald-500/10 text-accent',
                )}
              >
                <Bell className="h-4 w-4" />
              </span>
              <div>
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-ink-muted">Open Alerts</div>
                <div className="font-mono-num text-sm font-semibold text-ink">
                  {openAlerts.length}
                </div>
              </div>
            </Link>
          </GlassCard>

          {/* Central Visualization Row */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <GlassCard className="p-6 lg:col-span-8">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Execution Activity (14 Days)</h2>
                  <p className="text-xs text-ink-muted">
                    {chartView === 'volume'
                      ? 'Daily succeeded vs. failed recorded traces'
                      : 'Daily average execution duration (ms)'}
                  </p>
                </div>
                <div className="inline-flex rounded-full border border-line bg-elevated p-0.5 text-[11px] font-medium dark:border-white/[0.09] dark:bg-white/[0.04]">
                  <button
                    type="button"
                    onClick={() => setChartView('volume')}
                    className={classNames(
                      'rounded-full px-3 py-1 transition-all',
                      chartView === 'volume'
                        ? 'bg-emerald-500/18 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200'
                        : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    Volume
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartView('latency')}
                    className={classNames(
                      'rounded-full px-3 py-1 transition-all',
                      chartView === 'latency'
                        ? 'bg-emerald-500/18 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200'
                        : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    Latency
                  </button>
                </div>
              </div>

              <div className="h-[248px]">
                <ResponsiveContainer width="100%" height="100%">
                  {chartView === 'volume' ? (
                    <BarChart data={metrics.daily_trend}>
                      <defs>
                        <linearGradient id="atBarSuccess" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#34d399" stopOpacity="0.95" />
                          <stop offset="100%" stopColor="#0f9d68" stopOpacity="0.65" />
                        </linearGradient>
                        <linearGradient id="atBarError" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#fb7185" stopOpacity="0.95" />
                          <stop offset="100%" stopColor="#e11d48" stopOpacity="0.65" />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        stroke={isDark ? 'rgba(255,255,255,0.055)' : 'rgba(17,19,18,0.07)'}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(v: string) => v.slice(5)}
                        tick={{ fill: isDark ? '#7d8982' : '#7a827d', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: isDark ? '#7d8982' : '#7a827d', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={30}
                      />
                      <Tooltip contentStyle={tooltipStyle} cursor={{ fill: isDark ? 'rgba(255,255,255,0.035)' : 'rgba(17,19,18,0.04)' }} />
                      <Bar dataKey="success" stackId="a" fill="url(#atBarSuccess)" name="Success" radius={[0, 0, 4, 4]} />
                      <Bar dataKey="error" stackId="a" fill="url(#atBarError)" name="Error / Timeout" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  ) : (
                    <AreaChart data={metrics.daily_trend}>
                      <defs>
                        <linearGradient id="atLatencyFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#34d399" stopOpacity="0.32" />
                          <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        stroke={isDark ? 'rgba(255,255,255,0.055)' : 'rgba(17,19,18,0.07)'}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(v: string) => v.slice(5)}
                        tick={{ fill: isDark ? '#7d8982' : '#7a827d', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: isDark ? '#7d8982' : '#7a827d', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                        tickFormatter={(v: number) => `${Math.round(v)}ms`}
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(value: any) => [formatDuration(Number(value)), 'Avg Latency']}
                      />
                      <Area
                        type="monotone"
                        dataKey="avg_duration_ms"
                        stroke="#34d399"
                        strokeWidth={2}
                        fill="url(#atLatencyFill)"
                        activeDot={{ r: 4, fill: '#6ee7b7', stroke: '#050706', strokeWidth: 2 }}
                      />
                    </AreaChart>
                  )}
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <GlassCard className="flex flex-col justify-between p-6 lg:col-span-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Execution Topology</h2>
                  <p className="text-xs text-ink-muted">Observed agent → model → tool flow</p>
                </div>
                <Link
                  to="/agent-map"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  Full Map
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              <MiniTopologyPreview data={agentMap} isDark={isDark} />
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3 font-mono-num text-[10.5px] text-ink-muted dark:border-white/[0.07]">
                <span>{agentMap?.nodes?.length || 0} nodes</span>
                <span>{agentMap?.edges?.length || 0} observed links</span>
              </div>
            </GlassCard>
          </div>

          {/* Bottom Operational Row */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <GlassCard className="overflow-hidden lg:col-span-8">
              <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-white/[0.07]">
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
                  <thead className="border-b border-line bg-elevated/60 font-mono-num text-[10.5px] uppercase tracking-wider text-ink-muted dark:border-white/[0.07] dark:bg-white/[0.025]">
                    <tr>
                      <th className="px-6 py-3 font-medium">Trace</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-3 py-3 font-medium">Model</th>
                      <th className="px-3 py-3 text-right font-medium">Duration</th>
                      <th className="px-6 py-3 text-right font-medium">Started</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line dark:divide-white/[0.06]">
                    {metrics.recent_traces.map((t) => (
                      <tr
                        key={t.id}
                        className="transition-colors hover:bg-elevated/60 dark:hover:bg-emerald-500/[0.045]"
                      >
                        <td className="px-6 py-3.5">
                          <Link
                            to={`/traces/${t.id}`}
                            className="font-semibold text-ink transition-colors hover:text-accent"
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
            </GlassCard>

            <div className="space-y-5 lg:col-span-4">
              <GlassCard className="p-6">
                <h2 className="text-sm font-semibold text-ink">Error Distribution</h2>
                <p className="mb-4 text-xs text-ink-muted">
                  Observed exception types &amp; failing tools
                </p>
                {metrics.error_distribution.length === 0 ? (
                  <div className="flex h-28 items-center justify-center rounded-2xl border border-dashed border-line text-xs text-ink-muted dark:border-white/[0.1]">
                    No errors recorded in this scope.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {metrics.error_distribution.map((item) => {
                      const maxCount = metrics.error_distribution[0]?.count || 1;
                      const pct = Math.max(8, (item.count / maxCount) * 100);
                      return (
                        <div key={`${item.category}-${item.label}`}>
                          <div className="mb-1.5 flex items-center justify-between text-xs">
                            <span className="truncate pr-2 font-mono-num text-ink-secondary">
                              {item.label}
                            </span>
                            <span className="font-mono-num font-semibold text-rose-600 dark:text-rose-300">
                              {item.count}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated dark:bg-white/[0.06]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-rose-500 to-rose-400"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </GlassCard>

              <GlassCard className="p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-ink">Projects &amp; Alerts</h2>
                  <Link to="/settings" className="text-xs font-medium text-accent hover:underline">
                    Manage
                  </Link>
                </div>
                <div className="space-y-2.5">
                  {metrics.projects_summary.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-line bg-elevated/70 px-3.5 py-2.5 dark:border-white/[0.07] dark:bg-white/[0.03]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-ink">{p.name}</span>
                        <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[9.5px] font-medium uppercase text-ink-muted dark:border-white/[0.09] dark:bg-white/[0.04]">
                          {p.environment}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between font-mono-num text-[11px] text-ink-secondary">
                        <span>{p.trace_count} traces</span>
                        <span className={p.error_count > 0 ? 'text-rose-600 dark:text-rose-300' : 'text-accent'}>
                          {p.trace_count > 0 ? `${p.success_rate}% ok` : 'no traces'}
                        </span>
                      </div>
                    </div>
                  ))}

                  {openAlerts.length > 0 && (
                    <div className="pt-2">
                      <div className="mb-2 font-mono-num text-[10px] uppercase tracking-wider text-rose-600 dark:text-rose-300">
                        Active Alerts ({openAlerts.length})
                      </div>
                      {openAlerts.slice(0, 2).map((a) => (
                        <div
                          key={a.id}
                          className="mb-2 rounded-xl border border-rose-500/25 bg-rose-500/[0.07] px-3 py-2 text-[11px] text-rose-700 dark:text-rose-200"
                        >
                          <div className="font-semibold">{a.rule_name || a.metric || 'Alert'}</div>
                          {a.message && <div className="mt-0.5 opacity-85">{a.message}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </GlassCard>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
