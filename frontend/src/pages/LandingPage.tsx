import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Github,
  Plus,
  Minus,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { BrandLogo } from '../components/ui/BrandLogo';
import { LandingNavbar } from '../components/landing/LandingNavbar';
import { HeroVisualization } from '../components/landing/HeroVisualization';
import { CapabilitiesSection } from '../components/landing/CapabilitiesSection';
import { ProductShowcase } from '../components/landing/ProductShowcase';

const GITHUB_URL = 'https://github.com/cheranrajamanikam/Agent-Trace-Ai';

const SDK_EXAMPLE = `from agenttrace import AgentTrace

client = AgentTrace(
    api_key="at_live_YOUR_KEY",
    endpoint="http://127.0.0.1:8000",
)

with client.trace("customer-support-agent", input={"ticket": "TCK-4821"}) as trace:
    with trace.span("retrieve-customer", span_type="tool", tool_name="customer_db") as s:
        s.set_output({"tier": "pro"})

    with trace.span("generate-response", span_type="llm", model="gemini-2.5-flash") as s:
        s.set_output({"reply": "Your refund is approved."}).set_tokens(tokens_in=142, tokens_out=28)

    trace.set_output({"resolution": "refund_approved"})`;

const HIGHLIGHTS = [
  {
    index: '01',
    title: 'Deterministic Evidence Over Guesswork',
    body: 'Every failure finding links to a concrete span, status, duration, or repeated call count—explicitly framing possible explanations as hypotheses rather than claiming confirmed root causes.',
    tag: 'Failure Intelligence',
  },
  {
    index: '02',
    title: 'Zero-Dependency Python SDK',
    body: 'Built purely on the Python standard library using contextvars for automatic nested span parenting, perf_counter latency, exception tracebacks, and client-side secret redaction.',
    tag: 'SDK Architecture',
  },
  {
    index: '03',
    title: 'Honest Three-Mode Replay Studio',
    body: 'Recorded Reconstruction never pretends to re-run tools. Simulated Execution applies user mocks safely. Live re-execution requires an explicit webhook and confirmation flag.',
    tag: 'Safety by Design',
  },
  {
    index: '04',
    title: 'Workspace-Isolated & Secret-Redacted',
    body: 'API keys are SHA-256 hashed, passwords use stdlib scrypt with random salts, and sensitive fields (tokens, API keys, custom keys) are scrubbed before storage.',
    tag: 'Security & Privacy',
  },
];

const FAQS = [
  {
    q: 'What is AgentTrace AI?',
    a: 'AgentTrace AI is a local-first AI agent observability, debugging, replay, and reliability platform. It records nested LLM and tool spans, explains failures deterministically, compares executions side-by-side, and turns bugs into regression tests.',
  },
  {
    q: 'How do I instrument my AI agent?',
    a: 'Install the zero-dependency Python SDK from sdk/, create a project API key in Settings & Keys, and wrap your agent run with `with client.trace(...)` and nested `with trace.span(...)` context managers.',
  },
  {
    q: 'Which frameworks and protocols are supported?',
    a: 'AgentTrace natively supports any Python agent via the SDK and standard OpenTelemetry OTLP/JSON payloads at POST /api/v1/traces/ingest/otlp. Native LangChain, LangGraph, and LlamaIndex adapters are planned on the roadmap.',
  },
  {
    q: 'How does trace collection and redaction work?',
    a: 'Traces are redacted client-side in the SDK and server-side in FastAPI before saving to SQLite (local dev default) or PostgreSQL 16. Built-in credential patterns and custom per-project redaction keys are scrubbed automatically.',
  },
  {
    q: 'Can I replay a recorded execution safely?',
    a: 'Yes—with three clearly separated modes: Recorded Reconstruction (read-only DB timeline), Simulated Execution (deterministic overrides without running tools), and Authorized Live Re-execution (requires a configured webhook URL and explicit confirmation).',
  },
  {
    q: 'Does AgentTrace support failure analysis without an LLM key?',
    a: 'Yes. The deterministic 7-rule failure analyzer runs completely offline with zero external API keys, detecting exceptions, tool failures, timeouts, missing outputs, repeated retries, latency outliers, and cascading failures.',
  },
  {
    q: 'Can I use my own AI provider?',
    a: 'Google Gemini is supported via an optional GEMINI_API_KEY in .env using an extensible AIProvider interface. If unconfigured or rate-limited, AgentTrace falls back cleanly to deterministic analysis.',
  },
];

const POSITIONING = [
  { title: 'Understand Execution', desc: 'Nested LLM, tool, retrieval, and agent spans.' },
  { title: 'Investigate Failures', desc: 'Evidence-backed rules for timeouts and loops.' },
  { title: 'Reconstruct Runs', desc: 'Non-live timelines and safe simulation mocks.' },
  { title: 'Improve Reliability', desc: 'Diff v1 vs v2 and lock fixes in regressions.' },
];

export const LandingPage: React.FC = () => {
  const { user } = useApp();
  const [copied, setCopied] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [openFaq, setOpenFaq] = useState<number>(0);

  const handleCopy = () => {
    void navigator.clipboard.writeText(SDK_EXAMPLE);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const activeHighlight = HIGHLIGHTS[highlightIdx];

  return (
    <div data-theme="light" className="min-h-screen bg-canvas text-ink">
      <LandingNavbar />

      {/* HERO */}
      <section id="product" className="hero-aura relative overflow-hidden pt-32 pb-16 sm:pt-40 sm:pb-24">
        <div className="mx-auto max-w-4xl px-5 text-center">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-emerald-700/15 bg-surface/80 px-4 py-1.5 font-mono-num text-[11px] font-medium text-accent shadow-soft backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            AI Agent Observability · Debugging · Replay
          </div>

          <h1 className="font-display text-5xl leading-[1.03] tracking-tight text-[#111312] sm:text-7xl">
            See Everything Your AI Agents Do.
            <br />
            <span className="italic">Understand Why They Fail.</span>
          </h1>

          <p className="mx-auto mt-6 max-w-xl text-sm leading-relaxed text-[#4e5551] sm:text-base">
            Observe, debug, replay, and improve your AI agents with a unified, local-first platform
            built for reliable AI systems.
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={user ? '/app' : '/auth'}
              className="inline-flex items-center gap-2 rounded-full bg-[#111312] px-6 py-3 text-sm font-medium text-white shadow-float transition-colors hover:bg-[#232825]"
            >
              {user ? 'Open Dashboard' : 'Explore AgentTrace'}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/docs"
              className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/90 px-6 py-3 text-sm font-medium text-[#111312] shadow-soft backdrop-blur-sm transition-colors hover:bg-surface"
            >
              View Documentation
            </Link>
          </div>
        </div>

        {/* Hero 3D Orb + Conduit Visualization */}
        <HeroVisualization />
      </section>

      {/* POSITIONING STRIP */}
      <section className="border-y border-line bg-surface/65">
        <div className="mx-auto grid max-w-6xl grid-cols-1 divide-y divide-line px-5 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          {POSITIONING.map((item, i) => (
            <div key={item.title} className="px-6 py-7">
              <div className="font-mono-num text-[10px] font-semibold tracking-[0.16em] text-accent">
                0{i + 1}
              </div>
              <div className="mt-2 text-sm font-semibold text-ink">{item.title}</div>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ASYMMETRIC CAPABILITIES */}
      <CapabilitiesSection />

      {/* THREE STEPS */}
      <section id="how-it-works" className="mx-auto max-w-6xl px-5 py-20 lg:py-24">
        <div className="mb-12 text-center">
          <h2 className="font-display text-4xl leading-tight text-ink sm:text-5xl">
            The Three Steps to
            <br />
            Reliable AI Agents
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[
            {
              step: 'STEP 1',
              title: 'Instrument Your Agent',
              desc: 'Wrap agent executions with the zero-dependency Python SDK or send OpenTelemetry OTLP/JSON spans.',
              svg: (
                <svg viewBox="0 0 220 96" className="h-24 w-full" fill="none" aria-hidden="true">
                  <rect x="18" y="34" width="44" height="28" rx="8" fill="#f3f1ec" stroke="#111312" strokeOpacity="0.1" />
                  <rect x="158" y="34" width="44" height="28" rx="8" fill="#ecfdf5" stroke="#10b981" strokeOpacity="0.35" />
                  <rect x="88" y="24" width="44" height="48" rx="12" fill="#111312" />
                  <path d="M62 48h26M132 48h26" stroke="#10b981" strokeWidth="1.5" strokeDasharray="3 3" />
                  <circle cx="110" cy="48" r="8" fill="#34d399" />
                  <path d="M18 16h34M168 80h34" stroke="#111312" strokeOpacity="0.15" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              ),
            },
            {
              step: 'STEP 2',
              title: 'Capture Every Execution',
              desc: 'Collect traces, nested spans, inputs, outputs, durations, token usage, and full error tracebacks with redaction.',
              svg: (
                <svg viewBox="0 0 220 96" className="h-24 w-full" fill="none" aria-hidden="true">
                  <rect x="24" y="16" width="172" height="16" rx="5" fill="#f3f1ec" />
                  <rect x="34" y="21" width="72" height="6" rx="3" fill="#10b981" />
                  <rect x="24" y="40" width="172" height="16" rx="5" fill="#f3f1ec" />
                  <rect x="52" y="45" width="96" height="6" rx="3" fill="#6366f1" fillOpacity="0.7" />
                  <rect x="24" y="64" width="172" height="16" rx="5" fill="#f3f1ec" />
                  <rect x="82" y="69" width="64" height="6" rx="3" fill="#f59e0b" />
                </svg>
              ),
            },
            {
              step: 'STEP 3',
              title: 'Investigate and Improve',
              desc: 'Inspect deterministic failure evidence, simulate fixes, diff v1 vs v2 runs, and add regression assertions.',
              svg: (
                <svg viewBox="0 0 220 96" className="h-24 w-full" fill="none" aria-hidden="true">
                  <circle cx="110" cy="48" r="28" fill="#d1fae5" fillOpacity="0.65" />
                  <circle cx="110" cy="48" r="17" fill="#10b981" />
                  <path d="M102 48l5 5 11-11" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  <rect x="22" y="40" width="44" height="16" rx="8" fill="#f3f1ec" />
                  <rect x="154" y="40" width="44" height="16" rx="8" fill="#ecfdf5" stroke="#10b981" strokeOpacity="0.3" />
                </svg>
              ),
            },
          ].map((s) => (
            <div key={s.step} className="flex flex-col items-center text-center">
              <span className="mb-3 font-mono-num text-[11px] font-medium tracking-[0.16em] text-ink-muted">
                {s.step}
              </span>
              <div className="panel flex h-full w-full flex-col justify-between p-7 transition-transform duration-200 hover:-translate-y-0.5">
                <div>
                  <h3 className="text-base font-semibold text-ink">{s.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{s.desc}</p>
                </div>
                <div className="mt-6">{s.svg}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* INTERACTIVE PRODUCT SHOWCASE */}
      <ProductShowcase />

      {/* DEVELOPER EXPERIENCE */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <div className="mb-3 font-mono-num text-[11px] font-medium uppercase tracking-[0.16em] text-accent">
              Developer Experience
            </div>
            <h2 className="font-display text-4xl leading-tight text-ink sm:text-5xl">
              Instrument in Five Lines of Python
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-ink-secondary">
              The <code>agenttrace</code> SDK requires zero third-party packages, tracks nested spans
              automatically, measures wall-clock latency, captures exceptions cleanly, and scrubs
              sensitive fields before leaving your process.
            </p>
            <div className="mt-6 space-y-2.5 text-xs text-ink-secondary">
              <div className="rounded-xl border border-line bg-surface px-4 py-2.5 font-mono-num">
                pip install -e sdk
              </div>
              <div className="rounded-xl border border-line bg-surface px-4 py-2.5 font-mono-num">
                POST /api/v1/traces/ingest/otlp <span className="text-ink-muted">(OTLP/JSON)</span>
              </div>
            </div>
            <Link to="/docs" className="btn-primary mt-6">
              Read SDK &amp; API Docs
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="lg:col-span-7">
            <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#111312] shadow-float">
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
                <span className="font-mono-num text-xs text-stone-400">agent_example.py</span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-[11px] font-medium text-stone-200 transition-colors hover:border-emerald-400/50 hover:text-emerald-300"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="overflow-x-auto p-5 font-mono-num text-xs leading-relaxed text-emerald-100/90">
                {SDK_EXAMPLE}
              </pre>
            </div>
          </div>
        </div>
      </section>

      {/* ENGINEERING HIGHLIGHTS CAROUSEL (Honest replacement for fake testimonials) */}
      <section className="mx-auto max-w-5xl px-5 py-20">
        <div className="mb-10 text-center">
          <div className="mb-2 font-mono-num text-[11px] font-medium uppercase tracking-[0.16em] text-accent">
            Engineering Principles
          </div>
          <h2 className="font-display text-4xl text-ink sm:text-5xl">
            Designed for Truthful Debugging
          </h2>
        </div>

        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => setHighlightIdx((i) => (i - 1 + HIGHLIGHTS.length) % HIGHLIGHTS.length)}
            aria-label="Previous highlight"
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-soft transition-colors hover:bg-obsidian hover:text-white sm:flex"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <div className="relative w-full max-w-2xl">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeHighlight.index}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.22 }}
                className="panel flex flex-col gap-5 p-7 sm:flex-row sm:items-center sm:p-9"
              >
                <div className="mint-card-aura flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-2xl border border-emerald-600/15">
                  <span className="font-display text-4xl text-[#064e3b]">
                    {activeHighlight.index}
                  </span>
                </div>
                <div>
                  <span className="font-mono-num text-[10px] font-semibold uppercase tracking-wider text-accent">
                    {activeHighlight.tag}
                  </span>
                  <h3 className="mt-1 font-display text-2xl text-ink sm:text-3xl">
                    {activeHighlight.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                    {activeHighlight.body}
                  </p>
                </div>
              </motion.div>
            </AnimatePresence>

            <div className="mt-4 flex items-center justify-center gap-2">
              {HIGHLIGHTS.map((h, idx) => (
                <button
                  key={h.index}
                  type="button"
                  onClick={() => setHighlightIdx(idx)}
                  aria-label={`View principle ${h.index}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === highlightIdx ? 'w-7 bg-obsidian' : 'w-2 bg-stone-300'
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setHighlightIdx((i) => (i + 1) % HIGHLIGHTS.length)}
            aria-label="Next highlight"
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-soft transition-colors hover:bg-obsidian hover:text-white sm:flex"
          >
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* FAQ + LUMINOUS MINT CARD */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="mb-10 text-center">
          <h2 className="font-display text-4xl text-ink sm:text-5xl">FAQ</h2>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="panel overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-ink transition-colors hover:bg-elevated/60"
                    aria-expanded={isOpen}
                  >
                    <span>{item.q}</span>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-elevated text-ink-secondary">
                      {isOpen ? <Minus className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <p className="border-t border-line px-5 py-4 text-xs leading-relaxed text-ink-secondary">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-5">
            <div className="mint-card-aura flex h-full min-h-[280px] flex-col items-center justify-between rounded-3xl border border-emerald-600/15 p-8 text-center shadow-soft">
              <div className="my-auto flex flex-col items-center">
                <div
                  className="h-24 w-24 rounded-full"
                  style={{
                    background:
                      'radial-gradient(circle at 35% 32%, #ffffff 0%, #a7f3d0 42%, #10b981 100%)',
                    boxShadow: '0 0 55px rgba(16,185,129,0.45)',
                  }}
                />
                <h3 className="mt-6 font-display text-3xl text-[#064e3b]">
                  Ready to inspect real traces?
                </h3>
                <p className="mt-2 max-w-xs text-xs leading-relaxed text-[#14532d]/80">
                  Run the full local stack on Windows 11 with a single <code>npm run dev</code>{' '}
                  command—no cloud account required.
                </p>
              </div>
              <div className="mt-6 flex w-full items-center justify-between rounded-2xl border border-white/70 bg-white/80 px-4 py-3 backdrop-blur-sm">
                <span className="text-left text-xs font-medium text-[#111312]">
                  Explore SDK &amp; API reference
                </span>
                <Link
                  to="/docs"
                  className="rounded-full bg-[#111312] px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#232825]"
                >
                  Open Docs
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="mx-auto max-w-6xl px-5 pb-24 pt-6">
        <div className="cta-aura rounded-3xl border border-emerald-600/15 px-6 py-20 text-center shadow-soft">
          <h2 className="font-display text-4xl leading-tight text-[#111312] sm:text-6xl">
            Build AI Agents You Can
            <br />
            Actually Trust.
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-sm text-[#4e5551]">
            Make every execution observable. Turn failures into insights. Build more reliable AI
            systems.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={user ? '/app' : '/auth'}
              className="inline-flex items-center gap-2 rounded-full bg-[#111312] px-6 py-3 text-sm font-medium text-white shadow-float transition-colors hover:bg-[#232825]"
            >
              {user ? 'Open Dashboard' : 'Explore AgentTrace'}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/90 px-6 py-3 text-sm font-medium text-[#111312] shadow-soft transition-colors hover:bg-surface"
            >
              <Github className="h-4 w-4" />
              View on GitHub
            </a>
          </div>
        </div>
      </section>

      {/* DARK FOOTER */}
      <footer className="footer-aura text-stone-300">
        <div className="mx-auto max-w-6xl px-5 py-16">
          <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
            <div className="md:col-span-5">
              <BrandLogo variant="light" />
              <p className="mt-4 max-w-xs text-xs leading-relaxed text-stone-400">
                Local-first AI agent observability, deterministic failure intelligence, replay
                studio, and regression testing.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-8 text-xs sm:grid-cols-3 md:col-span-7">
              <div>
                <div className="mb-3 font-mono-num text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Product
                </div>
                <ul className="space-y-2">
                  <li><Link to={user ? '/app' : '/auth'} className="hover:text-white">Dashboard</Link></li>
                  <li><Link to={user ? '/traces' : '/auth'} className="hover:text-white">Trace Explorer</Link></li>
                  <li><Link to={user ? '/intelligence' : '/auth'} className="hover:text-white">Failure Intelligence</Link></li>
                  <li><Link to={user ? '/replay' : '/auth'} className="hover:text-white">Replay Studio</Link></li>
                </ul>
              </div>
              <div>
                <div className="mb-3 font-mono-num text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Developers
                </div>
                <ul className="space-y-2">
                  <li><Link to="/docs" className="hover:text-white">SDK &amp; Quickstart</Link></li>
                  <li><a href="http://127.0.0.1:8000/docs" target="_blank" rel="noreferrer" className="hover:text-white">OpenAPI Swagger</a></li>
                  <li><a href={GITHUB_URL} target="_blank" rel="noreferrer" className="hover:text-white">GitHub Repository</a></li>
                </ul>
              </div>
              <div>
                <div className="mb-3 font-mono-num text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Architecture
                </div>
                <ul className="space-y-2 text-stone-400">
                  <li>FastAPI + SQLAlchemy</li>
                  <li>SQLite &amp; PostgreSQL</li>
                  <li>Zero-Dep Python SDK</li>
                  <li>OTLP/JSON Compatible</li>
                </ul>
              </div>
            </div>
          </div>

          <div className="mt-12 flex flex-col items-center justify-between gap-2 border-t border-white/10 pt-6 text-[11px] text-stone-500 sm:flex-row">
            <span>© {new Date().getFullYear()} AgentTrace AI. Built for reliable AI systems.</span>
            <span>Understand, debug, replay, and improve your AI agents.</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
