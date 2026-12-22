from __future__ import annotations

from typing import Any


def structural_diff(expected: Any, actual: Any, *, prefix: str = "$") -> list[dict[str, Any]]:
    """Compute a deterministic JSON diff using deepdiff when installed, else stdlib recursion."""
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
            changes.append(
                {"path": str(path).replace("root", "$"), "change_type": "added", "actual": val}
            )
        for path, val in dd.get("dictionary_item_removed", {}).items():
            changes.append(
                {"path": str(path).replace("root", "$"), "change_type": "removed", "expected": val}
            )
        for path, val in dd.get("type_changes", {}).items():
            changes.append(
                {
                    "path": str(path).replace("root", "$"),
                    "change_type": "type_changed",
                    "expected": val.get("old_value"),
                    "actual": val.get("new_value"),
                }
            )
        if changes:
            return changes[:60]
    except ImportError:
        pass

    results: list[dict[str, Any]] = []

    def _walk(a: Any, b: Any, path: str) -> None:
        if len(results) >= 60 or a == b:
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


def find_first_wrong_turn(
    good_steps: list[dict[str, Any]],
    bad_steps: list[dict[str, Any]],
) -> dict[str, Any]:
    """Identify the exact first divergence step between a passing and failing run."""
    max_len = max(len(good_steps), len(bad_steps))
    for idx in range(max_len):
        if idx >= len(good_steps):
            bad = bad_steps[idx]
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "extra_step",
                "summary": f"Step {idx}: bad run performed unexpected {bad.get('kind', 'step')} '{bad.get('name')}'.",
                "good_step": None,
                "bad_step": bad,
                "request_diff": [],
                "response_diff": [],
                "latency_delta_ms": bad.get("duration_ms"),
            }
        if idx >= len(bad_steps):
            good = good_steps[idx]
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "missing_step",
                "summary": f"Step {idx}: bad run stopped before {good.get('kind', 'step')} '{good.get('name')}'.",
                "good_step": good,
                "bad_step": None,
                "request_diff": [],
                "response_diff": [],
                "latency_delta_ms": None,
            }

        g = good_steps[idx]
        b = bad_steps[idx]
        if g.get("kind") != b.get("kind") or g.get("name") != b.get("name"):
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "different_step",
                "summary": (
                    f"Step {idx}: expected {g.get('kind')}:{g.get('name')} "
                    f"but bad run called {b.get('kind')}:{b.get('name')}."
                ),
                "good_step": g,
                "bad_step": b,
                "request_diff": structural_diff(g.get("request"), b.get("request")),
                "response_diff": structural_diff(g.get("response"), b.get("response")),
                "latency_delta_ms": round(float(b.get("duration_ms") or 0) - float(g.get("duration_ms") or 0), 3),
            }

        if bool(g.get("error_type")) != bool(b.get("error_type")) or g.get("error_type") != b.get("error_type"):
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "status_error",
                "summary": (
                    f"Step {idx} ('{b.get('name')}'): status diverged — "
                    f"good={g.get('error_type') or 'ok'}, bad={b.get('error_type') or 'ok'}."
                ),
                "good_step": g,
                "bad_step": b,
                "request_diff": structural_diff(g.get("request"), b.get("request")),
                "response_diff": structural_diff(g.get("response"), b.get("response")),
                "latency_delta_ms": round(float(b.get("duration_ms") or 0) - float(g.get("duration_ms") or 0), 3),
            }

        req_diff = structural_diff(g.get("request"), b.get("request"))
        if req_diff:
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "request_mismatch",
                "summary": (
                    f"Step {idx} ('{b.get('name')}'): request arguments diverged at {req_diff[0]['path']}."
                ),
                "good_step": g,
                "bad_step": b,
                "request_diff": req_diff,
                "response_diff": structural_diff(g.get("response"), b.get("response")),
                "latency_delta_ms": round(float(b.get("duration_ms") or 0) - float(g.get("duration_ms") or 0), 3),
            }

        resp_diff = structural_diff(g.get("response"), b.get("response"))
        if resp_diff:
            return {
                "found": True,
                "step_index": idx,
                "divergence_kind": "response_mismatch",
                "summary": (
                    f"Step {idx} ('{b.get('name')}'): response diverged at {resp_diff[0]['path']}."
                ),
                "good_step": g,
                "bad_step": b,
                "request_diff": [],
                "response_diff": resp_diff,
                "latency_delta_ms": round(float(b.get("duration_ms") or 0) - float(g.get("duration_ms") or 0), 3),
            }

    return {
        "found": False,
        "step_index": None,
        "divergence_kind": "none",
        "summary": "No step-level divergence found between the two recordings.",
        "good_step": None,
        "bad_step": None,
        "request_diff": [],
        "response_diff": [],
        "latency_delta_ms": 0.0,
    }
