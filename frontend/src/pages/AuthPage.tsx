import React, { useState } from 'react';
import { Activity, ArrowRight, ShieldCheck, Zap, GitCompare } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { ApiError } from '../services/api';

export const AuthPage: React.FC = () => {
  const { login, register } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        await register(name.trim(), email.trim(), password, workspaceName.trim() || undefined);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to authenticate. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-canvas text-ink lg:grid-cols-12">
      {/* Left column: developer positioning */}
      <div className="hidden flex-col justify-between border-r border-line bg-surface p-10 lg:col-span-6 lg:flex">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
            <Activity className="h-4.5 w-4.5" />
          </div>
          <span className="text-base font-semibold tracking-tight">
            AgentTrace <span className="text-accent">AI</span>
          </span>
        </div>

        <div className="max-w-lg space-y-6">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-ink">
            Understand, debug, replay, and improve your AI agents.
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            Developer-first observability built around real recorded execution traces. Inspect nested
            model and tool spans, diagnose failures with deterministic evidence, simulate fixes in
            Replay Studio, and lock them down with regression tests.
          </p>

          <div className="space-y-3 pt-2">
            {[
              {
                icon: Zap,
                title: 'Deterministic Failure Intelligence',
                desc: 'Detects timeouts, failed tools, retry loops, latency outliers, and cascading parent failures with evidence.',
              },
              {
                icon: GitCompare,
                title: 'Trace Diff & Replay Studio',
                desc: 'Compare two executions span-by-span and simulate mock overrides without executing live tools.',
              },
              {
                icon: ShieldCheck,
                title: 'Workspace-Isolated & Secret-Redacted',
                desc: 'Hashed API keys, scrypt password hashing, and automatic sensitive field redaction on SDK and server.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-lg border border-line bg-canvas/60 p-3.5"
              >
                <item.icon className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <div>
                  <div className="text-xs font-semibold text-ink">{item.title}</div>
                  <div className="mt-0.5 text-xs text-ink-secondary">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="font-mono-num text-xs text-ink-muted">
          Local-first SQLite or PostgreSQL · Zero required external AI provider
        </div>
      </div>

      {/* Right column: Auth form */}
      <div className="flex items-center justify-center p-6 lg:col-span-6">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <Activity className="h-5 w-5 text-accent" />
            <span className="text-base font-semibold">AgentTrace AI</span>
          </div>

          <div className="panel p-6 sm:p-8">
            <div className="mb-6">
              <h2 className="text-lg font-semibold text-ink">
                {mode === 'login' ? 'Sign in to AgentTrace AI' : 'Create your workspace'}
              </h2>
              <p className="mt-1 text-xs text-ink-secondary">
                {mode === 'login'
                  ? 'Access your traces, failure analysis, and evaluation suites.'
                  : 'Starts with an empty project and zero fabricated data.'}
              </p>
            </div>

            <div className="mb-5 grid grid-cols-2 rounded-md border border-line bg-canvas p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`rounded py-1.5 transition-colors ${
                  mode === 'login' ? 'bg-elevated text-ink' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`rounded py-1.5 transition-colors ${
                  mode === 'register' ? 'bg-elevated text-ink' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-name" className="label-text">
                      Full name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Chen"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-ws" className="label-text">
                      Workspace name <span className="text-ink-muted">(optional)</span>
                    </label>
                    <input
                      id="auth-ws"
                      type="text"
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      placeholder="Acme AI Engineering"
                      className="input-field"
                    />
                  </div>
                </>
              )}

              <div>
                <label htmlFor="auth-email" className="label-text">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="input-field"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="label-text">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 8 characters' : '••••••••'}
                  className="input-field"
                />
              </div>

              {error && (
                <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                  {error}
                </div>
              )}

              <button type="submit" disabled={submitting} className="btn-primary w-full">
                {submitting
                  ? 'Please wait…'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account & Workspace'}
                {!submitting && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
