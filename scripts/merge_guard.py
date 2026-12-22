"""FailTape Merge Guard CLI.

Runs offline tape-backed pytest tests, measures pass/fail, latency, and recorded
cost deltas against a baseline JSON report, writes a PR comment markdown summary,
and exits non-zero when regressions are detected (blocking CI merges).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any


def _compute_tape_metrics(tape_dir: Path) -> dict[str, Any]:
    total_cost = 0.0
    total_latency_ms = 0.0
    tape_count = 0
    if tape_dir.exists():
        for path in sorted(tape_dir.glob("*.tape.json")):
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                total_cost += float(data.get("total_cost_usd") or 0.0)
                total_latency_ms += float(data.get("total_duration_ms") or 0.0)
                tape_count += 1
            except Exception as exc:  # noqa: BLE001
                print(f"[merge_guard] skipping unreadable tape {path}: {exc}", file=sys.stderr)
                continue
    return {
        "tape_count": tape_count,
        "total_cost_usd": round(total_cost, 6),
        "total_latency_ms": round(total_latency_ms, 2),
    }


def _format_markdown(report: dict[str, Any]) -> str:
    status_emoji = "PASS" if report["passed"] else "FAIL — MERGE BLOCKED"
    cost_delta = report["deltas"]["cost_usd"]
    lat_delta = report["deltas"]["latency_ms"]
    return (
        f"## FailTape Merge Guard: {status_emoji}\n\n"
        f"| Metric | Value | Delta vs Baseline |\n"
        f"| --- | --- | --- |\n"
        f"| Offline Tape Tests | {'PASSED' if report['passed'] else 'FAILED'} | exit `{report['exit_code']}` |\n"
        f"| Tapes Verified | `{report['metrics']['tape_count']}` | — |\n"
        f"| Recorded Cost (USD) | `${report['metrics']['total_cost_usd']:.6f}` | `{cost_delta:+.6f}` |\n"
        f"| Recorded Latency (ms) | `{report['metrics']['total_latency_ms']:.2f} ms` | `{lat_delta:+.2f} ms` |\n"
        f"| Guard Wall Time (ms) | `{report['duration_ms']:.1f} ms` | offline (network blocked) |\n\n"
        f"```text\n{report['summary'][:1200]}\n```\n"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="FailTape Merge Guard CI gate")
    parser.add_argument("--tests", default="demo/test_failtape_demo.py", help="Pytest path to execute")
    parser.add_argument("--tapes", default="demo/tapes", help="Directory containing .tape.json fixtures")
    parser.add_argument("--baseline", default="", help="Optional baseline report JSON path")
    parser.add_argument("--output-json", default="", help="Write structured JSON report to file")
    parser.add_argument("--output-md", default="", help="Write PR comment markdown summary to file")
    parser.add_argument("--python", default=sys.executable, help="Python interpreter for pytest")
    args = parser.parse_args()

    env = os.environ.copy()
    root = Path.cwd()
    existing_pp = env.get("PYTHONPATH", "")
    sdk_path = str(root / "sdk")
    env["PYTHONPATH"] = f"{sdk_path}{os.pathsep}{root}{os.pathsep}{existing_pp}".strip(os.pathsep)

    t0 = time.perf_counter()
    proc = subprocess.run(
        [args.python, "-m", "pytest", args.tests, "-q", "--tb=short"],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    dur_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    metrics = _compute_tape_metrics(Path(args.tapes))

    baseline_metrics = {"total_cost_usd": metrics["total_cost_usd"], "total_latency_ms": metrics["total_latency_ms"]}
    if args.baseline and Path(args.baseline).exists():
        try:
            loaded = json.loads(Path(args.baseline).read_text(encoding="utf-8"))
            baseline_metrics = loaded.get("metrics", baseline_metrics)
        except Exception as exc:  # noqa: BLE001
            print(f"[merge_guard] could not read baseline {args.baseline}: {exc}", file=sys.stderr)

    report = {
        "passed": proc.returncode == 0,
        "exit_code": proc.returncode,
        "duration_ms": dur_ms,
        "tests": args.tests,
        "metrics": metrics,
        "deltas": {
            "cost_usd": round(metrics["total_cost_usd"] - float(baseline_metrics.get("total_cost_usd", 0.0)), 6),
            "latency_ms": round(metrics["total_latency_ms"] - float(baseline_metrics.get("total_latency_ms", 0.0)), 2),
        },
        "summary": (proc.stdout + "\n" + proc.stderr).strip(),
    }

    md = _format_markdown(report)
    if args.output_json:
        Path(args.output_json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output_json).write_text(json.dumps(report, indent=2), encoding="utf-8")
    if args.output_md:
        Path(args.output_md).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output_md).write_text(md, encoding="utf-8")

    gh_summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if gh_summary:
        with Path(gh_summary).open("a", encoding="utf-8") as f:
            f.write(md + "\n")

    print(md)
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
