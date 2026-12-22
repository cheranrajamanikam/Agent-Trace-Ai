from __future__ import annotations

from pathlib import Path
from typing import Any

from failtape.rerun import TapePlayer, block_network_access
from failtape.tape import Tape, TapeRecorder


def pytest_addoption(parser: Any) -> None:
    group = parser.getgroup("failtape", "FailTape offline agent replay testing")
    group.addoption(
        "--failtape-record",
        action="store_true",
        default=False,
        help="Record model/tool calls into .tape.json fixtures instead of replaying.",
    )
    group.addoption(
        "--failtape-verify",
        action="store_true",
        default=False,
        help="Verify tests against recorded FailTape fixtures with network blocked.",
    )
    group.addoption(
        "--failtape-dir",
        action="store",
        default="tapes",
        help="Directory holding FailTape .tape.json fixtures.",
    )


def pytest_configure(config: Any) -> None:
    config.addinivalue_line(
        "markers",
        "failtape(name): bind a test function to a recorded FailTape offline fixture.",
    )


def create_tape_fixture(request: Any) -> Any:
    """Fixture helper providing a TapeRecorder (--failtape-record) or offline TapePlayer."""
    import pytest  # type: ignore[import-not-found]

    record_mode = bool(request.config.getoption("--failtape-record"))
    tape_dir = Path(str(request.config.getoption("--failtape-dir")))
    marker = request.node.get_closest_marker("failtape")
    name = (marker.args[0] if marker and marker.args else request.node.name).replace("/", "_")
    tape_path = tape_dir / f"{name}.tape.json"

    if record_mode:
        recorder = TapeRecorder(name)
        yield recorder
        recorder.finish()
        recorder.tape.save(tape_path)
        return

    if not tape_path.exists():
        pytest.fail(
            f"FailTape fixture not found: {tape_path}. Re-run with --failtape-record to capture it."
        )
    tape = Tape.load(tape_path)
    player = TapePlayer(tape, strict_args=True, require_all_steps=True)
    with block_network_access():
        yield player
    player.verify_complete()


def failtape_tape_fixture(request: Any) -> Any:
    yield from create_tape_fixture(request)


# Register fixture cleanly when pytest imports this plugin module
try:
    import pytest as _pytest  # type: ignore[import-not-found]

    @_pytest.fixture
    def failtape_player(request: Any) -> Any:
        yield from create_tape_fixture(request)
except ImportError:
    pass
