import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';

interface Capability {
  title: string;
  description: string;
  to: string;
  dark?: boolean;
  visual: React.ReactNode;
}

const MiniSvg = {
  explorer: (
    <svg viewBox="0 0 180 56" className="h-12 w-full" fill="none" aria-hidden="true">
      <rect x="4" y="6" width="172" height="12" rx="4" fill="#f3f1ec" />
      <rect x="10" y="10" width="48" height="4" rx="2" fill="#111312" fillOpacity="0.4" />
      <circle cx="164" cy="12" r="3" fill="#10b981" />
      <rect x="4" y="23" width="172" height="12" rx="4" fill="#f3f1ec" />
      <rect x="10" y="27" width="66" height="4" rx="2" fill="#111312" fillOpacity="0.3" />
      <circle cx="164" cy="29" r="3" fill="#e11d48" />
      <rect x="4" y="40" width="172" height="12" rx="4" fill="#f3f1ec" />
      <rect x="10" y="44" width="54" height="4" rx="2" fill="#111312" fillOpacity="0.3" />
      <circle cx="164" cy="46" r="3" fill="#10b981" />
    </svg>
  ),
  timeline: (
    <svg viewBox="0 0 180 56" className="h-12 w-full" fill="none" aria-hidden="true">
      <rect x="4" y="8" width="168" height="6" rx="3" fill="#10b981" fillOpacity="0.22" />
      <rect x="4" y="8" width="96" height="6" rx="3" fill="#10b981" />
      <rect x="22" y="21" width="150" height="6" rx="3" fill="#6366f1" fillOpacity="0.16" />
      <rect x="22" y="21" width="54" height="6" rx="3" fill="#6366f1" />
      <rect x="46" y="34" width="126" height="6" rx="3" fill="#f59e0b" fillOpacity="0.18" />
      <rect x="64" y="34" width="62" height="6" rx="3" fill="#f59e0b" />
      <rect x="82" y="47" width="90" height="5" rx="2.5" fill="#e11d48" />
    </svg>
  ),
  intelligence: (
    <svg viewBox="0 0 180 56" className="h-12 w-full" fill="none" aria-hidden="true">
      <circle cx="28" cy="28" r="14" stroke="#34d399" strokeWidth="1.4" strokeOpacity="0.6" />
      <circle cx="28" cy="28" r="5" fill="#34d399" />
      <path d="M42 28h28l10-12h36" stroke="#34d399" strokeWidth="1.4" strokeOpacity="0.55" />
      <path d="M70 28l10 14h52" stroke="#f43f5e" strokeWidth="1.4" strokeOpacity="0.7" />
      <circle cx="116" cy="16" r="3.5" fill="#34d399" />
      <circle cx="132" cy="42" r="3.5" fill="#f43f5e" />
      <rect x="142" y="10" width="32" height="12" rx="3" fill="rgba(52,211,153,0.18)" />
      <rect x="142" y="36" width="32" height="12" rx="3" fill="rgba(244,63,94,0.22)" />
    </svg>
  ),
  replay: (
    <svg viewBox="0 0 180 56" className="h-12 w-full" fill="none" aria-hidden="true">
      <path d="M12 28a18 18 0 1 1 6 13" stroke="#10b981" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 36v-8h8" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="64" y="12" width="108" height="12" rx="4" fill="#f3f1ec" />
      <rect x="64" y="32" width="108" height="12" rx="4" fill="#d1fae5" />
      <circle cx="76" cy="18" r="3" fill="#e11d48" />
      <circle cx="76" cy="38" r="3" fill="#059669" />
    </svg>
  ),
  diff: (
    <svg viewBox="0 0 180 56" className="h-12 w-full" fill="none" aria-hidden="true">
      <rect x="4" y="8" width="76" height="40" rx="6" fill="#f3f1ec" />
      <rect x="12" y="16" width="44" height="5" rx="2.5" fill="#111312" fillOpacity="0.28" />
      <rect x="12" y="27" width="58" height="5" rx="2.5" fill="#e11d48" fillOpacity="0.6" />
      <rect x="12" y="38" width="34" height="5" rx="2.5" fill="#111312" fillOpacity="0.2" />
      <rect x="100" y="8" width="76" height="40" rx="6" fill="#ecfdf5" stroke="#10b981" strokeOpacity="0.3" />
      <rect x="108" y="16" width="44" height="5" rx="2.5" fill="#111312" fillOpacity="0.28" />
      <rect x="108" y="27" width="58" height="5" rx="2.5" fill="#10b981" />
      <rect x="108" y="38" width="46" height="5" rx="2.5" fill="#059669" fillOpacity="0.5" />
    </svg>
  ),
  regression: (
    <svg viewBox="0 0 180 56" className="h-12 w-full" fill="none" aria-hidden="true">
      <rect x="8" y="10" width="164" height="36" rx="8" fill="#f3f1ec" />
      <path d="M22 28l5 5 11-11" stroke="#10b981" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="48" y="22" width="66" height="5" rx="2.5" fill="#111312" fillOpacity="0.35" />
      <rect x="48" y="32" width="42" height="4" rx="2" fill="#111312" fillOpacity="0.18" />
      <rect x="130" y="20" width="32" height="16" rx="8" fill="#d1fae5" />
    </svg>
  ),
  eval: (
    <svg viewBox="0 0 180 56" className="h-12 w-full" fill="none" aria-hidden="true">
      {[26, 40, 22, 48, 36, 44].map((h, i) => (
        <rect
          key={i}
          x={14 + i * 26}
          y={50 - h}
          width="16"
          height={h}
          rx="4"
          fill={i === 3 || i === 5 ? '#10b981' : '#d6d3cb'}
        />
      ))}
    </svg>
  ),
  live: (
    <svg viewBox="0 0 180 56" className="h-12 w-full" fill="none" aria-hidden="true">
      <path
        d="M4 32h30l12-18 14 30 14-20 12 8h28l10-12 12 16 14-8h26"
        stroke="#34d399"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="150" cy="28" r="4" fill="#34d399" />
      <circle cx="150" cy="28" r="9" stroke="#34d399" strokeOpacity="0.4" />
    </svg>
  ),
};

const SPEC_STATS = [
  { value: '7', label: 'Deterministic Rules' },
  { value: '3', label: 'Replay Modes' },
  { value: '0', label: 'SDK Dependencies' },
  { value: '100%', label: 'Local-First Data' },
];

export const CapabilitiesSection: React.FC = () => {
  const { user } = useApp();
  const base = (path: string) => (user ? path : '/auth');

  const capabilities: Capability[] = [
    {
      title: 'Trace Explorer',
      description: 'Search, filter by status, model, or tool, sort by latency, and paginate across real traces.',
      to: base('/traces'),
      visual: MiniSvg.explorer,
    },
    {
      title: 'Execution Timeline',
      description: 'Inspect nested parent-child spans on a proportional waterfall with synced JSON payloads.',
      to: base('/traces'),
      visual: MiniSvg.timeline,
    },
    {
      title: 'Failure Intelligence',
      description: 'Detects timeouts, tool failures, retry loops, missing outputs, and cascading errors with evidence.',
      to: base('/intelligence'),
      dark: true,
      visual: MiniSvg.intelligence,
    },
    {
      title: 'Replay Studio',
      description: 'Lossless reconstruction, deterministic simulation overrides, or safeguarded live webhooks.',
      to: base('/replay'),
      visual: MiniSvg.replay,
    },
    {
      title: 'Trace Diff',
      description: 'Compare two executions side-by-side across paths, spans, tools, latency deltas, and payloads.',
      to: base('/diff'),
      visual: MiniSvg.diff,
    },
    {
      title: 'Regression Lab',
      description: 'Convert any recorded failure into repeatable assertions with pass/fail run evidence.',
      to: base('/regressions'),
      visual: MiniSvg.regression,
    },
    {
      title: 'Evaluation Lab',
      description: 'Score recorded traces against weighted deterministic criteria and compare historical runs.',
      to: base('/evaluations'),
      visual: MiniSvg.eval,
    },
    {
      title: 'Live Monitoring',
      description: 'Real-time workspace-scoped Server-Sent Events stream with pause snapshot and status indicator.',
      to: base('/live'),
      dark: true,
      visual: MiniSvg.live,
    },
  ];

  return (
    <section id="features" className="mx-auto max-w-6xl px-5 py-24 lg:py-28">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-10">
        {/* Left editorial column */}
        <div className="flex flex-col justify-between lg:col-span-4 lg:sticky lg:top-28 lg:self-start">
          <div>
            <div className="mb-3 font-mono-num text-[11px] font-medium uppercase tracking-[0.16em] text-accent">
              Platform Capabilities
            </div>
            <h2 className="font-display text-4xl leading-[1.06] text-ink sm:text-5xl">
              Built for AI Agent Reliability
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-ink-secondary">
              Everything required to observe, diagnose, simulate, and validate multi-step AI
              agents—without hidden abstractions or fabricated metrics.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-2 gap-x-6 gap-y-7 border-t border-line pt-8">
            {SPEC_STATS.map((stat) => (
              <div key={stat.label}>
                <div className="font-display text-4xl text-ink sm:text-[2.65rem] leading-none">
                  {stat.value}
                </div>
                <div className="mt-1.5 text-xs text-ink-muted">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Right asymmetric 2-col capability grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-8">
          {capabilities.map((cap, idx) => (
            <motion.div
              key={cap.title}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.35, delay: Math.min(idx * 0.04, 0.24) }}
              className={`group flex flex-col justify-between rounded-2xl border p-6 transition-all duration-200 hover:-translate-y-0.5 ${
                cap.dark
                  ? 'border-white/10 bg-[#111312] text-white shadow-float hover:border-emerald-400/40'
                  : 'border-line bg-surface text-ink shadow-soft hover:border-emerald-600/25 hover:shadow-float'
              }`}
            >
              <div>
                <div className="mb-5">{cap.visual}</div>
                <h3 className="text-base font-semibold tracking-tight">{cap.title}</h3>
                <p
                  className={`mt-2 text-xs leading-relaxed ${
                    cap.dark ? 'text-stone-300' : 'text-ink-secondary'
                  }`}
                >
                  {cap.description}
                </p>
              </div>
              <Link
                to={cap.to}
                className={`mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-full border py-2 text-xs font-medium transition-colors ${
                  cap.dark
                    ? 'border-white/15 bg-white/[0.06] text-white hover:bg-emerald-400 hover:border-emerald-400 hover:text-[#0a1410]'
                    : 'border-line bg-elevated text-ink hover:bg-obsidian hover:border-obsidian hover:text-white'
                }`}
              >
                Open Module
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
};
