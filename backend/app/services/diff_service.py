from __future__ import annotations

from typing import Any

from app.models.entities import Span, Trace
from app.schemas.schemas import FieldChange, SpanDiffItem, TraceDiffResponse
from app.services.trace_service import serialize_trace_summary


def diff_json(before: Any, after: Any, prefix: str = "$") -> list[FieldChange]:
    """Compute a bounded structural diff between two JSON-compatible payloads."""
    changes: list[FieldChange] = []

    def _walk(a: Any, b: Any, path: str) -> None:
        if len(changes) >= 60:
            return
        if a == b:
            return
        if isinstance(a, dict) and isinstance(b, dict):
            keys = sorted(set(a.keys()) | set(b.keys()))
            for k in keys:
                child_path = f"{path}.{k}"
                if k not in a:
                    changes.append(FieldChange(path=child_path, change_type="added", after=b[k]))
                elif k not in b:
                    changes.append(FieldChange(path=child_path, change_type="removed", before=a[k]))
                else:
                    _walk(a[k], b[k], child_path)
            return
        if isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
            for idx, (item_a, item_b) in enumerate(zip(a, b, strict=True)):
                _walk(item_a, item_b, f"{path}[{idx}]")
            return
        changes.append(FieldChange(path=path, change_type="changed", before=a, after=b))

    _walk(before, after, prefix)
    return changes


def _keyed_spans(spans: list[Span]) -> dict[str, Span]:
    counts: dict[str, int] = {}
    result: dict[str, Span] = {}
    for span in sorted(spans, key=lambda s: s.start_time):
        idx = counts.get(span.name, 0)
        counts[span.name] = idx + 1
        key = span.name if idx == 0 else f"{span.name}#{idx + 1}"
        result[key] = span
    return result


def compare_traces(trace_a: Trace, trace_b: Trace) -> TraceDiffResponse:
    summary_a = serialize_trace_summary(trace_a)
    summary_b = serialize_trace_summary(trace_b)

    dur_delta = None
    if trace_a.duration_ms is not None and trace_b.duration_ms is not None:
        dur_delta = round(trace_b.duration_ms - trace_a.duration_ms, 2)

    tools_a = set(summary_a.tools_used)
    tools_b = set(summary_b.tools_used)

    map_a = _keyed_spans(trace_a.spans or [])
    map_b = _keyed_spans(trace_b.spans or [])

    ordered_keys: list[str] = list(map_a.keys())
    for k in map_b:
        if k not in ordered_keys:
            ordered_keys.append(k)

    span_diffs: list[SpanDiffItem] = []
    path_summary: list[str] = []

    for key in ordered_keys:
        sa = map_a.get(key)
        sb = map_b.get(key)
        if sa and not sb:
            path_summary.append(f"Removed span '{key}'")
            span_diffs.append(
                SpanDiffItem(
                    key=key,
                    span_name=sa.name,
                    span_type=sa.span_type,
                    change_status="removed",
                    status_a=sa.status,
                    duration_a_ms=sa.duration_ms,
                    tool_a=sa.tool_name,
                    model_a=sa.model_name,
                    error_a=sa.error_message,
                )
            )
        elif sb and not sa:
            path_summary.append(f"Added span '{key}'")
            span_diffs.append(
                SpanDiffItem(
                    key=key,
                    span_name=sb.name,
                    span_type=sb.span_type,
                    change_status="added",
                    status_b=sb.status,
                    duration_b_ms=sb.duration_ms,
                    tool_b=sb.tool_name,
                    model_b=sb.model_name,
                    error_b=sb.error_message,
                )
            )
        elif sa and sb:
            in_changes = diff_json(sa.input_data, sb.input_data)
            out_changes = diff_json(sa.output_data, sb.output_data)
            d_delta = (
                round(sb.duration_ms - sa.duration_ms, 2)
                if sa.duration_ms is not None and sb.duration_ms is not None
                else None
            )
            modified = any(
                [
                    sa.status != sb.status,
                    sa.tool_name != sb.tool_name,
                    sa.model_name != sb.model_name,
                    sa.error_message != sb.error_message,
                    bool(in_changes),
                    bool(out_changes),
                    d_delta is not None and abs(d_delta) >= 50.0,
                ]
            )
            if sa.status != sb.status:
                path_summary.append(f"Status changed on '{key}': {sa.status} -> {sb.status}")
            span_diffs.append(
                SpanDiffItem(
                    key=key,
                    span_name=sa.name,
                    span_type=sa.span_type,
                    change_status="modified" if modified else "unchanged",
                    status_a=sa.status,
                    status_b=sb.status,
                    duration_a_ms=sa.duration_ms,
                    duration_b_ms=sb.duration_ms,
                    duration_delta_ms=d_delta,
                    tool_a=sa.tool_name,
                    tool_b=sb.tool_name,
                    model_a=sa.model_name,
                    model_b=sb.model_name,
                    error_a=sa.error_message,
                    error_b=sb.error_message,
                    input_changes=in_changes,
                    output_changes=out_changes,
                )
            )

    if not path_summary:
        path_summary.append("Execution paths contain the same span sequence and statuses.")

    return TraceDiffResponse(
        trace_a=summary_a,
        trace_b=summary_b,
        duration_delta_ms=dur_delta,
        status_changed=trace_a.status != trace_b.status,
        span_count_delta=summary_b.span_count - summary_a.span_count,
        error_count_delta=summary_b.error_span_count - summary_a.error_span_count,
        tools_added=sorted(tools_b - tools_a),
        tools_removed=sorted(tools_a - tools_b),
        path_summary=path_summary,
        input_changes=diff_json(trace_a.input_data, trace_b.input_data),
        output_changes=diff_json(trace_a.output_data, trace_b.output_data),
        span_diffs=span_diffs,
    )
