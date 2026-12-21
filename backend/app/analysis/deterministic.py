from __future__ import annotations

import statistics
from collections import Counter
from typing import Any

from app.models.entities import Span, Trace
from app.schemas.schemas import AnalysisFinding, FindingEvidence

TIMEOUT_KEYWORDS = ("timeout", "timed out", "deadline exceeded", "readtimeout", "connecttimeout")


def _is_empty_output(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return value.strip() == ""
    if isinstance(value, (list, dict)):
        return len(value) == 0
    return False


def _matches_timeout(text: str | None) -> bool:
    if not text:
        return False
    lowered = text.lower()
    return any(keyword in lowered for keyword in TIMEOUT_KEYWORDS)


def analyze_trace_deterministically(trace: Trace, spans: list[Span]) -> list[AnalysisFinding]:
    """Run deterministic rule-based failure and anomaly analysis on a recorded trace.

    Every finding pairs concrete recorded evidence with a clearly hedged
    `possible_explanation` and actionable debugging guidance.
    """
    findings: list[AnalysisFinding] = []
    span_by_id: dict[str, Span] = {s.id: s for s in spans}
    children_by_parent: dict[str | None, list[Span]] = {}
    for s in spans:
        children_by_parent.setdefault(s.parent_span_id, []).append(s)

    def add_finding(
        rule_id: str,
        title: str,
        severity: str,
        category: str,
        evidence: list[tuple[str, Any]],
        possible_explanation: str,
        suggested_action: str,
        span: Span | None = None,
    ) -> None:
        idx = len(findings) + 1
        findings.append(
            AnalysisFinding(
                id=f"finding-{idx}",
                rule_id=rule_id,
                title=title,
                severity=severity,  # type: ignore[arg-type]
                category=category,
                affected_span_id=span.id if span else None,
                affected_span_name=span.name if span else None,
                evidence=[FindingEvidence(field=k, value=v) for k, v in evidence],
                possible_explanation=possible_explanation,
                suggested_action=suggested_action,
            )
        )

    # 1. Trace-level exception / error
    if trace.status in {"error", "timeout"} or trace.error_message or trace.error_type:
        is_timeout = trace.status == "timeout" or _matches_timeout(
            f"{trace.error_type or ''} {trace.error_message or ''}"
        )
        if not is_timeout:
            evidence: list[tuple[str, Any]] = [
                ("trace.status", trace.status),
            ]
            if trace.error_type:
                evidence.append(("trace.error_type", trace.error_type))
            if trace.error_message:
                evidence.append(("trace.error_message", trace.error_message[:400]))
            add_finding(
                rule_id="trace_exception",
                title=f"Execution ended with {trace.error_type or trace.status}",
                severity="critical",
                category="exception",
                evidence=evidence,
                possible_explanation=(
                    "The top-level agent execution exited with an error status or unhandled "
                    "exception. Inspect the deepest failing child span first to see whether "
                    "this originated inside a tool/model call or orchestration logic."
                ),
                suggested_action=(
                    "Review the error traceback in the trace detail panel, check child span "
                    "inputs, and add a regression test from this trace after fixing the issue."
                ),
            )

    # 2. Per-span checks: timeouts, tool failures, exceptions, missing outputs
    for span in spans:
        error_blob = f"{span.error_type or ''} {span.error_message or ''}"
        is_timeout_span = span.status == "timeout" or _matches_timeout(error_blob)
        meta_timeout = span.metadata_json.get("timeout_ms") if isinstance(span.metadata_json, dict) else None
        exceeded_meta_timeout = (
            isinstance(meta_timeout, (int, float))
            and span.duration_ms is not None
            and span.duration_ms > float(meta_timeout)
        )

        if is_timeout_span or exceeded_meta_timeout:
            ev: list[tuple[str, Any]] = [
                ("span.name", span.name),
                ("span.status", span.status),
            ]
            if span.duration_ms is not None:
                ev.append(("span.duration_ms", round(span.duration_ms, 2)))
            if meta_timeout is not None:
                ev.append(("metadata.timeout_ms", meta_timeout))
            if span.error_message:
                ev.append(("span.error_message", span.error_message[:300]))
            add_finding(
                rule_id="span_timeout",
                title=f"Timeout detected in '{span.name}'",
                severity="critical" if span.status in {"error", "timeout"} else "high",
                category="timeout",
                span=span,
                evidence=ev,
                possible_explanation=(
                    "The operation may have exceeded its configured deadline or stalled while "
                    "waiting for a downstream service, external API, or model provider."
                ),
                suggested_action=(
                    "Check downstream service health, verify timeout budgets and payload sizes, "
                    "and consider bounded retries with exponential backoff or fallback handling."
                ),
            )
        elif span.span_type == "tool" and span.status == "error":
            ev = [
                ("span.name", span.name),
                ("span.tool_name", span.tool_name or span.name),
                ("span.status", span.status),
            ]
            if span.error_type:
                ev.append(("span.error_type", span.error_type))
            if span.error_message:
                ev.append(("span.error_message", span.error_message[:300]))
            if span.input_data is not None:
                ev.append(("span.input_data", str(span.input_data)[:240]))
            add_finding(
                rule_id="tool_call_failure",
                title=f"Tool call failed: '{span.tool_name or span.name}'",
                severity="high",
                category="tool_failure",
                span=span,
                evidence=ev,
                possible_explanation=(
                    "The tool invocation returned an error or raised an exception. This can occur "
                    "due to malformed tool arguments generated by the agent, missing permissions, "
                    "or transient upstream errors."
                ),
                suggested_action=(
                    "Validate the recorded tool input schema against the tool's expected parameters "
                    "and test recovery behavior in Replay Studio by mocking a valid output."
                ),
            )
        elif span.status == "error" or span.error_type or span.error_message:
            ev = [
                ("span.name", span.name),
                ("span.type", span.span_type),
                ("span.status", span.status),
            ]
            if span.error_type:
                ev.append(("span.error_type", span.error_type))
            if span.error_message:
                ev.append(("span.error_message", span.error_message[:300]))
            add_finding(
                rule_id="span_exception",
                title=f"Exception in {span.span_type} span '{span.name}'",
                severity="high",
                category="exception",
                span=span,
                evidence=ev,
                possible_explanation=(
                    f"The {span.span_type} step recorded an error. Without inspecting the "
                    "upstream code path, this may stem from invalid state, bad input formatting, "
                    "or an internal dependency failure."
                ),
                suggested_action=(
                    "Inspect this span's traceback and surrounding input/output payloads, and "
                    "confirm whether defensive validation is needed before invoking this step."
                ),
            )

        # Missing outputs on completed LLM/tool/retrieval spans
        if (
            span.status == "success"
            and span.span_type in {"llm", "tool", "retrieval"}
            and _is_empty_output(span.output_data)
        ):
            add_finding(
                rule_id="missing_span_output",
                title=f"Empty output from completed {span.span_type} span '{span.name}'",
                severity="medium",
                category="missing_output",
                span=span,
                evidence=[
                    ("span.name", span.name),
                    ("span.type", span.span_type),
                    ("span.output_data", span.output_data),
                ],
                possible_explanation=(
                    "The span succeeded without recording an output value. The agent may have "
                    "returned an empty payload, filtered out all results, or omitted output "
                    "capture during SDK instrumentation."
                ),
                suggested_action=(
                    "Verify whether the underlying call actually returned empty data or if "
                    "span.set_output(...) should be called in the instrumentation code."
                ),
            )

    # Trace-level missing output on success
    if trace.status == "success" and _is_empty_output(trace.output_data):
        add_finding(
            rule_id="missing_trace_output",
            title="Trace completed with no recorded output",
            severity="low",
            category="missing_output",
            evidence=[
                ("trace.status", trace.status),
                ("trace.output_data", trace.output_data),
            ],
            possible_explanation=(
                "The trace succeeded without a final output payload. This could indicate an "
                "early return, a silent empty response, or missing trace.set_output(...) logging."
            ),
            suggested_action=(
                "Confirm the agent emits a structured output and consider adding an "
                "output_presence evaluation criterion."
            ),
        )

    # 3. Repeated retries / execution loops
    name_counts = Counter(s.name for s in spans)
    for span_name, count in name_counts.items():
        if count >= 3:
            matching = [s for s in spans if s.name == span_name]
            failed_attempts = sum(1 for s in matching if s.status in {"error", "timeout"})
            total_ms = sum((s.duration_ms or 0.0) for s in matching)
            severity = "high" if failed_attempts > 0 or count >= 5 else "medium"
            add_finding(
                rule_id="repeated_retries",
                title=f"Repeated execution loop: '{span_name}' ran {count} times",
                severity=severity,
                category="retry_loop",
                span=matching[-1],
                evidence=[
                    ("span.name", span_name),
                    ("occurrences", count),
                    ("failed_occurrences", failed_attempts),
                    ("combined_duration_ms", round(total_ms, 2)),
                ],
                possible_explanation=(
                    "The same operation executed multiple times within a single trace, which "
                    "often suggests retry loops, tool-calling oscillation, or missing loop termination."
                ),
                suggested_action=(
                    "Inspect input variations across each invocation to determine whether the "
                    "agent retried identically after failures or got stuck in a reasoning loop."
                ),
            )

    # 4. Latency outliers
    durations = [s.duration_ms for s in spans if s.duration_ms is not None and s.duration_ms > 0]
    median_duration = statistics.median(durations) if len(durations) >= 3 else None
    trace_duration = trace.duration_ms or sum(durations) or 0.0

    for span in spans:
        if span.duration_ms is None or span.duration_ms <= 0:
            continue
        is_abs_slow = span.duration_ms >= 5000.0
        is_dominant = trace_duration >= 1000.0 and (span.duration_ms / trace_duration) >= 0.70 and len(spans) > 1
        is_outlier = (
            median_duration is not None
            and median_duration >= 50.0
            and span.duration_ms >= max(median_duration * 3.0, 500.0)
        )
        if is_abs_slow or is_dominant or is_outlier:
            # Skip parent container spans that only wrap slow children
            children = children_by_parent.get(span.id, [])
            children_total = sum((c.duration_ms or 0.0) for c in children)
            if children and children_total >= span.duration_ms * 0.85:
                continue

            ev = [
                ("span.name", span.name),
                ("span.duration_ms", round(span.duration_ms, 2)),
            ]
            if trace_duration > 0:
                pct = round((span.duration_ms / trace_duration) * 100, 1)
                ev.append(("share_of_trace_pct", pct))
            if median_duration is not None:
                ev.append(("median_span_duration_ms", round(median_duration, 2)))
            add_finding(
                rule_id="latency_outlier",
                title=f"Slow operation detected: '{span.name}' ({round(span.duration_ms)} ms)",
                severity="medium" if span.duration_ms < 10000 else "high",
                category="latency",
                span=span,
                evidence=ev,
                possible_explanation=(
                    "This span accounts for a disproportionate share of execution time or "
                    "exceeded typical sibling latency. This may reflect large prompts/payloads, "
                    "unindexed retrieval, rate-limiting backoff, or a slow external dependency."
                ),
                suggested_action=(
                    "Compare this span's latency against a healthy baseline in Trace Diff and "
                    "check whether caching, payload trimming, or parallel execution can reduce it."
                ),
            )

    # 5. Cascading parent-child failure
    error_spans = [s for s in spans if s.status in {"error", "timeout"}]
    for span in error_spans:
        if span.parent_span_id and span.parent_span_id in span_by_id:
            parent = span_by_id[span.parent_span_id]
            if parent.status in {"error", "timeout"}:
                add_finding(
                    rule_id="cascading_failure",
                    title=f"Failure propagated from '{span.name}' to parent '{parent.name}'",
                    severity="high",
                    category="propagation",
                    span=span,
                    evidence=[
                        ("child_span", span.name),
                        ("child_status", span.status),
                        ("parent_span", parent.name),
                        ("parent_status", parent.status),
                    ],
                    possible_explanation=(
                        "Both the child operation and its parent span failed. The parent may have "
                        "aborted because the child error was not caught or lacked a fallback path."
                    ),
                    suggested_action=(
                        "Start debugging at the deepest failing child span ('"
                        f"{span.name}') and decide whether '{parent.name}' should handle this error gracefully."
                    ),
                )

    severity_rank = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    findings.sort(key=lambda f: severity_rank.get(f.severity, 99))
    return findings
