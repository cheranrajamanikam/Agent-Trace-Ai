# ADR 002 — Honest Record-and-Replay Design & Side-Effect Blocking

- **Status:** Accepted
- **Date:** 2026-12-23

## Context
The previous AgentTrace AI `replay_service.py` and `regression_service.py` operated only on stored JSON spans and DB rules — they did **not** execute current Python agent code. Claiming otherwise would mislead developers.

## Decision
FailTape introduces a real **Tape Recorder & Offline Rerun** engine (`sdk/failtape/tape.py`, `sdk/failtape/rerun.py`):
- **Record:** Every model/tool request and response is captured in canonical, secret-redacted JSON (`schema_version: "1.0"`).
- **Offline Rerun:** Current Python agent code runs against `TapePlayer` inside a context-scoped network blocker (`socket.socket.connect`, `socket.create_connection`, `urllib.request.urlopen` raise `SideEffectBlockedError`). Unexpected calls, missing steps, or argument mismatches fail loudly with `TapeMismatchError` and a structural diff.
- **Fork Point:** Developers may override a step response offline. Live calls after a fork step strictly require `allow_live_after_fork=True` AND an explicit `fork_step_index`.
- **Legacy Replay Studio Modes Preserved:** Recorded Reconstruction, Simulated Execution, and Webhook Live Re-execution remain explicitly differentiated with honesty notices.

## Consequences
- Reintroduced bugs block Merge Guard CI deterministically at zero model cost.
- Developers must wire external I/O through `player.call(...)` or `wrap_model_call`/`wrap_tool_call` adapters.
- Pure filesystem/subprocess side effects outside Python sockets are not sandboxed at the OS kernel level; see remaining risks.
