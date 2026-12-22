from __future__ import annotations

import json
import urllib.request
from pathlib import Path

import agenttrace
import pytest
from failtape import (
    Budget,
    BudgetExceededError,
    FailTape,
    SideEffectBlockedError,
    Tape,
    TapeRecorder,
    ToolContractRegistry,
    ToolContractViolation,
    find_first_wrong_turn,
    generate_pytest_code,
    rerun_with_tape,
)
from failtape.adapters import FailTapeLangGraphAdapter, wrap_model_call, wrap_tool_call
from failtape.mcp_server import FailTapeMCPBridge


def _sample_agent(ticket: dict, player, *, buggy: bool = False):
    customer = player.call("tool", "lookup_customer", {"customer_id": ticket["customer_id"]})
    if buggy:
        # Bug: forgets to check customer tier before auto-approving large refund
        decision = player.call(
            "model",
            "gemini-3.1-flash-lite",
            {"prompt": f"Approve refund for {ticket['amount']}"},
        )
    else:
        decision = player.call(
            "model",
            "gemini-3.1-flash-lite",
            {"prompt": f"Review refund {ticket['amount']} for tier={customer['tier']}"},
        )
    return {"tier": customer["tier"], "decision": decision["reply"]}


def test_tape_recorder_and_redaction(tmp_path: Path) -> None:
    rec = TapeRecorder("support-agent", input={"customer_id": "c-1", "api_key": "ft_live_supersecret1234567890"})
    res = rec.call(
        "tool",
        "lookup_customer",
        {"customer_id": "c-1", "authorization": "Bearer sk-1234567890abcdef"},
        lambda: {"tier": "pro", "secret": "should-be-redacted"},
        tokens_in=10,
        tokens_out=5,
        cost_usd=0.0001,
    )
    assert res["tier"] == "pro"
    tape = rec.finish(output={"ok": True}, status="success")
    saved = tape.save(tmp_path / "run.tape.json")
    raw = saved.read_text(encoding="utf-8")
    assert "supersecret" not in raw
    assert "should-be-redacted" not in raw
    assert "sk-1234567890abcdef" not in raw
    loaded = Tape.load(saved)
    assert loaded.agent_name == "support-agent"
    assert len(loaded.steps) == 1
    assert loaded.steps[0].name == "lookup_customer"


def test_offline_rerun_passes_and_catches_divergence_with_diff() -> None:
    rec = TapeRecorder("support-agent", input={"customer_id": "c-1", "amount": 500})
    out = _sample_agent({"customer_id": "c-1", "amount": 500}, _DirectPlayer(rec), buggy=False)
    tape = rec.finish(output=out, status="success")

    # 1. Passing rerun with identical code
    ok = rerun_with_tape(
        lambda player: _sample_agent({"customer_id": "c-1", "amount": 500}, player, buggy=False),
        tape,
        strict_args=True,
        block_network=True,
    )
    assert ok.passed is True
    assert ok.steps_replayed == 2
    assert ok.steps_live == 0

    # 2. Reintroduced bug changes model prompt -> fails loudly with diff!
    bad = rerun_with_tape(
        lambda player: _sample_agent({"customer_id": "c-1", "amount": 500}, player, buggy=True),
        tape,
        strict_args=True,
        block_network=True,
    )
    assert bad.passed is False
    assert bad.error_type == "TapeMismatchError"
    assert bad.mismatch_step_index == 1
    assert len(bad.diff) >= 1


def test_offline_rerun_blocks_outbound_network() -> None:
    rec = TapeRecorder("net-agent", input={})
    tape = rec.finish(output={})

    def _leaky_agent(_player):
        return urllib.request.urlopen("https://example.com")

    result = rerun_with_tape(_leaky_agent, tape, block_network=True)
    assert result.passed is False
    assert result.error_type == "SideEffectBlockedError"
    assert isinstance(result.error, SideEffectBlockedError)


def test_fork_point_offline_override_and_live_consent() -> None:
    rec = TapeRecorder("fork-agent", input={"customer_id": "c-1"})
    rec.record_step("tool", "lookup_customer", {"id": "c-1"}, {"tier": "free"})
    rec.record_step("model", "classify", {"tier": "free"}, {"allow_refund": False})
    tape = rec.finish(output={"allow_refund": False})

    # Offline fork override at step 0 changes downstream request cleanly
    forked = rerun_with_tape(
        lambda player: {
            "customer": player.call("tool", "lookup_customer", {"id": "c-1"}),
            "model": player.call("model", "classify", {"tier": "enterprise"}),
        },
        tape,
        strict_args=False,
        fork_step_index=0,
        fork_override_response={"tier": "enterprise"},
        has_fork_override=True,
        allow_live_after_fork=False,
    )
    assert forked.passed is True
    assert forked.executed_steps[0]["source"] == "fork_override"
    assert forked.executed_steps[1]["source"] == "tape"

    # Explicit live consent allows live_fn after fork point
    live_called = {"count": 0}

    def _live_model():
        live_called["count"] += 1
        return {"allow_refund": True}

    forked_live = rerun_with_tape(
        lambda player: {
            "c": player.call("tool", "lookup_customer", {"id": "c-1"}),
            "m": player.call("model", "classify", {"tier": "enterprise"}, live_fn=_live_model),
        },
        tape,
        fork_step_index=0,
        fork_override_response={"tier": "enterprise"},
        has_fork_override=True,
        allow_live_after_fork=True,
    )
    assert forked_live.passed is True
    assert forked_live.steps_live == 1
    assert live_called["count"] == 1
    assert forked_live.output["m"]["allow_refund"] is True

    # Live without fork_step_index is rejected
    with pytest.raises(ValueError, match="fork_step_index"):
        rerun_with_tape(lambda p: None, tape, allow_live_after_fork=True)


def test_first_wrong_turn_and_codegen(tmp_path: Path) -> None:
    good = [
        {"kind": "tool", "name": "lookup_customer", "request": {"id": "1"}, "response": {"tier": "pro"}},
        {"kind": "model", "name": "decide", "request": {"tier": "pro"}, "response": {"action": "approve"}},
    ]
    bad = [
        {"kind": "tool", "name": "lookup_customer", "request": {"id": "1"}, "response": {"tier": "pro"}},
        {"kind": "model", "name": "decide", "request": {"tier": "unknown"}, "response": {"action": "deny"}},
    ]
    fwt = find_first_wrong_turn(good, bad)
    assert fwt["found"] is True
    assert fwt["step_index"] == 1
    assert fwt["divergence_kind"] == "request_mismatch"

    tape = Tape(agent_name="Refund Bot", input_data={"id": "1"}, status="error", error_type="ValueError")
    code = generate_pytest_code(tape, tape_filename="refund.tape.json")
    assert "def test_failtape_refund_bot()" in code
    assert "rerun_with_tape" in code
    assert "block_network=True" in code
    compile(code, str(tmp_path / "test_refund.py"), "exec")


def test_loop_breaker_and_tool_contracts() -> None:
    budget = Budget(max_steps=5, max_repeated_calls=2, max_cost_usd=0.05)
    budget.check_step("tool", "search", {"q": "a"}, cost_usd=0.01)
    budget.check_step("tool", "search", {"q": "a"}, cost_usd=0.01)
    with pytest.raises(BudgetExceededError, match="max_repeated_calls"):
        budget.check_step("tool", "search", {"q": "a"}, cost_usd=0.01)

    registry = ToolContractRegistry()
    registry.register(
        "refund_api",
        input_schema={
            "type": "object",
            "required": ["amount", "currency"],
            "properties": {
                "amount": {"type": "number", "minimum": 1},
                "currency": {"type": "string", "enum": ["USD", "EUR"]},
            },
        },
        output_schema={
            "type": "object",
            "required": ["status"],
            "properties": {"status": {"type": "string"}},
        },
    )
    assert registry.check_input("refund_api", {"amount": 25, "currency": "USD"}) == []
    with pytest.raises(ToolContractViolation):
        registry.check_input("refund_api", {"amount": -5, "currency": "USD"})


def test_auto_capture_wrappers_and_langgraph_adapter() -> None:
    rec = TapeRecorder("wrapped-agent", input={"q": "hi"})
    model = wrap_model_call("gemini", lambda req: {"text": f"echo:{req['q']}"}, recorder=rec)
    tool = wrap_tool_call("db", lambda req: {"row": req["id"]}, recorder=rec)
    assert tool({"id": 7})["row"] == 7
    assert model({"q": "hi"})["text"] == "echo:hi"
    tape = rec.finish(output="done")
    assert len(tape.steps) == 2

    # Offline rerun via contextvars active player works seamlessly with wrapped calls!
    res = rerun_with_tape(lambda _p: (tool({"id": 7}), model({"q": "hi"})), tape)
    assert res.passed is True
    assert res.output == ({"row": 7}, {"text": "echo:hi"})

    class _FakeGraph:
        def stream(self, state):
            yield {"fetch": {"docs": 2}}
            yield {"answer": {"reply": "ok"}}

    adapter = FailTapeLangGraphAdapter("lg-demo")
    final_state, lg_tape = adapter.invoke(_FakeGraph(), {"q": "status"})
    assert final_state["reply"] == "ok"
    assert len(lg_tape.steps) == 2


def test_mcp_bridge_and_agenttrace_backcompat_shim() -> None:
    bridge = FailTapeMCPBridge("http://127.0.0.1:8000", "tok")
    init = bridge.handle_rpc({"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert init["result"]["serverInfo"]["name"] == "failtape-bridge"
    tools = bridge.handle_rpc({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    names = [t["name"] for t in tools["result"]["tools"]]
    assert "list_failed_traces" in names
    assert "first_wrong_turn" in names
    assert "scan_secret_shield" in names

    # Backwards compatibility: agenttrace.AgentTrace IS FailTape
    assert agenttrace.AgentTrace is FailTape
    assert agenttrace.Tape is Tape
    client = agenttrace.AgentTrace("ft_live_dummy", transport=lambda *a: {"trace_id": "t1"})
    with client.trace("compat") as tr:
        assert tr.name == "compat"
    assert tr.trace_id == "t1"
    assert json.dumps(tr.to_payload())


class _DirectPlayer:
    """Helper recording player for tests."""

    def __init__(self, rec: TapeRecorder) -> None:
        self.rec = rec

    def call(self, kind: str, name: str, request: dict) -> dict:
        if kind == "tool":
            return self.rec.call(kind, name, request, lambda: {"tier": "pro"})
        return self.rec.call(
            kind,
            name,
            request,
            lambda: {"reply": "needs_review" if "tier=pro" in request["prompt"] else "approved"},
            tokens_in=20,
            tokens_out=10,
            cost_usd=0.0002,
        )
