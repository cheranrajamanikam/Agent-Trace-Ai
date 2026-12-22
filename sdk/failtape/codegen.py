from __future__ import annotations

import re

from failtape.tape import Tape


def _safe_identifier(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "_", name.strip().lower()).strip("_")
    return cleaned or "agent_case"


def generate_pytest_code(
    tape: Tape,
    *,
    tape_filename: str | None = None,
    test_name: str | None = None,
    target_module: str = "my_agent",
    target_callable: str = "run_agent",
    expect_no_error: bool = True,
) -> str:
    """Generate a standalone runnable pytest file paired with a recorded .tape.json fixture."""
    slug = _safe_identifier(test_name or tape.agent_name)
    fn_name = slug if slug.startswith("test_") else f"test_failtape_{slug}"
    fixture_name = tape_filename or f"{slug}.tape.json"

    assertion_block = (
        '    assert result.passed, f"Offline rerun diverged: {result.error_message}\\n{result.diff}"\n'
        '    assert result.error is None, f"Agent raised unexpectedly: {result.error}"'
        if expect_no_error
        else "    assert result is not None"
    )

    return f'''"""Auto-generated FailTape offline regression test.

Source tape ID: {tape.tape_id}
Agent: {tape.agent_name}
Original status: {tape.status}
Original error: {tape.error_type or "none"}

Run offline (network blocked automatically):
    pytest {fn_name}.py
"""
from __future__ import annotations

from pathlib import Path

from failtape.rerun import rerun_with_tape
from failtape.tape import Tape

# Replace with your actual agent entrypoint:
# from {target_module} import {target_callable}


def {target_callable}(input_data, player):
    """Replace this stub with your real agent callable wired to `player.call(...)`."""
    raise NotImplementedError(
        "Wire {target_module}.{target_callable}(input_data, player) to verify current code."
    )


def {fn_name}() -> None:
    tape_path = Path(__file__).parent / "{fixture_name}"
    tape = Tape.load(tape_path)

    result = rerun_with_tape(
        lambda player: {target_callable}(tape.input_data, player),
        tape,
        strict_args=True,
        block_network=True,
    )

{assertion_block}
'''
