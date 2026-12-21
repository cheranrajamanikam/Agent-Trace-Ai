import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Send, Sparkles } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import { PageHeader } from '../components/ui/States';

const STARTERS = [
  'Why did my most recent agent trace fail?',
  'Which tool is causing the most failures?',
  'Which agent has the lowest reliability index?',
  'What should I turn into a regression test?',
];

export const CopilotPage: React.FC = () => {
  const { selectedProjectId } = useApp();
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const handleAsk = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    setQuestion('');
    try {
      const res = await api.askCopilot({
        question: trimmed,
        project_id: selectedProjectId || undefined,
      });
      setMessages((prev) => [...prev, res]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence"
        title="Debugging Copilot"
        subtitle="Evidence-backed investigation grounded strictly in redacted workspace traces, spans, and reliability metrics."
      />

      <div className="flex flex-wrap gap-2">
        {STARTERS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void handleAsk(s)}
            className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs text-ink-secondary shadow-soft transition-colors hover:border-emerald-500/40 hover:text-ink"
          >
            {s}
          </button>
        ))}
      </div>

      <div className="space-y-4">
        {messages.map((m, idx) => (
          <div key={idx} className="panel space-y-4 p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-ink">{m.question}</div>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/20 bg-emerald-500/10 px-2.5 py-0.5 font-mono-num text-[10px] text-accent">
                <Sparkles className="h-3 w-3" /> {m.provider}
              </span>
            </div>

            <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-secondary">{m.answer}</p>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-line bg-elevated p-4">
                <div className="mb-2 font-mono-num text-[10px] font-semibold uppercase tracking-wider text-accent">
                  Confirmed Facts
                </div>
                <ul className="space-y-1.5 text-xs text-ink-secondary">
                  {(m.confirmed_facts || []).map((f: string, i: number) => (
                    <li key={i}>• {f}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-line bg-elevated p-4">
                <div className="mb-2 font-mono-num text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                  Hypotheses (Not Confirmed Root Causes)
                </div>
                <ul className="space-y-1.5 text-xs text-ink-secondary">
                  {(m.hypotheses || []).length === 0 ? (
                    <li>No anomaly hypotheses flagged.</li>
                  ) : (
                    m.hypotheses.map((h: string, i: number) => <li key={i}>• {h}</li>)
                  )}
                </ul>
              </div>
            </div>

            {(m.citations || []).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {m.citations.map((c: any, i: number) => (
                  <Link
                    key={i}
                    to={`/traces/${c.trace_id}`}
                    className="rounded-full border border-line bg-canvas px-3 py-1 font-mono-num text-[11px] text-ink-secondary hover:border-emerald-500/40 hover:text-accent"
                  >
                    {c.type}: {c.label}
                  </Link>
                ))}
              </div>
            )}
            <p className="text-[11px] italic text-ink-muted">{m.disclaimer}</p>
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAsk(question);
        }}
        className="panel flex gap-2 p-3"
      >
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about failures, slow spans, tool reliability, or regressions…"
          className="input-field flex-1 border-0 bg-transparent focus:ring-0"
        />
        <button type="submit" disabled={loading} className="btn-primary">
          <Send className="h-3.5 w-3.5" />
          {loading ? 'Analyzing…' : 'Ask'}
        </button>
      </form>
    </div>
  );
};
