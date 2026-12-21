from __future__ import annotations

import math
import statistics
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.events import emit_domain_event
from app.models.entities import Prediction, Trace

MIN_SAMPLES = 5


def _holt_forecast(values: list[float], alpha: float = 0.45, beta: float = 0.25) -> tuple[float, float]:
    """Simple Holt linear trend exponential smoothing + one-step backtest MAE."""
    if len(values) < 2:
        return values[-1], 0.0
    level = values[0]
    trend = values[1] - values[0]
    abs_errors: list[float] = []
    for i in range(1, len(values)):
        pred = level + trend
        abs_errors.append(abs(values[i] - pred))
        prev_level = level
        level = alpha * values[i] + (1 - alpha) * (level + trend)
        trend = beta * (level - prev_level) + (1 - beta) * trend
    forecast = level + trend
    mae = statistics.mean(abs_errors) if abs_errors else 0.0
    return forecast, mae


def _analyze_series(
    metric: str,
    values: list[float],
    *,
    unit: str,
    min_val: float = 0.0,
    max_val: float | None = None,
    horizon_hours: int = 24,
) -> dict[str, Any]:
    n = len(values)
    if n < MIN_SAMPLES:
        return {
            "metric": metric,
            "horizon_hours": horizon_hours,
            "method": "holt_linear_smoothing",
            "status": "insufficient_data",
            "baseline_value": round(statistics.mean(values), 3) if values else None,
            "forecast_value": None,
            "lower_bound": None,
            "upper_bound": None,
            "backtest_mae": None,
            "sample_count": n,
            "anomaly_detected": False,
            "risk_level": "unknown",
            "details_json": {
                "message": f"Not enough data yet ({n}/{MIN_SAMPLES} traces required).",
                "unit": unit,
            },
            "recommended_action": f"Record at least {MIN_SAMPLES - n} more trace(s) to unlock statistical forecasting.",
        }

    baseline = statistics.mean(values)
    stdev = statistics.pstdev(values) if n >= 2 else 0.0
    forecast_raw, mae = _holt_forecast(values)
    margin = max(mae * 1.96, stdev * 1.28)
    forecast = max(min_val, forecast_raw)
    lower = max(min_val, forecast - margin)
    upper = forecast + margin
    if max_val is not None:
        forecast = min(max_val, forecast)
        upper = min(max_val, upper)

    z_score = ((values[-1] - baseline) / stdev) if stdev > 1e-6 else 0.0
    anomaly = abs(z_score) >= 2.0
    slope_up = forecast > baseline * 1.15 and forecast - baseline > 0

    if anomaly and z_score > 0:
        risk = "high"
    elif slope_up:
        risk = "medium"
    else:
        risk = "low"

    return {
        "metric": metric,
        "horizon_hours": horizon_hours,
        "method": "holt_linear_smoothing",
        "status": "ok",
        "baseline_value": round(baseline, 3),
        "forecast_value": round(forecast, 3),
        "lower_bound": round(lower, 3),
        "upper_bound": round(upper, 3),
        "backtest_mae": round(mae, 3),
        "sample_count": n,
        "anomaly_detected": anomaly,
        "risk_level": risk,
        "details_json": {
            "unit": unit,
            "latest_value": round(values[-1], 3),
            "stdev": round(stdev, 3),
            "z_score": round(z_score, 3),
            "confidence_level": "95% (backtest MAE heuristic)",
            "series": [round(v, 3) for v in values[-24:]],
        },
        "recommended_action": (
            f"Investigate upward drift in {metric} (latest z-score {round(z_score, 2)})."
            if risk in {"high", "medium"}
            else f"{metric} is tracking within historical rolling baseline."
        ),
    }


def generate_predictions(
    db: Session,
    workspace_id: str,
    project_id: str | None = None,
    horizon_hours: int = 24,
) -> list[Prediction]:
    stmt = select(Trace).where(Trace.workspace_id == workspace_id)
    if project_id:
        stmt = stmt.where(Trace.project_id == project_id)
    traces = db.execute(stmt.order_by(Trace.start_time.asc())).scalars().all()

    durations = [float(t.duration_ms) for t in traces if t.duration_ms is not None]
    failures = [100.0 if t.status in {"error", "timeout"} else 0.0 for t in traces]
    tokens = [float(t.total_tokens) for t in traces if t.total_tokens is not None]
    costs = [float(t.estimated_cost_usd) for t in traces if t.estimated_cost_usd is not None]

    specs = [
        _analyze_series("failure_rate_pct", failures, unit="%", min_val=0.0, max_val=100.0, horizon_hours=horizon_hours),
        _analyze_series("latency_ms", durations, unit="ms", min_val=0.0, horizon_hours=horizon_hours),
        _analyze_series("tokens_per_trace", tokens, unit="tokens", min_val=0.0, horizon_hours=horizon_hours),
        _analyze_series("cost_per_trace_usd", costs, unit="USD", min_val=0.0, horizon_hours=horizon_hours),
    ]

    created: list[Prediction] = []
    for item in specs:
        pred = Prediction(
            workspace_id=workspace_id,
            project_id=project_id,
            **item,
        )
        db.add(pred)
        created.append(pred)

    db.commit()
    for p in created:
        db.refresh(p)

    emit_domain_event(
        db,
        workspace_id,
        "prediction.generated",
        {
            "project_id": project_id,
            "count": len(created),
            "high_risk_metrics": [p.metric for p in created if p.risk_level == "high"],
        },
        project_id=project_id,
    )
    return created


MODEL_COST_PER_1K_TOKENS: dict[str, float] = {
    "gemini-3.1-flash-lite": 0.00015,
    "gemini-2.5-flash": 0.00030,
    "gemini-2.5-pro": 0.00250,
    "gemini-2.0-flash": 0.00020,
    "gpt-4o-mini": 0.00040,
    "gpt-4o": 0.00500,
    "claude-3-5-sonnet": 0.00600,
}


def run_what_if_simulation(
    db: Session,
    workspace_id: str,
    *,
    project_id: str | None = None,
    traffic_multiplier: float = 1.0,
    target_model: str | None = None,
    tool_calls_delta: int = 0,
    max_retries: int = 3,
) -> dict[str, Any]:
    stmt = select(Trace).where(Trace.workspace_id == workspace_id)
    if project_id:
        stmt = stmt.where(Trace.project_id == project_id)
    traces = db.execute(stmt).scalars().all()

    count = len(traces)
    if count == 0:
        return {
            "simulated": True,
            "status": "insufficient_data",
            "message": "Not enough historical trace data yet to run a grounded What-If simulation.",
        }

    avg_dur = statistics.mean([float(t.duration_ms or 0.0) for t in traces])
    avg_tok = statistics.mean([float(t.total_tokens or 250.0) for t in traces])
    base_cost = statistics.mean([float(t.estimated_cost_usd or 0.0) for t in traces])
    if base_cost <= 0:
        base_cost = (avg_tok / 1000.0) * 0.00025

    model_rate = MODEL_COST_PER_1K_TOKENS.get(target_model or "")
    projected_cost_per_trace = (
        (avg_tok / 1000.0) * model_rate if model_rate is not None else base_cost
    )
    projected_monthly_volume = int(math.ceil(count * traffic_multiplier * 30))
    projected_latency_ms = max(
        10.0,
        avg_dur * (1 + max(0.0, traffic_multiplier - 1.0) * 0.18)
        + tool_calls_delta * 85.0
        - max(0, 3 - max_retries) * 65.0,
    )
    base_fail_rate = (
        sum(1 for t in traces if t.status in {"error", "timeout"}) / count
    ) * 100.0
    projected_fail_rate = min(
        100.0,
        max(0.0, base_fail_rate + (traffic_multiplier - 1.0) * 2.5 + max(0, 3 - max_retries) * 1.2),
    )

    return {
        "simulated": True,
        "disclaimer": (
            "SIMULATED ESTIMATE — Computed from historical trace averages and explicit "
            "assumptions. Not actual measured production behavior."
        ),
        "baseline": {
            "sample_traces": count,
            "avg_latency_ms": round(avg_dur, 2),
            "avg_tokens": round(avg_tok, 1),
            "avg_cost_per_trace_usd": round(base_cost, 6),
            "failure_rate_pct": round(base_fail_rate, 1),
        },
        "projected": {
            "projected_monthly_traces": projected_monthly_volume,
            "avg_latency_ms": round(projected_latency_ms, 2),
            "latency_delta_ms": round(projected_latency_ms - avg_dur, 2),
            "avg_cost_per_trace_usd": round(projected_cost_per_trace, 6),
            "projected_monthly_cost_usd": round(projected_cost_per_trace * projected_monthly_volume, 4),
            "failure_rate_pct": round(projected_fail_rate, 1),
        },
        "assumptions": [
            f"Traffic multiplier: {traffic_multiplier}x (30-day extrapolation from {count} stored traces)",
            f"Target model pricing: {target_model or 'current average'} ({model_rate if model_rate else 'historical avg'} USD / 1k tokens)",
            f"Additional latency per added tool call: +85 ms (delta={tool_calls_delta})",
            f"Retry ceiling adjustment: max_retries={max_retries}",
        ],
    }
