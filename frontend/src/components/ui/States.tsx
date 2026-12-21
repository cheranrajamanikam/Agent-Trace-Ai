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
        <div className="mb-1.5 font-mono-num text-[11px] font-medium uppercase tracking-[0.14em] text-accent">
          {eyebrow}
        </div>
      )}
      <h1 className="font-display text-3xl leading-none text-ink sm:text-[2.35rem]">{title}</h1>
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
  <div className="panel flex flex-col items-center justify-center gap-3 border-rose-500/25 bg-rose-500/[0.04] px-6 py-10 text-center">
    <AlertCircle className="h-6 w-6 text-rose-500" />
    <p className="max-w-md text-sm text-rose-700">{message}</p>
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
  <div className="panel flex flex-col items-center justify-center px-6 py-14 text-center">
    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/20 bg-emerald-500/10 text-accent">
      {icon}
    </div>
    <h3 className="font-display text-2xl text-ink">{title}</h3>
    <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-secondary">{description}</p>
    {action && <div className="mt-6">{action}</div>}
  </div>
);
