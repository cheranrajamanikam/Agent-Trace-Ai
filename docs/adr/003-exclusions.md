# ADR 003 — Intentional Architecture Exclusions

- **Status:** Accepted
- **Date:** 2026-12-23

## Context
Scope creep into enterprise infrastructure slows reliability work and increases operational burden for local-first developer teams.

## Decision
FailTape runs as a **single modular monolith** (FastAPI + SQLAlchemy 2 + Alembic + React/TypeScript + zero-dep Python & TypeScript SDKs) with a persistent `background_jobs` table (SQLite locally; PostgreSQL `FOR UPDATE SKIP LOCKED` + `LISTEN/NOTIFY` for multi-worker deployments).

We intentionally **exclude**:
- Microservices and service meshes
- Kafka, ClickHouse, and Kubernetes manifests
- Redis (until PostgreSQL `LISTEN/NOTIFY` is proven insufficient)
- Billing / metering / subscription flows
- Enterprise SSO / SAML / SCIM
- Prompt playground / interactive prompt IDE

## Consequences
- Single-command local startup (`npm run dev`) with SQLite, and clean single-compose PostgreSQL deployment.
- Every core failure-to-test workflow stays fast, auditable, and easy to self-host.
