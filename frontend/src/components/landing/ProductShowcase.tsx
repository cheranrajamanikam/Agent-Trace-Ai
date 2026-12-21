import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';

const SAMPLE_SPANS = [
  { id: 's1', name: 'plan-research-queries', type: 'LLM', status: 'success', dur: '82 ms', left: 0, width: 10, detail: 'Model gemini-2.5-pro produced 2 targeted search queries (190 in / 42 out tokens).' },
  { id: 's2', name: 'gather-external-sources', type: 'AGENT', status: 'timeout', dur: '1.39 s', left: 6, width: 94, detail: 'Parent span aborted when child tool web-search-api exhausted its 150 ms deadline.' },
  { id: 's3', name: 'vector-kb-search', type: 'RETRIEVAL', status: 'success', dur: '1.15 s', left: 8, width: 78, detail: 'Slow operation outlier: 78% of total execution time spent scanning unindexed cache.' },
  { id: 's4', name: 'web-search-api (attempt 1)', type: 'TOOL', status: 'error', dur: '71 ms', left: 86, width: 4.5, detail: 'HTTP 503 Service Unavailable from upstream search API.' },
  { id: 's5', name: 'web-search-api (attempt 2)', type: 'TOOL', status: 'error', dur: '70 ms', left: 91, width: 4.5, detail: 'Repeated identical query without backoff (retry loop detected).' },
  { id: 's6', name: 'web-search-api (attempt 3)', type: 'TOOL', status: 'timeout', dur: '72 ms', left: 95.5, width: 4.5, detail: 'TimeoutError: external_web_search timed out after exceeding 150ms deadline.' },
];

const TABS = [
  { id: 'explorer', label: 'Trace Explorer' },
  { id: 'timeline', label: 'Execution Timeline' },
  { id: 'intel', label: 'Failure Intelligence' },
  { id: 'diff', label: 'Trace Diff' },
] as const;

export const ProductShowcase: React.FC = () => {
  const { user } = useApp();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('timeline');
  const [selectedSpan, setSelectedSpan] = useState(SAMPLE_SPANS[5]);

  return (
    <section className="mx-auto max-w-6xl px-5 py-20 lg:py-24">
      <div className="mb-10 flex flex-col items-center text-center">
        <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-600/20 bg-emerald-500/10 px-3.5 py-1 font-mono-num text-[11px] font-medium text-accent">
          Interactive Sample Trace Preview · Realistic SDK Data
        </span>
        <h2 className="font-display text-4xl leading-tight text-ink sm:text-5xl">
          Precision Inspection, Every Layer Down
        </h2>
        <p className="mt-3 max-w-2xl text-sm text-ink-secondary">
          Preview how AgentTrace AI renders real output from the bundled Python SDK example agents.
          The live dashboard never shows sample data unless you ingest it.
        </p>

        <div className="mt-6 inline-flex flex-wrap justify-center gap-1 rounded-full border border-line bg-surface p-1 shadow-soft">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                tab === t.id
                  ? 'bg-obsidian text-white'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-line bg-surface shadow-float">
        {/* Browser-style chrome */}
        <div className="flex items-center justify-between border-b border-line bg-elevated px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-stone-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-stone-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-stone-300" />
            <span className="ml-3 font-mono-num text-[11px] text-ink-muted">
              agenttrace / sample / {tab}
            </span>
          </div>
          <Link
            to={user ? '/app' : '/auth'}
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            Open Live App <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="p-5 sm:p-7">
          {tab === 'explorer' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Trace Name</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Model</th>
                    <th className="px-3 py-2.5 font-medium text-right">Spans</th>
                    <th className="pl-3 py-2.5 font-medium text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {[
                    { name: 'order-fulfillment-agent (v2)', status: 'success', model: 'gemini-2.5-flash', spans: 3, dur: '219 ms' },
                    { name: 'order-fulfillment-agent (v1)', status: 'error', model: 'gemini-2.0-flash', spans: 3, dur: '545 ms' },
                    { name: 'market-research-agent', status: 'timeout', model: 'gemini-2.5-pro', spans: 6, dur: '1.48 s' },
                    { name: 'customer-support-agent', status: 'success', model: 'gemini-2.5-flash', spans: 6, dur: '400 ms' },
                  ].map((r) => (
                    <tr key={r.name} className="hover:bg-elevated/70">
                      <td className="py-3 pr-4 font-medium text-ink">{r.name}</td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${
                            r.status === 'success'
                              ? 'border-emerald-600/20 bg-emerald-500/10 text-emerald-700'
                              : r.status === 'error'
                                ? 'border-rose-600/20 bg-rose-500/10 text-rose-700'
                                : 'border-amber-600/25 bg-amber-500/10 text-amber-800'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono-num text-ink-secondary">{r.model}</td>
                      <td className="px-3 py-3 text-right font-mono-num text-ink-secondary">{r.spans}</td>
                      <td className="pl-3 py-3 text-right font-mono-num font-medium text-ink">{r.dur}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'timeline' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line lg:col-span-8">
                {SAMPLE_SPANS.map((sp) => {
                  const isSel = selectedSpan.id === sp.id;
                  const barCls =
                    sp.status === 'error'
                      ? 'bg-rose-500'
                      : sp.status === 'timeout'
                        ? 'bg-amber-500'
                        : sp.type === 'LLM'
                          ? 'bg-indigo-500'
                          : 'bg-emerald-500';
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => setSelectedSpan(sp)}
                      className={`grid w-full grid-cols-12 items-center px-3.5 py-3 text-left transition-colors ${
                        isSel ? 'bg-emerald-500/[0.08]' : 'hover:bg-elevated'
                      }`}
                    >
                      <div className="col-span-5 flex items-center gap-2 truncate pr-2">
                        <span className="rounded bg-elevated px-1.5 py-0.5 font-mono-num text-[9px] font-semibold text-ink-secondary border border-line">
                          {sp.type}
                        </span>
                        <span className="truncate text-xs font-medium text-ink">{sp.name}</span>
                      </div>
                      <div className="col-span-2 pr-3 text-right font-mono-num text-[11px] text-ink-secondary">
                        {sp.dur}
                      </div>
                      <div className="col-span-5">
                        <div className="relative h-4 w-full rounded-full bg-canvas">
                          <div
                            className={`absolute top-1/2 h-2 -translate-y-1/2 rounded-full ${barCls}`}
                            style={{ left: `${sp.left}%`, width: `${Math.max(sp.width, 4)}%` }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-line bg-elevated p-5 lg:col-span-4">
                <div>
                  <div className="font-mono-num text-[10px] uppercase tracking-wider text-ink-muted">
                    Selected Span
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-ink">{selectedSpan.name}</div>
                  <div className="mt-1 flex items-center gap-2 font-mono-num text-[11px] text-ink-secondary">
                    <span>{selectedSpan.type}</span>
                    <span>·</span>
                    <span>{selectedSpan.dur}</span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-ink-secondary">
                    {selectedSpan.detail}
                  </p>
                </div>
                <div className="mt-4 rounded-xl border border-line bg-surface p-3 font-mono-num text-[10px] text-ink-muted">
                  Sample trace from <code>sdk/examples/failing_research_agent.py</code>
                </div>
              </div>
            </div>
          )}

          {tab === 'intel' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {[
                { sev: 'CRITICAL', title: 'Timeout in web-search-api', ev: 'deadline 150ms exceeded', note: 'Hypothesis: downstream search API stalled or timed out under load.', cls: 'border-rose-500/25 bg-rose-500/[0.04]', icon: AlertTriangle, iconCls: 'text-rose-600' },
                { sev: 'HIGH', title: 'Repeated 3× retry loop', ev: 'web-search-api ran 3 times', note: 'Hypothesis: agent retried identical input without backoff or fallback.', cls: 'border-amber-500/25 bg-amber-500/[0.04]', icon: AlertTriangle, iconCls: 'text-amber-700' },
                { sev: 'MEDIUM', title: 'Slow retrieval outlier', ev: 'vector-kb-search: 1,150 ms', note: 'Hypothesis: unindexed cache scan contributed 78% of trace duration.', cls: 'border-emerald-500/25 bg-emerald-500/[0.04]', icon: Clock, iconCls: 'text-emerald-700' },
              ].map((f) => (
                <div key={f.title} className={`rounded-2xl border p-4 ${f.cls}`}>
                  <div className="flex items-center gap-2">
                    <f.icon className={`h-4 w-4 ${f.iconCls}`} />
                    <span className="font-mono-num text-[10px] font-semibold uppercase tracking-wider text-ink-secondary">
                      {f.sev}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-ink">{f.title}</h3>
                  <div className="mt-2 rounded-lg bg-surface/90 px-2.5 py-1.5 font-mono-num text-[11px] text-ink-secondary border border-line">
                    {f.ev}
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">{f.note}</p>
                </div>
              ))}
            </div>
          )}

          {tab === 'diff' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.03] p-5">
                <div className="font-mono-num text-[10px] font-semibold uppercase tracking-wider text-rose-700">
                  Baseline (v1)
                </div>
                <div className="mt-1 font-display text-2xl text-ink">order-fulfillment-agent</div>
                <div className="mt-3 space-y-1.5 font-mono-num text-xs text-ink-secondary">
                  <div>Status: <span className="text-rose-700 font-semibold">error</span></div>
                  <div>Duration: 545 ms</div>
                  <div>Tool: shipping_v1_api (KeyError: postal_code)</div>
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.05] p-5">
                <div className="flex items-center gap-1.5 font-mono-num text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Candidate (v2)
                </div>
                <div className="mt-1 font-display text-2xl text-ink">order-fulfillment-agent</div>
                <div className="mt-3 space-y-1.5 font-mono-num text-xs text-ink-secondary">
                  <div>Status: <span className="text-emerald-700 font-semibold">success</span></div>
                  <div>Duration: 219 ms <span className="text-emerald-700">(−326 ms faster)</span></div>
                  <div>Tool: shipping_v2_api (UPS · ETA 2 days)</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
