import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, GitCompare, ShieldCheck, Zap } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { ApiError } from '../services/api';
import { BrandLogo } from '../components/ui/BrandLogo';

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
    <div className="hero-aura grid min-h-screen text-ink lg:grid-cols-12">
      {/* Left column: editorial positioning */}
      <div className="hidden flex-col justify-between p-10 lg:col-span-6 lg:flex lg:p-14">
        <div className="flex items-center justify-between">
          <Link to="/">
            <BrandLogo variant="dark" />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/80 px-3.5 py-1.5 text-xs font-medium text-[#111312] backdrop-blur-sm hover:bg-surface"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>
        </div>

        <div className="max-w-lg space-y-6">
          <h1 className="font-display text-5xl leading-[1.04] text-[#111312]">
            Observe every execution.
            <br />
            <span className="italic">Understand why it failed.</span>
          </h1>
          <p className="text-sm leading-relaxed text-[#4e5551]">
            Access your workspace-isolated traces, deterministic failure intelligence, Replay
            Studio, Trace Diff, and evaluation suites. Zero fake metrics, local-first storage.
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
                desc: 'Compare executions span-by-span and simulate mock overrides without executing live tools.',
              },
              {
                icon: ShieldCheck,
                title: 'Workspace-Isolated & Secret-Redacted',
                desc: 'SHA-256 hashed API keys, scrypt password hashing, and automatic sensitive-field redaction.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3.5 rounded-2xl border border-line bg-surface/85 p-4 shadow-soft backdrop-blur-sm"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-accent">
                  <item.icon className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-[#111312]">{item.title}</div>
                  <div className="mt-0.5 text-xs text-[#4e5551]">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="font-mono-num text-xs text-[#6b736e]">
          Local-first SQLite or PostgreSQL · Optional Gemini integration
        </div>
      </div>

      {/* Right column: Auth form */}
      <div className="flex items-center justify-center p-6 lg:col-span-6">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <Link to="/">
              <BrandLogo variant="dark" />
            </Link>
            <Link to="/" className="text-xs font-medium text-ink-secondary hover:text-ink">
              ← Home
            </Link>
          </div>

          <div className="rounded-3xl border border-line bg-surface p-7 shadow-float sm:p-9">
            <div className="mb-6">
              <h2 className="font-display text-3xl text-[#111312]">
                {mode === 'login' ? 'Sign in to AgentTrace' : 'Create your workspace'}
              </h2>
              <p className="mt-1.5 text-xs text-ink-secondary">
                {mode === 'login'
                  ? 'Access your traces, failure analysis, and evaluation suites.'
                  : 'Starts with an empty project and zero fabricated data.'}
              </p>
            </div>

            <div className="mb-6 grid grid-cols-2 rounded-full border border-line bg-elevated p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`rounded-full py-2 transition-all ${
                  mode === 'login'
                    ? 'bg-obsidian text-white shadow-sm'
                    : 'text-ink-muted hover:text-ink'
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
                className={`rounded-full py-2 transition-all ${
                  mode === 'register'
                    ? 'bg-obsidian text-white shadow-sm'
                    : 'text-ink-muted hover:text-ink'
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
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700">
                  {error}
                </div>
              )}

              <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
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
