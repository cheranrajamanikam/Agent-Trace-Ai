import React from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  eyebrow?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, eyebrow, actions }) => (
  <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div>
      {eyebrow && (
        <div className="mb-2 inline-flex items-center gap-2 font-mono-num text-[10.5px] font-medium uppercase tracking-[0.16em] text-accent">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
          {eyebrow}
        </div>
      )}
      <h1 className="font-display text-3xl leading-none text-ink sm:text-[2.6rem]">{title}</h1>
      {subtitle && <p className="mt-2 max-w-2xl text-sm text-ink-secondary">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const LoadingState: React.FC<{ label?: string }> = ({ label = 'Loading data…' }) => (
  <div className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 text-sm text-ink-secondary">
    <Loader2 className="h-5 w-5 animate-spin text-accent" />
    <span>{label}</span>
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry,
}) => (
  <div className="panel flex flex-col items-center justify-center gap-3 border-rose-500/30 bg-rose-500/[0.06] px-6 py-10 text-center">
    <AlertCircle className="h-6 w-6 text-rose-500 dark:text-rose-400" />
    <p className="max-w-md text-sm text-rose-700 dark:text-rose-300">{message}</p>
    {onRetry && (
      <button type="button" onClick={onRetry} className="btn-secondary">
        Retry
      </button>
    )}
  </div>
);

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="panel relative overflow-hidden flex flex-col items-center justify-center px-6 py-16 text-center">
    <div
      className="pointer-events-none absolute -top-16 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full opacity-40 blur-3xl"
      style={{ background: 'radial-gradient(circle, rgba(46,209,138,0.45), transparent 70%)' }}
      aria-hidden="true"
    />
    <div className="relative mb-5 flex h-13 w-13 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-500/12 p-3 text-accent shadow-[0_0_28px_rgba(16,185,129,0.18)]">
      {icon}
    </div>
    <h3 className="relative font-display text-3xl text-ink">{title}</h3>
    <p className="relative mt-2 max-w-md text-sm leading-relaxed text-ink-secondary">{description}</p>
    {action && <div className="relative mt-7">{action}</div>}
  </div>
);
