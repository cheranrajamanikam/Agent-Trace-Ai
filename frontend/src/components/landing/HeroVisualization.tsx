import React, { Suspense, lazy, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Cpu, Wrench, AlertTriangle, CheckCircle2 } from 'lucide-react';

const HeroOrb3D = lazy(() => import('../three/HeroOrb3D'));

const FLOW_NODES = [
  {
    id: 'llm',
    label: 'LLM Call',
    meta: 'gemini-2.5-flash · 184 ms',
    icon: Cpu,
    detail: 'Captures prompts, model name, latency share, and token counts on every reasoning step.',
  },
  {
    id: 'tool',
    label: 'Tool Span',
    meta: 'billing_ledger_api · 82 ms',
    icon: Wrench,
    detail: 'Nests child tool calls automatically via contextvars with redacted input and output payloads.',
  },
  {
    id: 'intel',
    label: 'Failure Intel',
    meta: '7 deterministic rules',
    icon: AlertTriangle,
    detail: 'Flags timeouts, retry loops, missing outputs, latency outliers, and cascading parent failures.',
  },
  {
    id: 'output',
    label: 'Verified Output',
    meta: 'Regression asserted',
    icon: CheckCircle2,
    detail: 'Turns every resolved bug into a repeatable deterministic regression check and evaluation score.',
  },
] as const;

export const HeroVisualization: React.FC = () => {
  const [activeId, setActiveId] = useState<(typeof FLOW_NODES)[number]['id']>('tool');
  const activeNode = FLOW_NODES.find((n) => n.id === activeId) || FLOW_NODES[0];

  return (
    <div className="relative mx-auto mt-12 w-full max-w-6xl px-4">
      <div className="relative flex flex-col items-center justify-between gap-6 py-4 lg:flex-row lg:gap-0">
        {/* Left: Before AgentTrace — tangled unobserved paths */}
        <div className="relative hidden h-48 flex-1 lg:block">
          <svg
            viewBox="0 0 420 180"
            className="h-full w-full overflow-visible"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M0 120 L55 72 L115 135 L180 54 L250 112 L320 68 L420 90"
              stroke="rgba(17,19,18,0.14)"
              strokeWidth="1.2"
            />
            <path
              d="M0 64 L70 108 L140 42 L210 132 L285 60 L350 118 L420 90"
              stroke="rgba(17,19,18,0.10)"
              strokeWidth="1.1"
            />
            <path
              d="M0 148 L90 92 L170 144 L265 44 L340 98 L420 90"
              stroke="rgba(17,19,18,0.08)"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            <path
              d="M0 120 L55 72 L115 135 L180 54 L250 112 L320 68 L420 90"
              stroke="#10b981"
              strokeWidth="1.5"
              className="animate-pulse-flow"
            />
            <circle cx="115" cy="135" r="3" fill="#e11d48" fillOpacity="0.6" />
            <circle cx="180" cy="54" r="3" fill="#111312" fillOpacity="0.25" />
            <circle cx="285" cy="60" r="3" fill="#f59e0b" fillOpacity="0.7" />
          </svg>
          <div className="absolute left-6 top-1/2 -translate-y-1/2 -rotate-12 rounded-full border border-line bg-surface/90 px-3 py-1 font-mono-num text-[11px] font-medium text-ink-secondary shadow-soft backdrop-blur-sm">
            Before AgentTrace
          </div>
          <div className="absolute bottom-4 left-24 font-mono-num text-[10px] text-ink-muted">
            unobserved retries · silent errors
          </div>
        </div>

        {/* Center: Luminous 3D Execution Engine Orb */}
        <div className="relative z-10 flex shrink-0 flex-col items-center">
          <Suspense
            fallback={
              <div
                className="flex h-[176px] w-[176px] items-center justify-center rounded-full"
                style={{
                  background:
                    'radial-gradient(circle at 35% 32%, #d1fae5 0%, #34d399 42%, #059669 80%)',
                  boxShadow: '0 0 70px rgba(46,209,138,0.4)',
                }}
              />
            }
          >
            <HeroOrb3D size={176} />
          </Suspense>
          <div className="mt-1 font-mono-num text-[10px] uppercase tracking-[0.18em] text-accent">
            AgentTrace Engine
          </div>
        </div>

        {/* Right: After AgentTrace — clean structured trace conduits */}
        <div className="relative flex-1 lg:h-48">
          <svg
            viewBox="0 0 420 180"
            className="hidden h-full w-full overflow-visible lg:block"
            fill="none"
            aria-hidden="true"
          >
            <path d="M0 90 C60 90 70 46 130 46 L420 46" stroke="rgba(16,185,129,0.28)" strokeWidth="1.2" />
            <path d="M0 90 L420 90" stroke="rgba(16,185,129,0.38)" strokeWidth="1.4" />
            <path d="M0 90 C60 90 70 134 130 134 L420 134" stroke="rgba(16,185,129,0.24)" strokeWidth="1.2" />
            <path
              d="M0 90 L420 90"
              stroke="#10b981"
              strokeWidth="2"
              className="animate-pulse-flow"
            />
            <path
              d="M0 90 C60 90 70 46 130 46 L420 46"
              stroke="#34d399"
              strokeWidth="1.5"
              className="animate-pulse-flow"
              style={{ animationDelay: '1.1s' }}
            />
          </svg>

          {/* Interactive nodes floating cleanly along the right pathway */}
          <div className="grid grid-cols-2 gap-2.5 lg:absolute lg:inset-0 lg:flex lg:flex-col lg:justify-center lg:gap-2.5 lg:pl-10">
            <div className="hidden lg:mb-0.5 lg:flex lg:items-center lg:justify-between">
              <span className="rounded-full border border-emerald-600/20 bg-surface/95 px-3 py-1 font-mono-num text-[11px] font-medium text-accent shadow-soft">
                After AgentTrace
              </span>
              <span className="font-mono-num text-[10px] text-ink-muted">Click node to inspect</span>
            </div>
            <div className="col-span-2 grid grid-cols-2 gap-2">
              {FLOW_NODES.map((node) => {
                const Icon = node.icon;
                const active = activeId === node.id;
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => setActiveId(node.id)}
                    className={`group flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all ${
                      active
                        ? 'border-emerald-500/45 bg-obsidian text-white shadow-float'
                        : 'border-line bg-surface/90 text-ink shadow-soft hover:border-emerald-500/35 hover:bg-surface'
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                        active
                          ? 'bg-emerald-400/20 text-emerald-300'
                          : 'bg-emerald-500/10 text-accent'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold">{node.label}</span>
                      <span
                        className={`block truncate font-mono-num text-[10px] ${
                          active ? 'text-emerald-200/80' : 'text-ink-muted'
                        }`}
                      >
                        {node.meta}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Selected node concise explanation strip */}
      <div className="mx-auto mt-3 max-w-xl text-center">
        <AnimatePresence mode="wait">
          <motion.p
            key={activeNode.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-line bg-surface/80 px-4 py-1.5 text-xs text-ink-secondary shadow-soft backdrop-blur-sm"
          >
            <span className="font-semibold text-ink">{activeNode.label}:</span>
            <span>{activeNode.detail}</span>
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
};
