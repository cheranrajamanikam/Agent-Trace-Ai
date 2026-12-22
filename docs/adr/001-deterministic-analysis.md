# ADR 001 — Deterministic Failure Analysis First

- **Status:** Accepted
- **Date:** 2026-12-23

## Context
Many observability products delegate failure analysis entirely to an LLM call. When an LLM API key is missing, rate-limited, or expensive, developers lose debugging capabilities — and probabilistic explanations often conflate hypotheses with confirmed facts.

## Decision
FailTape runs a **deterministic, offline rule engine** (`backend/app/analysis/deterministic.py`, `family_service.py`, `divergence_service.py`, `secret_shield.py`) for every trace and tape. Findings distinguish:
1. **Measured facts** (exception type, failing tool, latency delta, exact step mismatch diff, secret regex hit).
2. **Inferred hypotheses** (possible root-cause explanation, clearly labeled as not confirmed).
3. **Optional AI-assisted commentary** (Google Gemini via `AIProvider` abstraction), never required for core workflows.

## Consequences
- Zero external API dependency for core debugging, clustering, diffs, and CI gates.
- Consistent, reproducible results across repeated runs.
- Lower precision on nuanced semantic errors compared to human review or optional Gemini commentary, mitigated by the **Review Queue** and **Failure → Test** workflow.
