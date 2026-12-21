import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, GitCompare, ShieldCheck, Zap } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { ApiError } from '../services/api';
import { BrandLogo } from '../components/ui/BrandLogo';
import { GlassCard } from '../components/ui/GlassCard';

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
    <div
      data-theme="dark"
      className="bg-black-glass-stage relative grid min-h-screen overflow-hidden text-[#f3f6f4] lg:grid-cols-12"
    >
      {/* Ambient architectural diagonal light streaks */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-[14%] h-[560px] w-[320px] rotate-[26deg] rounded-full blur-3xl"
        style={{
          background:
            'linear-gradient(180deg, rgba(255,255,255,0.08) 0%, rgba(46,209,138,0.06) 52%, transparent 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-[8%] h-[400px] w-[400px] rounded-full blur-3xl"
        style={{
          background:
            'radial-gradient(circle, rgba(16,185,129,0.16) 0%, rgba(16,185,129,0) 70%)',
        }}
      />

      {/* Left column: editorial positioning */}
      <div className="relative z-10 hidden flex-col justify-between p-10 lg:col-span-6 lg:flex lg:p-14">
        <div className="flex items-center justify-between">
          <Link to="/">
            <BrandLogo variant="light" />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-stone-200 backdrop-blur-md transition-colors hover:border-emerald-400/35 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>
        </div>

        <div className="max-w-lg space-y-6">
          <h1 className="font-display text-5xl leading-[1.04] text-white xl:text-6xl">
            Observe every execution.
            <br />
            <span className="italic text-emerald-300">Understand why it failed.</span>
          </h1>
          <p className="text-sm leading-relaxed text-[#a8b3ad]">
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
              <GlassCard key={item.title} interactive className="flex items-start gap-3.5 p-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-500/12 text-emerald-300">
                  <item.icon className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-white">{item.title}</div>
                  <div className="mt-0.5 text-xs text-[#a8b3ad]">{item.desc}</div>
                </div>
              </GlassCard>
            ))}
          </div>
        </div>

        <div className="font-mono-num text-xs text-[#727d77]">
          Local-first SQLite or PostgreSQL · Optional Gemini integration
        </div>
      </div>

      {/* Right column: Black-Glass Auth form */}
      <div className="relative z-10 flex items-center justify-center p-6 lg:col-span-6">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <Link to="/">
              <BrandLogo variant="light" />
            </Link>
            <Link to="/" className="text-xs font-medium text-[#a8b3ad] hover:text-white">
              ← Home
            </Link>
          </div>

          <GlassCard className="rounded-3xl p-7 shadow-glass sm:p-9">
            <div className="mb-6">
              <h2 className="font-display text-4xl text-white">
                {mode === 'login' ? 'Sign in to AgentTrace' : 'Create your workspace'}
              </h2>
              <p className="mt-1.5 text-xs text-[#a8b3ad]">
                {mode === 'login'
                  ? 'Access your traces, failure analysis, and evaluation suites.'
                  : 'Starts with an empty project and zero fabricated data.'}
              </p>
            </div>

            <div className="mb-6 grid grid-cols-2 rounded-full border border-white/[0.1] bg-white/[0.03] p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`rounded-full py-2 transition-all ${
                  mode === 'login'
                    ? 'bg-emerald-400 text-[#05110b] shadow-sm'
                    : 'text-[#8c9791] hover:text-white'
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
                    ? 'bg-emerald-400 text-[#05110b] shadow-sm'
                    : 'text-[#8c9791] hover:text-white'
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
                      Workspace name <span className="text-[#727d77]">(optional)</span>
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
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-300">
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
          </GlassCard>
        </div>
      </div>
    </div>
  );
};
