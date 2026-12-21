import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, BookOpen, Terminal } from 'lucide-react';
import { API_BASE_URL } from '../services/api';
import { useApp } from '../contexts/AppContext';
import { JsonBlock } from '../components/ui/JsonBlock';
import { PageHeader } from '../components/ui/States';

const PYTHON_INSTALL = `pip install -e sdk`;

const PYTHON_SNIPPET = `from agenttrace import AgentTrace

client = AgentTrace(
    api_key="at_live_YOUR_PROJECT_KEY",
    endpoint="${API_BASE_URL}",
    timeout=5.0,
    redaction_keys=["internal_billing_pin"],
)

with client.trace("customer-support-agent", input={"ticket_id": "TCK-4821"}) as trace:
    with trace.span("retrieve-customer", span_type="tool", tool_name="customer_db") as s1:
        s1.set_output({"tier": "pro"})

    with trace.span("generate-response", span_type="llm", model="gemini-2.5-flash") as s2:
        s2.set_output({"reply": "Refund approved."}).set_tokens(tokens_in=142, tokens_out=28)

    trace.set_output({"resolution": "refund_approved"})`;

const ENDPOINTS = [
  ['GET', '/api/v1/health', 'Health check, DB connectivity, and optional Gemini status'],
  ['POST', '/api/v1/traces/ingest', 'Ingest trace with nested spans (X-API-Key or Bearer JWT)'],
  ['POST', '/api/v1/traces/ingest/otlp', 'Convert OpenTelemetry OTLP/JSON resourceSpans'],
  ['GET', '/api/v1/traces', 'Search, filter, sort, and paginate recorded traces'],
  ['POST', '/api/v1/traces/{id}/analyze', 'Deterministic 7-rule analysis + optional Gemini summary'],
  ['POST', '/api/v1/traces/{id}/replay', 'Recorded reconstruction, simulation, or live webhook'],
  ['POST', '/api/v1/traces/diff', 'Compare two stored traces span-by-span'],
  ['POST', '/api/v1/regressions/from-trace/{id}', 'Create deterministic regression assertions from a trace'],
  ['POST', '/api/v1/evaluations/{id}/run', 'Run weighted deterministic evaluation criteria'],
  ['GET', '/api/v1/live/stream', 'Workspace-scoped Server-Sent Events (SSE) live feed'],
];

export const DocsPage: React.FC = () => {
  const { user } = useApp();

  return (
    <div className={user ? '' : 'min-h-screen bg-canvas px-5 py-10'}>
      <div className={user ? '' : 'mx-auto max-w-4xl'}>
        {!user && (
          <div className="mb-8 flex items-center justify-between">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </Link>
            <Link to="/auth" className="btn-primary text-xs">
              Open Dashboard
            </Link>
          </div>
        )}

        <PageHeader
          eyebrow="Developers"
          title="SDK & API Documentation"
          subtitle="Instrument Python agents in minutes or send standard OpenTelemetry OTLP/JSON traces directly to the FastAPI backend."
          actions={
            <a
              href={`${API_BASE_URL}/docs`}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary text-xs"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Interactive Swagger UI
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          }
        />

        <div className="space-y-6">
          <div className="panel space-y-4 p-6">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">1. Local Windows Quickstart</h2>
            </div>
            <JsonBlock title="PowerShell (Project Root)" data="npm run dev" maxHeight="max-h-24" />
            <p className="text-xs leading-relaxed text-ink-secondary">
              Starts FastAPI on <code>{API_BASE_URL}</code>, applies SQLite/PostgreSQL Alembic
              migrations automatically, and launches the React interface on{' '}
              <code>http://127.0.0.1:5173</code>.
            </p>
          </div>

          <div className="panel space-y-4 p-6">
            <h2 className="text-sm font-semibold text-ink">2. Python SDK Installation &amp; Usage</h2>
            <JsonBlock title="Install Editable SDK" data={PYTHON_INSTALL} maxHeight="max-h-20" />
            <JsonBlock title="Instrument Your Agent" data={PYTHON_SNIPPET} maxHeight="max-h-96" dark />
          </div>

          <div className="panel overflow-hidden">
            <div className="border-b border-line px-6 py-4">
              <h2 className="text-sm font-semibold text-ink">3. Core REST &amp; SSE Endpoints</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-elevated text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-6 py-2.5 font-medium">Method</th>
                    <th className="px-3 py-2.5 font-medium">Path</th>
                    <th className="px-6 py-2.5 font-medium">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {ENDPOINTS.map(([method, path, desc]) => (
                    <tr key={path} className="hover:bg-elevated/50">
                      <td className="px-6 py-3 font-mono-num">
                        <span className="rounded-md border border-emerald-600/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-accent">
                          {method}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono-num text-ink">{path}</td>
                      <td className="px-6 py-3 text-ink-secondary">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
