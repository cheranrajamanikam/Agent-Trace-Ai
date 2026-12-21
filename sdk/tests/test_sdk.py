from __future__ import annotations

import json
import time

import pytest
from agenttrace import AgentTrace, redact_data


def test_nested_spans_and_duration_measurement() -> None:
    captured: list[dict] = []

    def fake_transport(url: str, headers: dict, body: bytes, timeout: float) -> dict:
        assert url == "http://test.local/api/v1/traces/ingest"
        assert headers["X-API-Key"] == "at_live_testkey"
        assert timeout == 3.5
        captured.append(json.loads(body.decode("utf-8")))
        return {"trace_id": "srv-trace-1"}

    client = AgentTrace(
        api_key="at_live_testkey",
        endpoint="http://test.local",
        timeout=3.5,
        transport=fake_transport,
    )

    with client.trace("parent-agent", input={"question": "hi"}, tags=["unit"]) as trace:
        with trace.span("outer", span_type="agent") as outer:
            time.sleep(0.01)
            with trace.span("inner-tool", span_type="tool", tool_name="calc") as inner:
                time.sleep(0.01)
                inner.set_output({"result": 42})
            outer.set_output({"ok": True})
        trace.set_output({"answer": "42"})

    assert trace.trace_id == "srv-trace-1"
    assert len(captured) == 1
    payload = captured[0]
    assert payload["name"] == "parent-agent"
    assert payload["status"] == "success"
    assert payload["duration_ms"] >= 15.0
    assert len(payload["spans"]) == 2
    s_outer, s_inner = payload["spans"]
    assert s_outer["parent_span_id"] is None
    assert s_inner["parent_span_id"] == s_outer["id"]
    assert s_inner["tool_name"] == "calc"
    assert s_inner["output_data"] == {"result": 42}


def test_exception_capture_and_reraise() -> None:
    captured: list[dict] = []

    def fake_transport(_url: str, _headers: dict, body: bytes, _timeout: float) -> dict:
        captured.append(json.loads(body.decode("utf-8")))
        return {"trace_id": "srv-err-1"}

    client = AgentTrace(api_key="at_live_k", transport=fake_transport)

    with pytest.raises(TimeoutError, match="boom"), client.trace("err-agent"):
        raise TimeoutError("boom")

    assert len(captured) == 1
    payload = captured[0]
    assert payload["status"] == "timeout"
    assert payload["error_type"] == "TimeoutError"
    assert "boom" in payload["error_message"]
    assert payload["error_traceback"] is not None


def test_span_exception_propagates_to_trace() -> None:
    captured: list[dict] = []

    def fake_transport(_url: str, _headers: dict, body: bytes, _timeout: float) -> dict:
        captured.append(json.loads(body.decode("utf-8")))
        return {"trace_id": "srv-err-2"}

    client = AgentTrace(api_key="at_live_k", transport=fake_transport)

    with (
        pytest.raises(ValueError, match="bad payload"),
        client.trace("agent-x") as trace,
        trace.span("validate-step", span_type="tool", tool_name="validator"),
    ):
        raise ValueError("bad payload")

    payload = captured[0]
    assert payload["status"] == "error"
    assert payload["error_type"] == "ValueError"
    assert payload["spans"][0]["status"] == "error"
    assert payload["spans"][0]["error_type"] == "ValueError"


def test_client_side_redaction() -> None:
    raw = {
        "api_key": "secret-123",
        "nested": {
            "password": "hunter2",
            "custom_token": "abc",
            "note": "Authorization: Bearer super_secret_token_999999",
            "safe": "hello",
        },
        "items": ["sk-1234567890abcdef"],
    }
    cleaned = redact_data(raw, extra_keys=["custom_token"])
    assert cleaned["api_key"] == "[REDACTED]"
    assert cleaned["nested"]["password"] == "[REDACTED]"
    assert cleaned["nested"]["custom_token"] == "[REDACTED]"
    assert "[REDACTED]" in cleaned["nested"]["note"]
    assert cleaned["nested"]["safe"] == "hello"
    assert cleaned["items"][0] == "[REDACTED]"


def test_graceful_failure_handling_on_transport_error() -> None:
    seen_errors: list[Exception] = []

    def broken_transport(_url: str, _headers: dict, _body: bytes, _timeout: float) -> dict:
        raise ConnectionError("network down")

    client = AgentTrace(
        api_key="at_live_k",
        fail_silently=True,
        on_error=seen_errors.append,
        transport=broken_transport,
    )

    with client.trace("resilient-agent") as trace:
        trace.set_output("ok")

    assert trace.trace_id is None
    assert len(seen_errors) == 1
    assert isinstance(seen_errors[0], ConnectionError)


def test_retry_backoff_and_async_bounded_batching() -> None:
    attempts = {"n": 0}
    batches: list[list[dict]] = []

    def flaky_transport(url: str, _headers: dict, body: bytes, _timeout: float) -> dict:
        attempts["n"] += 1
        if attempts["n"] == 1:
            raise ConnectionError("transient blip")
        parsed = json.loads(body.decode("utf-8"))
        if url.endswith("/batch"):
            batches.append(parsed)
        return {"ingested": len(parsed) if isinstance(parsed, list) else 1}

    client = AgentTrace(
        api_key="at_live_batch",
        async_mode=True,
        batch_size=2,
        max_queue_size=2,
        max_retries=2,
        retry_backoff_seconds=0.01,
        transport=flaky_transport,
    )
    for i in range(2):
        with client.trace(f"agent-{i}", agent_name="multi-agent", agent_version="2.0.0") as tr:
            tr.set_output({"idx": i})
    client.flush(timeout=2.0)
    client.close()

    assert client.stats["sent_count"] == 2
    assert client.stats["retry_count"] >= 1
    assert sum(len(b) for b in batches) == 2


def test_bounded_queue_drops_when_full() -> None:
    import threading

    gate = threading.Event()

    def slow_transport(_url: str, _headers: dict, _body: bytes, _timeout: float) -> dict:
        gate.wait(timeout=1.5)
        return {}

    client = AgentTrace(
        api_key="at_live_drop",
        async_mode=True,
        max_queue_size=1,
        max_retries=0,
        transport=slow_transport,
    )
    for i in range(6):
        with client.trace(f"flood-{i}"):
            pass
    gate.set()
    client.close()
    assert client.stats["dropped_count"] >= 1


def test_langchain_callback_adapter() -> None:
    from agenttrace.adapters.langchain import AgentTraceLangChainCallback

    captured: list[dict] = []

    def fake_transport(_url: str, _headers: dict, body: bytes, _timeout: float) -> dict:
        captured.append(json.loads(body.decode("utf-8")))
        return {"trace_id": "lc-1"}

    client = AgentTrace(api_key="at_live_lc", transport=fake_transport)
    cb = AgentTraceLangChainCallback(client)
    cb.on_chain_start({"name": "support-chain"}, {"q": "hello"}, run_id="r1")
    cb.on_tool_start({"name": "search_tool"}, "hello", run_id="t1", parent_run_id="r1")
    cb.on_tool_end({"hits": 2}, run_id="t1")
    cb.on_chain_end({"answer": "world"}, run_id="r1")

    assert len(captured) == 1
    assert captured[0]["name"] == "support-chain"
    assert captured[0]["spans"][0]["tool_name"] == "search_tool"

