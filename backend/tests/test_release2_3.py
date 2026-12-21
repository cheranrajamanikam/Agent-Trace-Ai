from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.core.events import get_events_since
from app.core.rate_limit import rate_limiter
from app.models.entities import WorkspaceMember
from tests.conftest import auth_headers, register_user


def _make_key(client: TestClient, token: str, scopes: list[str] | None = None) -> tuple[str, str]:
    projs = client.get("/api/v1/projects", headers=auth_headers(token)).json()
    pid = projs[0]["id"]
    body = {"name": "r23-key"}
    if scopes is not None:
        body["scopes"] = scopes
    resp = client.post(f"/api/v1/projects/{pid}/api-keys", headers=auth_headers(token), json=body)
    assert resp.status_code == 201, resp.text
    return pid, resp.json()["raw_key"]


def test_idempotency_batch_and_outbox_events(client: TestClient, db_session) -> None:
    rate_limiter.reset()
    alice = register_user(client, "r2@example.com")
    token = alice["access_token"]
    ws_id = alice["workspace"]["id"]
    _pid, raw_key = _make_key(client, token)

    now = datetime.now(UTC)
    payload = {
        "idempotency_key": "idem-unique-1",
        "agent_name": "orchestrator",
        "agent_version": "1.0.0",
        "session_id": "sess-1",
        "name": "orchestrator",
        "status": "success",
        "start_time": now.isoformat(),
        "duration_ms": 180.0,
        "input_data": {"msg": "Hola, necesito ayuda con mi pedido"},
        "output_data": {"reply": "OK"},
        "spans": [
            {
                "id": "a1",
                "name": "sub-agent",
                "span_type": "agent",
                "status": "success",
                "start_time": now.isoformat(),
                "duration_ms": 120.0,
            },
            {
                "id": "t1",
                "parent_span_id": "a1",
                "name": "lookup",
                "span_type": "tool",
                "tool_name": "order_api",
                "status": "success",
                "start_time": now.isoformat(),
                "duration_ms": 60.0,
                "tokens_in": 50,
                "tokens_out": 20,
            },
        ],
    }

    r1 = client.post("/api/v1/traces/ingest", headers={"X-API-Key": raw_key}, json=payload)
    r2 = client.post("/api/v1/traces/ingest", headers={"X-API-Key": raw_key}, json=payload)
    assert r1.status_code == 201 and r2.status_code == 201
    assert r1.json()["trace_id"] == r2.json()["trace_id"]
    assert r2.json()["deduplicated"] is True

    # Verify Spanish language auto-detection & cost estimation
    detail = client.get(f"/api/v1/traces/{r1.json()['trace_id']}", headers=auth_headers(token)).json()
    assert detail["detected_language"] == "es"
    assert detail["estimated_cost_usd"] > 0

    # Batch ingest
    batch = client.post(
        "/api/v1/traces/ingest/batch",
        headers={"X-API-Key": raw_key},
        json=[{**payload, "idempotency_key": f"idem-b-{i}", "duration_ms": 100.0 + i * 20} for i in range(4)],
    )
    assert batch.status_code == 201
    assert batch.json()["ingested"] == 4

    # Outbox replay
    events = get_events_since(db_session, ws_id, 0)
    assert len(events) >= 5
    assert events[0]["seq"] < events[-1]["seq"]


def test_plugins_alerts_and_rbac_boundaries(client: TestClient, db_session) -> None:
    rate_limiter.reset()
    alice = register_user(client, "owner@example.com")
    token = alice["access_token"]
    ws_id = alice["workspace"]["id"]
    pid, full_key = _make_key(client, token, scopes=["traces:ingest", "traces:read"])

    # Scoped read-only key cannot ingest
    _pid2, ro_key = _make_key(client, token, scopes=["traces:read"])
    denied_ing = client.post(
        "/api/v1/traces/ingest",
        headers={"X-API-Key": ro_key},
        json={"name": "nope", "start_time": datetime.now(UTC).isoformat()},
    )
    assert denied_ing.status_code == 403

    # Install PII Email Scrubber plugin -> verifies real redaction hook
    inst = client.post(
        "/api/v1/platform/plugins/install",
        headers=auth_headers(token),
        json={"plugin_id": "agenttrace.pii-email-scrubber"},
    )
    assert inst.status_code == 201
    plugin_rec_id = inst.json()["id"]

    # Create alert rule for latency > 500ms
    rule = client.post(
        "/api/v1/platform/alerts/rules",
        headers=auth_headers(token),
        json={"name": "Slow Alert", "metric": "latency_ms", "operator": "gt", "threshold": 500, "severity": "high"},
    )
    assert rule.status_code == 201

    ing = client.post(
        "/api/v1/traces/ingest",
        headers={"X-API-Key": full_key},
        json={
            "name": "pii-test",
            "start_time": datetime.now(UTC).isoformat(),
            "duration_ms": 950.0,
            "input_data": {"contact": "user@secret-domain.com"},
        },
    )
    assert ing.status_code == 201
    detail = client.get(f"/api/v1/traces/{ing.json()['trace_id']}", headers=auth_headers(token)).json()
    assert detail["input_data"]["contact"] == "[EMAIL_REDACTED]"

    # Alert triggered & deduplicated
    alerts = client.get("/api/v1/platform/alerts/events", headers=auth_headers(token)).json()
    assert len(alerts) == 1
    assert alerts[0]["status"] == "open"

    # Disable plugin -> email is preserved again
    client.patch(
        f"/api/v1/platform/plugins/{plugin_rec_id}",
        headers=auth_headers(token),
        json={"enabled": False},
    )
    ing2 = client.post(
        "/api/v1/traces/ingest",
        headers={"X-API-Key": full_key},
        json={
            "name": "pii-test-disabled",
            "start_time": datetime.now(UTC).isoformat(),
            "input_data": {"contact": "plain@domain.com"},
        },
    )
    d2 = client.get(f"/api/v1/traces/{ing2.json()['trace_id']}", headers=auth_headers(token)).json()
    assert d2["input_data"]["contact"] == "plain@domain.com"

    # Demote Alice to viewer in DB -> verify 403 on delete, export, audit, plugin install
    member = db_session.query(WorkspaceMember).filter_by(workspace_id=ws_id).first()
    member.role = "viewer"
    db_session.commit()

    assert client.delete(f"/api/v1/traces/{ing2.json()['trace_id']}", headers=auth_headers(token)).status_code == 403
    assert client.get(f"/api/v1/traces/export?project_id={pid}", headers=auth_headers(token)).status_code == 403
    assert client.get("/api/v1/governance/audit-logs", headers=auth_headers(token)).status_code == 403


def test_intelligence_predictions_copilot_changes_and_remediation(client: TestClient) -> None:
    rate_limiter.reset()
    alice = register_user(client, "intel@example.com")
    token = alice["access_token"]
    pid, raw_key = _make_key(client, token)

    # Fewer than 5 traces -> explicit insufficient_data honesty
    empty_preds = client.post(
        "/api/v1/intelligence/predictions/generate",
        headers=auth_headers(token),
        json={"project_id": pid},
    ).json()
    assert all(p["status"] == "insufficient_data" for p in empty_preds)

    now = datetime.now(UTC)
    fail_trace_id = ""
    for i in range(6):
        status_val = "error" if i == 5 else "success"
        r = client.post(
            "/api/v1/traces/ingest",
            headers={"X-API-Key": raw_key},
            json={
                "agent_name": "billing-bot",
                "agent_version": "1.0.0" if i < 3 else "2.0.0",
                "name": "billing-bot",
                "status": status_val,
                "start_time": (now - timedelta(hours=6 - i)).isoformat(),
                "duration_ms": 200.0 + i * 50,
                "error_type": "TimeoutError" if status_val == "error" else None,
                "error_message": "Upstream timeout" if status_val == "error" else None,
                "spans": [
                    {
                        "id": f"s-{i}",
                        "name": "pay-tool",
                        "span_type": "tool",
                        "tool_name": "stripe_api",
                        "status": status_val,
                        "start_time": (now - timedelta(hours=6 - i)).isoformat(),
                        "duration_ms": 150.0,
                        "tokens_in": 100,
                        "tokens_out": 40,
                    }
                ],
            },
        )
        assert r.status_code == 201
        if status_val == "error":
            fail_trace_id = r.json()["trace_id"]

    # Now predictions succeed with real backtest MAE
    preds = client.post(
        "/api/v1/intelligence/predictions/generate",
        headers=auth_headers(token),
        json={"project_id": pid},
    ).json()
    lat_pred = next(p for p in preds if p["metric"] == "latency_ms")
    assert lat_pred["status"] == "ok"
    assert lat_pred["forecast_value"] is not None
    assert lat_pred["backtest_mae"] is not None

    # What-If Simulation
    wif = client.post(
        "/api/v1/intelligence/what-if",
        headers=auth_headers(token),
        json={"project_id": pid, "traffic_multiplier": 2.0, "target_model": "gemini-3.1-flash-lite"},
    ).json()
    assert wif["simulated"] is True
    assert wif["projected"]["projected_monthly_traces"] == 360

    # Reliability Index & Agent Map
    rel = client.get(f"/api/v1/intelligence/reliability-index?project_id={pid}", headers=auth_headers(token)).json()
    assert rel["scoring_version"] == "v1.0"
    assert rel["agents"][0]["agent_name"] == "billing-bot"

    amap = client.get(f"/api/v1/intelligence/agent-map?project_id={pid}", headers=auth_headers(token)).json()
    assert len(amap["nodes"]) >= 2
    assert len(amap["edges"]) >= 1

    # Causal Change Ledger
    ch = client.post(
        "/api/v1/intelligence/changes",
        headers=auth_headers(token),
        json={
            "project_id": pid,
            "agent_name": "billing-bot",
            "change_type": "release",
            "title": "Switched to billing v2",
            "version_ref": "2.0.0",
            "occurred_at": (now - timedelta(hours=3)).isoformat(),
        },
    ).json()
    assert "disclaimer" in ch["correlation"]

    # Debugging Copilot (works cleanly with or without GEMINI_API_KEY)
    cp = client.post(
        "/api/v1/intelligence/copilot",
        headers=auth_headers(token),
        json={"question": "Why did billing-bot fail?", "trace_id": fail_trace_id},
    ).json()
    assert len(cp["confirmed_facts"]) >= 1
    assert len(cp["citations"]) >= 1

    # Failure-to-Fix Automation + human approval
    wf = client.post(
        "/api/v1/intelligence/remediations",
        headers=auth_headers(token),
        json={"trace_id": fail_trace_id},
    ).json()
    assert wf["status"] == "awaiting_approval"
    dec = client.post(
        f"/api/v1/intelligence/remediations/{wf['id']}/decision",
        headers=auth_headers(token),
        json={"decision": "approve"},
    ).json()
    assert dec["status"] == "approved"

    # Annotation
    ann = client.post(
        f"/api/v1/traces/{fail_trace_id}/annotations",
        headers=auth_headers(token),
        json={"comment": "Confirmed timeout on staging ledger.", "investigation_status": "resolved"},
    )
    assert ann.status_code == 201
