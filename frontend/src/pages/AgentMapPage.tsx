import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Network, RefreshCw } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import { formatDuration } from '../utils/format';
import { EmptyState, LoadingState, PageHeader } from '../components/ui/States';

export const AgentMapPage: React.FC = () => {
  const { selectedProjectId } = useApp();
  const [data, setData] = useState<any>(null);
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [loading, setLoading] = useState(true);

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
  const cols = { agent: 130, llm: 420, tool: 700 } as Record<string, number>;
  const colCounts = { agent: 0, llm: 0, tool: 0 } as Record<string, number>;
  for (const n of nodes) {
    const t = n.type in cols ? n.type : 'tool';
    const idx = colCounts[t]++;
    positions.set(n.id, { x: cols[t], y: 70 + idx * 88 });
  }
  const svgH = Math.max(300, ...Array.from(positions.values()).map((p) => p.y + 70));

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
          <div className="panel overflow-x-auto p-5 xl:col-span-8">
            <svg viewBox={`0 0 840 ${svgH}`} className="w-full min-w-[640px]" fill="none">
              {edges.map((e: any, i: number) => {
                const s = positions.get(e.source);
                const d = positions.get(e.target);
                if (!s || !d) return null;
                const stroke = e.errors > 0 ? '#e11d48' : '#10b981';
                return (
                  <g key={i}>
                    <path
                      d={`M ${s.x + 68} ${s.y} C ${(s.x + d.x) / 2} ${s.y}, ${(s.x + d.x) / 2} ${d.y}, ${d.x - 68} ${d.y}`}
                      stroke={stroke}
                      strokeOpacity={e.errors > 0 ? 0.75 : 0.45}
                      strokeWidth={Math.min(4, 1.4 + e.calls * 0.4)}
                    />
                  </g>
                );
              })}

              {nodes.map((n: any) => {
                const p = positions.get(n.id)!;
                const isSel = selectedNode?.id === n.id;
                const fill =
                  n.type === 'agent' ? '#111312' : n.type === 'llm' ? '#eef2ff' : '#ecfdf5';
                const textFill = n.type === 'agent' ? '#ffffff' : '#111312';
                const stroke =
                  n.errors > 0 ? '#e11d48' : isSel ? '#10b981' : 'rgba(17,19,18,0.16)';
                return (
                  <g
                    key={n.id}
                    onClick={() => setSelectedNode(n)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={p.x - 72}
                      y={p.y - 24}
                      width="144"
                      height="48"
                      rx="14"
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isSel ? 2.2 : 1.2}
                    />
                    <text x={p.x} y={p.y - 4} textAnchor="middle" fill={textFill} fontSize="11" fontWeight="600">
                      {n.label.slice(0, 18)}
                    </text>
                    <text x={p.x} y={p.y + 13} textAnchor="middle" fill={n.type === 'agent' ? '#a7f3d0' : '#4e5551'} fontSize="9.5">
                      {n.type.toUpperCase()} · {n.calls} calls
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="space-y-4 xl:col-span-4">
            {selectedNode && (
              <div className="panel p-5 space-y-2">
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-accent">
                  Selected {selectedNode.type}
                </div>
                <h3 className="font-display text-2xl text-ink">{selectedNode.label}</h3>
                <div className="grid grid-cols-2 gap-2 pt-2 font-mono-num text-xs">
                  <div className="rounded-xl bg-elevated p-2.5 border border-line">Calls: {selectedNode.calls}</div>
                  <div className="rounded-xl bg-elevated p-2.5 border border-line">Errors: {selectedNode.errors}</div>
                  <div className="rounded-xl bg-elevated p-2.5 border border-line">Avg: {formatDuration(selectedNode.avg_duration_ms)}</div>
                  <div className="rounded-xl bg-elevated p-2.5 border border-line">Err%: {selectedNode.error_rate_pct}%</div>
                </div>
              </div>
            )}

            <div className="panel p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Detected Dependency Risks ({risks.length})
              </div>
              {risks.length === 0 ? (
                <p className="text-xs text-ink-muted">No failed handoffs, duplicate tool loops, or cycles detected.</p>
              ) : (
                risks.map((r: any, i: number) => (
                  <div key={i} className="rounded-xl border border-rose-500/20 bg-rose-500/[0.04] p-3 text-xs text-ink-secondary">
                    <span className="font-mono-num text-[10px] font-semibold uppercase text-rose-700">{r.type}</span>
                    <div className="mt-1">{r.message}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
