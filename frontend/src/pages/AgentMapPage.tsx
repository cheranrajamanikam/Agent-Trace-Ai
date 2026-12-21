import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Network, RefreshCw } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import { formatDuration } from '../utils/format';
import { GlassCard } from '../components/ui/GlassCard';
import { EmptyState, LoadingState, PageHeader } from '../components/ui/States';

export const AgentMapPage: React.FC = () => {
  const { selectedProjectId, theme } = useApp();
  const [data, setData] = useState<any>(null);
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const isDark = theme === 'dark';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAgentMap(selectedProjectId || undefined);
      setData(res);
      setSelectedNode(res.nodes?.[0] || null);
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const nodes = data?.nodes || [];
  const edges = data?.edges || [];
  const risks = data?.risks || [];

  const positions = new Map<string, { x: number; y: number }>();
  const cols = { agent: 135, llm: 420, tool: 705 } as Record<string, number>;
  const colCounts = { agent: 0, llm: 0, tool: 0 } as Record<string, number>;
  for (const n of nodes) {
    const t = n.type in cols ? n.type : 'tool';
    const idx = colCounts[t]++;
    positions.set(n.id, { x: cols[t], y: 88 + idx * 92 });
  }
  const svgH = Math.max(320, ...Array.from(positions.values()).map((p) => p.y + 72));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Observability"
        title="Cross-Agent Dependency Map"
        subtitle="Evidence-backed execution graph linking agents, delegated sub-agents, LLM models, and tools."
        actions={
          <button type="button" onClick={() => void load()} className="btn-secondary text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        }
      />

      {loading && <LoadingState label="Building agent dependency graph…" />}
      {!loading && nodes.length === 0 && (
        <EmptyState
          icon={<Network className="h-5 w-5" />}
          title="No agent relationships recorded yet"
          description="Run sdk/examples/multi_agent_pipeline.py or send traces with agent/tool/model spans."
        />
      )}

      {!loading && nodes.length > 0 && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <GlassCard className="overflow-x-auto p-5 xl:col-span-8">
            <svg viewBox={`0 0 840 ${svgH}`} className="w-full min-w-[640px]" fill="none" role="img" aria-label="Cross-agent dependency graph">
              <defs>
                <filter id="map-glow-emerald" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="3.2" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="map-glow-rose" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* Column headers */}
              {[
                { x: 135, label: 'AGENTS' },
                { x: 420, label: 'MODELS' },
                { x: 705, label: 'TOOLS' },
              ].map((col) => (
                <text
                  key={col.label}
                  x={col.x}
                  y="28"
                  textAnchor="middle"
                  fill={isDark ? 'rgba(168,179,173,0.65)' : '#7a827d'}
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  letterSpacing="1.6"
                >
                  {col.label}
                </text>
              ))}

              {edges.map((e: any, i: number) => {
                const s = positions.get(e.source);
                const d = positions.get(e.target);
                if (!s || !d) return null;
                const isErr = e.errors > 0;
                const isHighlighted =
                  selectedNode && (selectedNode.id === e.source || selectedNode.id === e.target);
                const stroke = isErr ? '#fb7185' : '#34d399';
                return (
                  <path
                    key={i}
                    d={`M ${s.x + 76} ${s.y} C ${(s.x + d.x) / 2} ${s.y}, ${(s.x + d.x) / 2} ${d.y}, ${d.x - 76} ${d.y}`}
                    stroke={stroke}
                    strokeOpacity={isHighlighted ? 0.9 : isErr ? 0.72 : 0.36}
                    strokeWidth={Math.min(4, (isHighlighted ? 1.8 : 1.2) + e.calls * 0.35)}
                    filter={
                      isDark && (isHighlighted || isErr)
                        ? isErr
                          ? 'url(#map-glow-rose)'
                          : 'url(#map-glow-emerald)'
                        : undefined
                    }
                  />
                );
              })}

              {nodes.map((n: any) => {
                const p = positions.get(n.id)!;
                const isSel = selectedNode?.id === n.id;
                const isErr = n.errors > 0;

                const fill = isDark
                  ? n.type === 'agent'
                    ? 'rgba(16, 185, 129, 0.14)'
                    : n.type === 'llm'
                      ? 'rgba(20, 28, 24, 0.92)'
                      : 'rgba(16, 20, 18, 0.9)'
                  : n.type === 'agent'
                    ? '#111312'
                    : n.type === 'llm'
                      ? '#ecfdf5'
                      : '#f6f9f7';

                const textFill = isDark
                  ? '#f3f6f4'
                  : n.type === 'agent'
                    ? '#ffffff'
                    : '#111312';

                const subFill = isErr
                  ? isDark
                    ? '#fda4af'
                    : '#be123c'
                  : isDark
                    ? '#6ee7b7'
                    : n.type === 'agent'
                      ? '#a7f3d0'
                      : '#0f9d68';

                const stroke = isErr
                  ? '#fb7185'
                  : isSel
                    ? '#34d399'
                    : isDark
                      ? n.type === 'agent'
                        ? 'rgba(52,211,153,0.45)'
                        : 'rgba(255,255,255,0.14)'
                      : 'rgba(17,19,18,0.16)';

                return (
                  <g
                    key={n.id}
                    onClick={() => setSelectedNode(n)}
                    className="cursor-pointer transition-opacity hover:opacity-95"
                  >
                    <rect
                      x={p.x - 76}
                      y={p.y - 26}
                      width="152"
                      height="52"
                      rx="14"
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isSel ? 2.2 : 1.2}
                      filter={isDark && isSel ? (isErr ? 'url(#map-glow-rose)' : 'url(#map-glow-emerald)') : undefined}
                    />
                    <text x={p.x} y={p.y - 4} textAnchor="middle" fill={textFill} fontSize="11.5" fontWeight="600">
                      {n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label}
                    </text>
                    <text
                      x={p.x}
                      y={p.y + 14}
                      textAnchor="middle"
                      fill={subFill}
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {n.type.toUpperCase()} · {n.calls} calls
                    </text>
                  </g>
                );
              })}
            </svg>
          </GlassCard>

          <div className="space-y-4 xl:col-span-4">
            {selectedNode && (
              <GlassCard tilt maxTilt={2.5} className="space-y-3 p-5">
                <div className="font-mono-num text-[10px] uppercase tracking-[0.14em] text-accent">
                  Selected {selectedNode.type}
                </div>
                <h3 className="font-display text-3xl leading-tight text-ink">{selectedNode.label}</h3>
                <div className="grid grid-cols-2 gap-2.5 pt-2 font-mono-num text-xs">
                  <div className="rounded-xl border border-line bg-elevated p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    <div className="text-[10px] uppercase text-ink-muted">Calls</div>
                    <div className="mt-1 text-sm font-semibold text-ink">{selectedNode.calls}</div>
                  </div>
                  <div className="rounded-xl border border-line bg-elevated p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    <div className="text-[10px] uppercase text-ink-muted">Errors</div>
                    <div className={`mt-1 text-sm font-semibold ${selectedNode.errors > 0 ? 'text-rose-600 dark:text-rose-300' : 'text-accent'}`}>
                      {selectedNode.errors}
                    </div>
                  </div>
                  <div className="rounded-xl border border-line bg-elevated p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    <div className="text-[10px] uppercase text-ink-muted">Avg Latency</div>
                    <div className="mt-1 text-sm font-semibold text-ink">{formatDuration(selectedNode.avg_duration_ms)}</div>
                  </div>
                  <div className="rounded-xl border border-line bg-elevated p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    <div className="text-[10px] uppercase text-ink-muted">Error Rate</div>
                    <div className={`mt-1 text-sm font-semibold ${selectedNode.error_rate_pct > 0 ? 'text-rose-600 dark:text-rose-300' : 'text-accent'}`}>
                      {selectedNode.error_rate_pct}%
                    </div>
                  </div>
                </div>
              </GlassCard>
            )}

            <GlassCard className="space-y-3 p-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-300" />
                Detected Dependency Risks ({risks.length})
              </div>
              {risks.length === 0 ? (
                <p className="text-xs text-ink-muted">No failed handoffs, duplicate tool loops, or cycles detected.</p>
              ) : (
                risks.map((r: any, i: number) => (
                  <div
                    key={i}
                    className="rounded-xl border border-rose-500/25 bg-rose-500/[0.07] p-3 text-xs text-ink-secondary dark:text-rose-100/90"
                  >
                    <span className="font-mono-num text-[10px] font-semibold uppercase text-rose-700 dark:text-rose-300">
                      {r.type}
                    </span>
                    <div className="mt-1">{r.message}</div>
                  </div>
                ))
              )}
            </GlassCard>
          </div>
        </div>
      )}
    </div>
  );
};
