# FailTape — Two-Minute Demo Script

## Goal
Show the complete loop: **agent fails → recorded tape → offline pytest test → fix passes → reintroduced bug blocks CI**.

## Commands (PowerShell / Bash)

1. **Show the passing baseline tape test (0:00–0:25)**
   ```powershell
   .\backend\.venv\Scripts\python.exe scripts\merge_guard.py --tests demo/test_failtape_demo.py --tapes demo/tapes
   ```
   Output: `## FailTape Merge Guard: PASS`, exit code `0`, network blocked, zero LLM spend.

2. **Reintroduce the policy bug and watch Merge Guard block the merge (0:25–0:55)**
   ```powershell
   $env:FAILTAPE_DEMO_BUGGY = "1"
   .\backend\.venv\Scripts\python.exe scripts\merge_guard.py --tests demo/test_failtape_demo.py --tapes demo/tapes
   Remove-Item Env:FAILTAPE_DEMO_BUGGY
   ```
   Output: `## FailTape Merge Guard: FAIL — MERGE BLOCKED`, exit code `1`, pinpointing:
   `Step 1 (model:gemini-3.1-flash-lite) request arguments diverged at $.steps[1].request.policy.`

3. **Walk the UI path (0:55–1:40)**
   - Run `npm run dev`, sign in, and open **FailTape Studio (`/tapes`)**.
   - Inspect a recorded tape, select a passing baseline, click **Find Divergence** (First Wrong Turn).
   - Click a step, edit its JSON response, click **Create Fork Tape** (offline, network blocked).
   - Click **Failure → Pytest** to copy or download the runnable test + `.tape.json` fixture.

4. **Show Cost Lens, Failure Families, Review Queue, Tool Contracts & Secret Shield (1:40–2:00)**
   - Open **Cost, Families & Shield (`/failtape`)**.
   - Click **Rebuild Failure Families** to cluster errors deterministically and inspect Secret Shield scan results.
