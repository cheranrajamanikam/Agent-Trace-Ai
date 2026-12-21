import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, Sliders } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import { LoadingState, PageHeader } from '../components/ui/States';

export const ReliabilityPage: React.FC = () => {
  const { selectedProjectId } = useApp();
  const [tab, setTab] = useState<'index' | 'forecast' | 'whatif'>('index');
  const [indexData, setIndexData] = useState<any>(null);
  const [predictions, setPredictions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  // What-If state
  const [trafficMult, setTrafficMult] = useState(1.4);
  const [targetModel, setTargetModel] = useState('gemini-3.1-flash-lite');
  const [toolDelta, setToolDelta] = useState(0);
  const [maxRetries, setMaxRetries] = useState(3);
  const [whatIfResult, setWhatIfResult] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [idx, preds] = await Promise.all([
        api.getReliabilityIndex(selectedProjectId || undefined),
        api.listPredictions(selectedProjectId || undefined),
      ]);
      setIndexData(idx);
      setPredictions(preds);
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleGeneratePredictions = async () => {
    setGenerating(true);
    try {
      const res = await api.generatePredictions({ project_id: selectedProjectId || undefined });
      setPredictions(res);
    } finally {
      setGenerating(false);
    }
  };

  const handleWhatIf = async () => {
    const res = await api.runWhatIf({
      project_id: selectedProjectId || undefined,
      traffic_multiplier: trafficMult,
      target_model: targetModel,
      tool_calls_delta: toolDelta,
      max_retries: maxRetries,
    });
    setWhatIfResult(res);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence"
        title="Reliability Index & Forecast"
        subtitle="Transparent agent health scoring, statistical time-series forecasts, and grounded What-If simulations."
        actions={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleGeneratePredictions()}
              disabled={generating}
              className="btn-primary text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${generating ? 'animate-spin' : ''}`} />
              {generating ? 'Forecasting…' : 'Generate Forecast'}
            </button>
          </div>
        }
      />

      <div className="inline-flex gap-1 rounded-full border border-line bg-surface p-1 shadow-soft">
        {[
          { id: 'index', label: 'Reliability Index' },
          { id: 'forecast', label: 'Predictive Forecast' },
          { id: 'whatif', label: 'What-If Studio' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
              tab === t.id ? 'bg-obsidian text-white' : 'text-ink-secondary hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading && <LoadingState label="Computing reliability metrics…" />}

      {!loading && tab === 'index' && indexData && (
        <div className="space-y-4">
          <div className="panel p-4 text-xs text-ink-secondary">
            <strong>Scoring {indexData.scoring_version}:</strong> {indexData.formula_note}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {(indexData.agents || []).map((a: any) => (
              <div key={a.agent_name} className="panel space-y-4 p-6">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-mono-num text-[10px] uppercase tracking-wider text-ink-muted">
                      {a.trace_count} traces · {a.failure_count} failed
                    </div>
                    <h3 className="mt-1 font-display text-2xl text-ink">{a.agent_name}</h3>
                  </div>
                  <div className="text-right">
                    <div className="font-display text-4xl leading-none text-accent">{a.score}</div>
                    <div className="font-mono-num text-[10px] text-ink-muted">Grade {a.grade}</div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-num">
                  {Object.entries(a.components || {}).map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-line bg-elevated px-3 py-2 flex justify-between">
                      <span className="text-ink-muted">{k.replace('_', ' ')}</span>
                      <span className="font-semibold text-ink">{String(v)}</span>
                    </div>
                  ))}
                </div>
                {(a.recommendations || []).length > 0 && (
                  <ul className="space-y-1 text-xs text-ink-secondary">
                    {a.recommendations.map((r: string, i: number) => (
                      <li key={i}>• {r}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && tab === 'forecast' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {predictions.length === 0 ? (
            <div className="panel col-span-2 p-10 text-center text-sm text-ink-secondary">
              Click &ldquo;Generate Forecast&rdquo; to compute rolling baselines, z-score anomalies,
              and Holt linear forecasts from your recorded trace history.
            </div>
          ) : (
            predictions.slice(0, 4).map((p) => (
              <div key={p.id} className="panel space-y-3 p-6">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-mono-num text-xs font-semibold text-ink">
                    <Activity className="h-4 w-4 text-accent" /> {p.metric}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 font-mono-num text-[10px] uppercase ${
                      p.risk_level === 'high'
                        ? 'border-rose-600/25 bg-rose-500/10 text-rose-700'
                        : p.risk_level === 'medium'
                          ? 'border-amber-600/25 bg-amber-500/10 text-amber-800'
                          : 'border-emerald-600/20 bg-emerald-500/10 text-accent'
                    }`}
                  >
                    {p.status === 'insufficient_data' ? 'Not enough data yet' : `${p.risk_level} risk`}
                  </span>
                </div>
                {p.status === 'insufficient_data' ? (
                  <p className="text-xs text-ink-secondary">{p.details_json?.message}</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2 font-mono-num text-xs">
                    <div className="rounded-xl bg-elevated p-3 border border-line">
                      <div className="text-[10px] text-ink-muted">Baseline</div>
                      <div className="mt-1 font-semibold text-ink">{p.baseline_value}</div>
                    </div>
                    <div className="rounded-xl bg-elevated p-3 border border-line">
                      <div className="text-[10px] text-ink-muted">Forecast</div>
                      <div className="mt-1 font-semibold text-accent">{p.forecast_value}</div>
                    </div>
                    <div className="rounded-xl bg-elevated p-3 border border-line">
                      <div className="text-[10px] text-ink-muted">MAE</div>
                      <div className="mt-1 font-semibold text-ink">{p.backtest_mae}</div>
                    </div>
                  </div>
                )}
                <p className="text-xs text-ink-secondary">{p.recommended_action}</p>
              </div>
            ))
          )}
        </div>
      )}

      {!loading && tab === 'whatif' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="panel space-y-4 p-6 lg:col-span-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Sliders className="h-4 w-4 text-accent" /> Scenario Assumptions
            </div>
            <div>
              <label className="label-text">Traffic Multiplier ({trafficMult}x)</label>
              <input
                type="range"
                min="0.5"
                max="5"
                step="0.1"
                value={trafficMult}
                onChange={(e) => setTrafficMult(Number(e.target.value))}
                className="w-full accent-emerald-600"
              />
            </div>
            <div>
              <label className="label-text">Target Model</label>
              <select
                value={targetModel}
                onChange={(e) => setTargetModel(e.target.value)}
                className="input-field"
              >
                <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite</option>
                <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                <option value="gemini-2.5-pro">gemini-2.5-pro</option>
                <option value="gpt-4o-mini">gpt-4o-mini</option>
                <option value="gpt-4o">gpt-4o</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label-text">Tool Calls Delta</label>
                <input
                  type="number"
                  value={toolDelta}
                  onChange={(e) => setToolDelta(Number(e.target.value))}
                  className="input-field font-mono-num"
                />
              </div>
              <div>
                <label className="label-text">Max Retries</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={maxRetries}
                  onChange={(e) => setMaxRetries(Number(e.target.value))}
                  className="input-field font-mono-num"
                />
              </div>
            </div>
            <button type="button" onClick={() => void handleWhatIf()} className="btn-primary w-full">
              Run Simulation
            </button>
          </div>

          <div className="panel p-6 lg:col-span-7">
            {!whatIfResult ? (
              <div className="flex h-full items-center justify-center text-sm text-ink-muted">
                Adjust parameters and click &ldquo;Run Simulation&rdquo;.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="inline-flex rounded-full border border-amber-600/25 bg-amber-500/12 px-3 py-1 font-mono-num text-[10px] font-semibold uppercase text-amber-800">
                  Simulated Estimate — Not Measured Behavior
                </div>
                {whatIfResult.status === 'insufficient_data' ? (
                  <p className="text-sm text-ink-secondary">{whatIfResult.message}</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3 font-mono-num text-xs sm:grid-cols-3">
                      <div className="rounded-xl bg-elevated p-3.5 border border-line">
                        <div className="text-[10px] text-ink-muted">Projected Latency</div>
                        <div className="mt-1 text-base font-semibold text-ink">{whatIfResult.projected.avg_latency_ms} ms</div>
                      </div>
                      <div className="rounded-xl bg-elevated p-3.5 border border-line">
                        <div className="text-[10px] text-ink-muted">Projected Failure %</div>
                        <div className="mt-1 text-base font-semibold text-rose-600">{whatIfResult.projected.failure_rate_pct}%</div>
                      </div>
                      <div className="rounded-xl bg-elevated p-3.5 border border-line">
                        <div className="text-[10px] text-ink-muted">Est. 30d Cost</div>
                        <div className="mt-1 text-base font-semibold text-accent">${whatIfResult.projected.projected_monthly_cost_usd}</div>
                      </div>
                    </div>
                    <ul className="space-y-1 text-xs text-ink-secondary">
                      {whatIfResult.assumptions.map((as: string, i: number) => (
                        <li key={i}>• {as}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
