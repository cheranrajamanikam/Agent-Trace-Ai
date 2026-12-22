"""First Wrong Turn service: locates the exact step divergence between good & bad runs."""
from __future__ import annotations

from typing import Any

from app.models.entities import Span


def _structural_diff(expected: Any, actual: Any, prefix: str = "$") -> list[dict[str, Any]]:
    try:
        from deepdiff import DeepDiff  # type: ignore[import-not-found]

        dd = DeepDiff(expected, actual, ignore_order=False, verbose_level=2)
        if not dd:
            return []
        changes: list[dict[str, Any]] = []
        for path, val in dd.get("values_changed", {}).items():
            changes.append(
                {
                    "path": str(path).replace("root", "$"),
                    "change_type": "changed",
                    "expected": val.get("old_value"),
                    "actual": val.get("new_value"),
                }
            )
        for path, val in dd.get("dictionary_item_added", {}).items():
            changes.append({"path": str(path).replace("root", "$"), "change_type": "added", "actual": val})
        for path, val in dd.get("dictionary_item_removed", {}).items():
            changes.append({"path": str(path).replace("root", "$"), "change_type": "removed", "expected": val})
        if changes:
            return changes[:40]
    except ImportError:
        pass

    results: list[dict[str, Any]] = []

    def _walk(a: Any, b: Any, path: str) -> None:
        if len(results) >= 40 or a == b:
            return
        if isinstance(a, dict) and isinstance(b, dict):
            for k in sorted(set(a) | set(b)):
                p = f"{path}.{k}"
                if k not in a:
                    results.append({"path": p, "change_type": "added", "actual": b[k]})
                elif k not in b:
                    results.append({"path": p, "change_type": "removed", "expected": a[k]})
                else:
                    _walk(a[k], b[k], p)
            return
        if isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
            for idx, (ia, ib) in enumerate(zip(a, b, strict=True)):
                _walk(ia, ib, f"{path}[{idx}]")
            return
        results.append({"path": path, "change_type": "changed", "expected": a, "actual": b})

    _walk(expected, actual, prefix)
    return results


def spans_to_steps(spans: list[Span]) -> list[dict[str, Any]]:
    ordered = sorted(spans, key=lambda s: s.start_time)
    return [
        {
            "index": idx,
            "kind": "model" if s.span_type == "llm" else s.span_type,
            "name": s.tool_name or s.model_name or s.name,
            "request": s.input_data,
            "response": s.output_data,
            "error_type": s.error_type,
            "error_message": s.error_message,
            "duration_ms": s.duration_ms,
        }
        for idx, s in enumerate(ordered)
    ]


def compute_first_wrong_turn(
    good_steps: list[dict[str, Any]],
    bad_steps: list[dict[str, Any]],
) -> dict[str, Any]:
    max_len = max(len(good_steps), len(bad_steps))
    for idx in range(max_len):
        if idx >= len(good_steps):
            b = bad_steps[idx]
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "extra_step",
                "summary": f"Step {idx}: bad run performed unexpected {b.get('kind')} '{b.get('name')}'.",
                "good_step": None,
                "bad_step": b,
                "request_diff": [],
                "response_diff": [],
            }
        if idx >= len(bad_steps):
            g = good_steps[idx]
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "missing_step",
                "summary": f"Step {idx}: bad run stopped before {g.get('kind')} '{g.get('name')}'.",
                "good_step": g,
                "bad_step": None,
                "request_diff": [],
                "response_diff": [],
            }
        g, b = good_steps[idx], bad_steps[idx]
        if g.get("kind") != b.get("kind") or g.get("name") != b.get("name"):
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "different_step",
                "summary": f"Step {idx}: expected {g.get('kind')}:{g.get('name')} but got {b.get('kind')}:{b.get('name')}.",
                "good_step": g,
                "bad_step": b,
                "request_diff": _structural_diff(g.get("request"), b.get("request")),
                "response_diff": _structural_diff(g.get("response"), b.get("response")),
            }
        if g.get("error_type") != b.get("error_type"):
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "status_error",
                "summary": f"Step {idx} ('{b.get('name')}'): error diverged ({g.get('error_type') or 'ok'} vs {b.get('error_type') or 'ok'}).",
                "good_step": g,
                "bad_step": b,
                "request_diff": _structural_diff(g.get("request"), b.get("request")),
                "response_diff": _structural_diff(g.get("response"), b.get("response")),
            }
        req_diff = _structural_diff(g.get("request"), b.get("request"))
        if req_diff:
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "request_mismatch",
                "summary": f"Step {idx} ('{b.get('name')}'): request diverged at {req_diff[0]['path']}.",
                "good_step": g,
                "bad_step": b,
                "request_diff": req_diff,
                "response_diff": _structural_diff(g.get("response"), b.get("response")),
            }
        resp_diff = _structural_diff(g.get("response"), b.get("response"))
        if resp_diff:
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "response_mismatch",
                "summary": f"Step {idx} ('{b.get('name')}'): response diverged at {resp_diff[0]['path']}.",
                "good_step": g,
                "bad_step": b,
                "request_diff": [],
                "response_diff": resp_diff,
            }
    return {
        "found": False,
        "step_index": None,
        "divergence_kind": "none",
        "summary": "No step-level divergence detected between the two executions.",
        "good_step": None,
        "bad_step": None,
        "request_diff": [],
        "response_diff": [],
    }
