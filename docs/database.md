# Database Schema Documentation

AgentTrace AI uses **SQLAlchemy 2.0** with **Alembic** migrations compatible with both **SQLite** (local dev default via `render_as_batch=True`) and **PostgreSQL 16** (Docker Compose / production).

## Migrations
- `0001_initial_schema`: Users, Workspaces, WorkspaceMembers, Projects, APIKeys, Traces, Spans, ReplayRecords, RegressionTests, RegressionRuns, Evaluations, EvaluationRuns.
- `0002_release2_release3`: Organizations, CustomRoles, WorkspaceInvitations, AuditLogs, Agents, AgentVersions, DomainEvents (transactional outbox), Annotations, TraceTranslations, Predictions, ReleaseChanges, RemediationWorkflows, Plugins, Integrations, AlertRules, AlertEvents, plus extended `traces` (`idempotency_key`, `agent_name`, `agent_version`, `session_id`, `estimated_cost_usd`, `detected_language`), `api_keys` (`scopes`), `users` (`preferred_language`), and `workspaces` (`organization_id`).

Run migrations safely anytime:
```powershell
cd backend
.\.venv\Scripts\alembic.exe upgrade head
```
