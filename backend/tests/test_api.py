from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_user


def _create_project_and_key(client: TestClient, token: str, name: str = "Agent Ops") -> tuple[str, str]:
    proj = client.post(
        "/api/v1/projects",
        headers=auth_headers(token),
        json={"name": name, "environment": "development"},
    )
    assert proj.status_code == 201, proj.text
    project_id = proj.json()["id"]

    key_resp = client.post(
        f"/api/v1/projects/{project_id}/api-keys",
        headers=auth_headers(token),
        json={"name": "sdk-test-key"},
    )
    assert key_resp.status_code == 201, key_resp.text
    raw_key = key_resp.json()["raw_key"]
    assert raw_key.startswith(("ft_live_", "at_live_"))
    return project_id, raw_key


def _sample_failing_trace(now: datetime) -> dict:
    return {
        "external_trace_id": "ext-fail-1",
        "name": "research-agent",
        "status": "error",
        "start_time": now.isoformat(),
        "end_time": (now + timedelta(seconds=6)).isoformat(),
        "duration_ms": 6000.0,
        "input_data": {"topic": "chips", "api_key": "sk-secretvalue1234567890"},
        "error_type": "TimeoutError",
        "error_message": "Upstream search timed out",
        "model_name": "gemini-2.5-pro",
        "tags": ["research", "fail"],
        "spans": [
            {
                "id": "parent-1",
                "name": "gather-data",
                "span_type": "agent",
                "status": "error",
                "start_time": now.isoformat(),
                "end_time": (now + timedelta(seconds=6)).isoformat(),
                "duration_ms": 6000.0,
                "error_type": "TimeoutError",
                "error_message": "Child timed out",
            },
            {
                "id": "slow-1",
                "parent_span_id": "parent-1",
                "name": "vector-search",
                "span_type": "retrieval",
                "status": "success",
                "start_time": now.isoformat(),
                "end_time": (now + timedelta(milliseconds=5200)).isoformat(),
                "duration_ms": 5200.0,
                "output_data": None,  # triggers missing_span_output
            },
            *[
                {
                    "id": f"retry-{i}",
                    "parent_span_id": "parent-1",
                    "name": "web-search-api",
                    "span_type": "tool",
                    "tool_name": "web_search",
                    "status": "error",
                    "start_time": (now + timedelta(milliseconds=100 * i)).isoformat(),
                    "end_time": (now + timedelta(milliseconds=100 * i + 50)).isoformat(),
                    "duration_ms": 50.0,
                    "error_type": "TimeoutError" if i == 3 else "RuntimeError",
                    "error_message": "Request timed out" if i == 3 else "HTTP 503",
                }
                for i in range(1, 4)
            ],
        ],
    }


def _sample_success_trace(now: datetime, name: str = "research-agent") -> dict:
    return {
        "external_trace_id": "ext-ok-1",
        "name": name,
        "status": "success",
        "start_time": (now + timedelta(minutes=1)).isoformat(),
        "end_time": (now + timedelta(minutes=1, milliseconds=420)).isoformat(),
        "duration_ms": 420.0,
        "input_data": {"topic": "chips", "postal_code": "10001"},
        "output_data": {"summary": "Supply chain stabilized in Q4.", "sources": ["src1", "src2"]},
        "model_name": "gemini-2.5-flash",
        "tags": ["research", "ok"],
        "spans": [
            {
                "id": "ok-1",
                "name": "vector-search",
                "span_type": "retrieval",
                "status": "success",
                "start_time": (now + timedelta(minutes=1)).isoformat(),
                "end_time": (now + timedelta(minutes=1, milliseconds=120)).isoformat(),
                "duration_ms": 120.0,
                "output_data": {"hits": 5},
            },
            {
                "id": "ok-2",
                "name": "web-search-api",
                "span_type": "tool",
                "tool_name": "web_search_v2",
                "status": "success",
                "start_time": (now + timedelta(minutes=1, milliseconds=120)).isoformat(),
                "end_time": (now + timedelta(minutes=1, milliseconds=280)).isoformat(),
                "duration_ms": 160.0,
                "output_data": {"results": ["item"]},
            },
        ],
    }


def test_health_and_empty_dashboard_honesty(client: TestClient) -> None:
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["database"] == "connected"
    assert health.json()["ai_provider_configured"] is False

    alice = register_user(client, "alice@example.com")
    dash = client.get("/api/v1/dashboard/metrics", headers=auth_headers(alice["access_token"]))
    assert dash.status_code == 200
    data = dash.json()
    assert data["total_traces"] == 0
    assert data["success_rate"] == 0.0
    assert data["error_count"] == 0
    assert data["recent_traces"] == []


def test_auth_login_and_workspace_isolation(client: TestClient) -> None:
    alice = register_user(client, "alice@example.com", name="Alice")
    bob = register_user(client, "bob@example.com", name="Bob")

    # Wrong password rejected
    bad_login = client.post(
        "/api/v1/auth/login",
        json={"email": "alice@example.com", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    # Alice ingests a trace
    _proj_id, raw_key = _create_project_and_key(client, alice["access_token"])
    ing = client.post(
        "/api/v1/traces/ingest",
        headers={"X-API-Key": raw_key},
        json=_sample_success_trace(datetime.now(UTC)),
    )
    assert ing.status_code == 201
    trace_id = ing.json()["trace_id"]

    # Bob cannot see or delete Alice's trace
    bob_list = client.get("/api/v1/traces", headers=auth_headers(bob["access_token"]))
    assert bob_list.status_code == 200
    assert bob_list.json()["total"] == 0

    bob_get = client.get(f"/api/v1/traces/{trace_id}", headers=auth_headers(bob["access_token"]))
    assert bob_get.status_code == 404

    bob_del = client.delete(f"/api/v1/traces/{trace_id}", headers=auth_headers(bob["access_token"]))
    assert bob_del.status_code == 404


def test_redaction_otlp_and_trace_filtering(client: TestClient) -> None:
    alice = register_user(client, "alice@example.com")
    token = alice["access_token"]
    project_id, raw_key = _create_project_and_key(client, token)

    now = datetime.now(UTC)
    r1 = client.post("/api/v1/traces/ingest", headers={"X-API-Key": raw_key}, json=_sample_failing_trace(now))
    assert r1.status_code == 201
    fail_id = r1.json()["trace_id"]

    # Verify server-side redaction scrubbed api_key
    detail = client.get(f"/api/v1/traces/{fail_id}", headers=auth_headers(token)).json()
    assert detail["input_data"]["api_key"] == "[REDACTED]"

    # Verify API key listing never exposes raw_key
    keys_list = client.get(f"/api/v1/projects/{project_id}/api-keys", headers=auth_headers(token)).json()
    assert "raw_key" not in keys_list[0]
    assert keys_list[0]["key_prefix"].startswith(("ft_live_", "at_live_"))

    # Test OTLP/JSON ingestion adapter
    ns = int(now.timestamp() * 1_000_000_000)
    otlp_res = client.post(
        "/api/v1/traces/ingest/otlp",
        headers={"X-API-Key": raw_key},
        json={
            "resourceSpans": [
                {
                    "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "otlp-demo"}}]},
                    "scopeSpans": [
                        {
                            "spans": [
                                {
                                    "traceId": "otlp-123",
                                    "spanId": "span-a",
                                    "name": "otlp-llm-call",
                                    "startTimeUnixNano": str(ns),
                                    "endTimeUnixNano": str(ns + 250_000_000),
                                    "attributes": [
                                        {"key": "gen_ai.request.model", "value": {"stringValue": "gemini-2.5-flash"}}
                                    ],
                                    "status": {"code": 1},
                                }
                            ]
                        }
                    ],
                }
            ]
        },
    )
    assert otlp_res.status_code == 201
    assert otlp_res.json()["ingested_traces"] == 1

    # Filter by status and tool
    err_only = client.get("/api/v1/traces?status=error&tool=web_search", headers=auth_headers(token)).json()
    assert err_only["total"] == 1
    assert err_only["items"][0]["id"] == fail_id


def test_deterministic_failure_intelligence_and_ai_fallback(client: TestClient) -> None:
    alice = register_user(client, "alice@example.com")
    token = alice["access_token"]
    _proj_id, raw_key = _create_project_and_key(client, token)

    r1 = client.post(
        "/api/v1/traces/ingest",
        headers={"X-API-Key": raw_key},
        json=_sample_failing_trace(datetime.now(UTC)),
    )
    fail_id = r1.json()["trace_id"]

    analysis = client.get(
        f"/api/v1/traces/{fail_id}/analyze?use_ai=true",
        headers=auth_headers(token),
    )
    assert analysis.status_code == 200
    data = analysis.json()
    rule_ids = {f["rule_id"] for f in data["findings"]}
    assert "span_timeout" in rule_ids
    assert "tool_call_failure" in rule_ids
    assert "repeated_retries" in rule_ids
    assert "latency_outlier" in rule_ids
    assert "missing_span_output" in rule_ids
    assert "cascading_failure" in rule_ids
    assert data["ai_analysis"]["available"] is False
    assert data["ai_analysis"]["status"] == "unconfigured"


def test_replay_diff_regression_and_evaluation_workflow(client: TestClient) -> None:
    alice = register_user(client, "alice@example.com")
    token = alice["access_token"]
    project_id, raw_key = _create_project_and_key(client, token)
    now = datetime.now(UTC)

    fail_id = client.post(
        "/api/v1/traces/ingest",
        headers={"X-API-Key": raw_key},
        json=_sample_failing_trace(now),
    ).json()["trace_id"]
    ok_id = client.post(
        "/api/v1/traces/ingest",
        headers={"X-API-Key": raw_key},
        json=_sample_success_trace(now),
    ).json()["trace_id"]

    # Trace Diff
    diff = client.post(
        "/api/v1/traces/diff",
        headers=auth_headers(token),
        json={"trace_a_id": fail_id, "trace_b_id": ok_id},
    )
    assert diff.status_code == 200
    diff_data = diff.json()
    assert diff_data["status_changed"] is True
    assert "web_search_v2" in diff_data["tools_added"]
    assert "web_search" in diff_data["tools_removed"]

    # Replay Mode 1: Recorded Reconstruction
    rep_rec = client.post(
        f"/api/v1/traces/{fail_id}/replay",
        headers=auth_headers(token),
        json={"mode": "recorded_reconstruction"},
    )
    assert rep_rec.status_code == 201
    assert rep_rec.json()["executed_live"] is False

    # Replay Mode 2: Simulated Execution (override failing spans to success)
    fail_detail = client.get(f"/api/v1/traces/{fail_id}", headers=auth_headers(token)).json()
    overrides = {
        s["id"]: {"status": "success", "output_data": {"mocked": True}, "duration_ms": 50}
        for s in fail_detail["spans"]
        if s["status"] == "error"
    }
    rep_sim = client.post(
        f"/api/v1/traces/{fail_id}/replay",
        headers=auth_headers(token),
        json={"mode": "simulated_execution", "span_overrides": overrides},
    )
    assert rep_sim.status_code == 201
    assert rep_sim.json()["executed_live"] is False
    assert rep_sim.json()["diff_summary_json"]["result_status"] == "success"
    assert rep_sim.json()["diff_summary_json"]["errors_after"] == 0

    # Replay Mode 3: Blocked without confirmation / webhook
    rep_live_blocked = client.post(
        f"/api/v1/traces/{fail_id}/replay",
        headers=auth_headers(token),
        json={"mode": "live_reexecution", "confirm_live_execution": False},
    )
    assert rep_live_blocked.status_code == 400

    # Regression Lab: create from failing trace, run against failing (FAIL) and fixed (PASS)
    reg = client.post(
        f"/api/v1/regressions/from-trace/{fail_id}",
        headers=auth_headers(token),
        json={"name": "No research timeouts"},
    )
    assert reg.status_code == 201
    reg_id = reg.json()["id"]

    run_fail = client.post(
        f"/api/v1/regressions/{reg_id}/run",
        headers=auth_headers(token),
        json={"trace_id": fail_id},
    )
    assert run_fail.status_code == 201
    assert run_fail.json()["passed"] is False

    run_ok = client.post(
        f"/api/v1/regressions/{reg_id}/run",
        headers=auth_headers(token),
        json={"trace_id": ok_id},
    )
    assert run_ok.status_code == 201
    assert run_ok.json()["passed"] is True

    # Evaluation Lab: create deterministic evaluation and run + compare
    ev = client.post(
        "/api/v1/evaluations",
        headers=auth_headers(token),
        json={
            "project_id": project_id,
            "name": "Reliability Baseline",
            "criteria": [
                {"id": "c1", "name": "Has output", "type": "output_presence", "config": {}, "weight": 1.0},
                {"id": "c2", "name": "No errors", "type": "no_errors", "config": {}, "weight": 2.0},
                {
                    "id": "c3",
                    "name": "Fast enough",
                    "type": "max_duration_ms",
                    "config": {"threshold_ms": 2000},
                    "weight": 1.0,
                },
            ],
        },
    )
    assert ev.status_code == 201
    ev_id = ev.json()["id"]

    er1 = client.post(
        f"/api/v1/evaluations/{ev_id}/run",
        headers=auth_headers(token),
        json={"trace_ids": [fail_id]},
    )
    er2 = client.post(
        f"/api/v1/evaluations/{ev_id}/run",
        headers=auth_headers(token),
        json={"trace_ids": [ok_id]},
    )
    assert er1.status_code == 201 and er2.status_code == 201
    assert er1.json()["passed_traces"] == 0
    assert er2.json()["passed_traces"] == 1

    cmp = client.get(
        f"/api/v1/evaluations/{ev_id}/compare?run_a_id={er1.json()['id']}&run_b_id={er2.json()['id']}",
        headers=auth_headers(token),
    )
    assert cmp.status_code == 200
    assert cmp.json()["score_delta"] > 0
