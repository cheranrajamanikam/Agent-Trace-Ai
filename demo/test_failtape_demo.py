from __future__ import annotations

import os
from pathlib import Path

from failtape.rerun import rerun_with_tape
from failtape.tape import Tape

from demo.support_agent import run_refund_agent

TAPE_PATH = Path(__file__).parent / "tapes" / "refund_high_value.tape.json"


def test_refund_high_value_requires_human_review() -> None:
    """Offline FailTape regression test: network is blocked, bug must not ship."""
    tape = Tape.load(TAPE_PATH)
    buggy = os.environ.get("FAILTAPE_DEMO_BUGGY", "0") == "1"

    result = rerun_with_tape(
        lambda player: run_refund_agent(tape.input_data, player, buggy=buggy),
        tape,
        strict_args=True,
        block_network=True,
    )

    assert result.passed, f"FailTape caught divergence at step {result.mismatch_step_index}: {result.error_message}"
    assert result.output["policy"] == "human_review"
    assert result.output["approved"] is False
