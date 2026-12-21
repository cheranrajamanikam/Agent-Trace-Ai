"""Local performance & acceptance benchmark for AgentTrace AI.

Measures:
- Dashboard read P95 latency (20 calls)
- Trace ingestion P95 latency (10 calls)
- Outbox SSE `since_seq=0` recovery
- Live Copilot (Gemini when GEMINI_API_KEY is configured, else deterministic)
- Live Hindi -> English translation (Gemini when configured, else graceful fallback)
"""

from __future__ import annotations

import os
import statistics
import subprocess
import sys
import time

import httpx


def main() -> None:
    base = os.environ.get("AGENTTRACE_ENDPOINT", "http://127.0.0.1:8000")
    health = httpx.get(f"{base}/api/v1/health", timeout=5).json()
    print(f"HEALTH: status={health['status']} db={health['database']} ai_configured={health['ai_provider_configured']}")

    reg = httpx.post(
        f"{base}/api/v1/auth/login",
        json={"email": "demo@agenttrace.dev", "password": "AgentTrace2026!"},
        timeout=5,
    )
    if reg.status_code != 200:
        reg = httpx.post(
            f"{base}/api/v1/auth/register",
            json={"email": "demo@agenttrace.dev", "name": "Cheran", "password": "AgentTrace2026!"},
            timeout=5,
        )
    reg.raise_for_status()
    auth = reg.json()
    hdr = {"Authorization": f"Bearer {auth['access_token']}"}
    projs = httpx.get(f"{base}/api/v1/projects", headers=hdr, timeout=5).json()
    pid = projs[0]["id"]
    key = httpx.post(
        f"{base}/api/v1/projects/{pid}/api-keys",
        headers=hdr,
        json={"name": "bench-key"},
        timeout=5,
    ).json()["raw_key"]

    env = os.environ.copy()
    env["AGENTTRACE_API_KEY"] = key
    env["AGENTTRACE_ENDPOINT"] = base
    subprocess.run([sys.executable, os.path.join("sdk", "examples", "multi_agent_pipeline.py")], env=env, check=True)

    # Dashboard read P95
    read_ms: list[float] = []
    for _ in range(20):
        t0 = time.perf_counter()
        r = httpx.get(f"{base}/api/v1/dashboard/metrics", headers=hdr, timeout=5)
        assert r.status_code == 200
        read_ms.append((time.perf_counter() - t0) * 1000.0)
    read_ms.sort()
    p95_read = read_ms[int(len(read_ms) * 0.95) - 1]
    print(f"BENCH_DASHBOARD_P95_MS={p95_read:.2f} AVG_MS={statistics.mean(read_ms):.2f}")

    # Ingestion P95 + idempotency
    ing_ms: list[float] = []
    for i in range(10):
        t0 = time.perf_counter()
        r = httpx.post(
            f"{base}/api/v1/traces/ingest",
            headers={"X-API-Key": key},
            json={
                "idempotency_key": f"bench-idem-{int(time.time())}-{i}",
                "agent_name": "bench-agent",
                "name": "bench-agent",
                "status": "success",
                "start_time": "2026-12-21T12:00:00Z",
                "duration_ms": 42.0,
                "input_data": {"q": f"ping-{i}"},
                "output_data": {"a": "pong"},
                "spans": [],
            },
            timeout=5,
        )
        assert r.status_code == 201
        ing_ms.append((time.perf_counter() - t0) * 1000.0)
    ing_ms.sort()
    p95_ing = ing_ms[int(len(ing_ms) * 0.95) - 1]
    print(f"BENCH_INGEST_P95_MS={p95_ing:.2f} AVG_MS={statistics.mean(ing_ms):.2f}")

    # Copilot check (live Gemini when configured)
    cp = httpx.post(
        f"{base}/api/v1/intelligence/copilot",
        headers=hdr,
        json={"question": "Which agent has the lowest reliability index?"},
        timeout=25,
    ).json()
    print(f"COPILOT: provider={cp.get('provider')} citations={len(cp.get('citations', []))}")

    # Multilingual translation check (Hindi -> English)
    traces = httpx.get(f"{base}/api/v1/traces?page_size=25", headers=hdr, timeout=5).json()["items"]
    hi_trace = next((t for t in traces if t.get("detected_language") == "hi"), None)
    if hi_trace:
        tr = httpx.post(
            f"{base}/api/v1/traces/{hi_trace['id']}/translate",
            headers=hdr,
            json={"target_language": "en"},
            timeout=25,
        ).json()
        print(f"TRANSLATE_HI_EN: {tr.get('source_language')}->{tr.get('target_language')} provider={tr.get('provider')}")

    # SSE outbox recovery check
    with httpx.stream(
        "GET",
        f"{base}/api/v1/live/stream?token={auth['access_token']}&since_seq=0",
        timeout=5,
    ) as stream:
        lines: list[str] = []
        for line in stream.iter_lines():
            if line:
                lines.append(line)
            if len(lines) >= 4:
                break
        print("SSE_RECOVERY:", " | ".join(lines[:4]))


if __name__ == "__main__":
    main()
