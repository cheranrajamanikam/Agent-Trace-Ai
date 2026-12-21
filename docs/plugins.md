# Plugin Development Guide

AgentTrace plugins implement `AgentTracePlugin` in `backend/app/plugins/sdk.py`.

## Built-in Verified Plugins
- `agenttrace.pii-email-scrubber`: Redacts email addresses inside inputs, outputs, and error messages before DB storage.
- `agenttrace.latency-budget-evaluator`: Automatically tags traces exceeding `budget_ms` with `slow-budget-exceeded`.
- `agenttrace.otel-otlp`: OpenTelemetry OTLP/JSON HTTP adapter health entry.

## Lifecycle & Isolation
Plugins declare a `PluginManifest` (`plugin_id`, `name`, `version`, `compatibility`, `permissions`, `config_schema`, `tested_status`).
Execution errors inside `on_trace_before_save` are caught per plugin, recorded on `health_status` / `last_error`, and never drop incoming traces.
