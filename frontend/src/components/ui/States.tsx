import React from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-ink-secondary">{subtitle}</p>}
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
  <div className="panel flex flex-col items-center justify-center gap-3 border-rose-500/30 bg-rose-500/5 px-6 py-10 text-center">
    <AlertCircle className="h-6 w-6 text-rose-400" />
    <p className="max-w-md text-sm text-rose-300">{message}</p>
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
    <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-elevated text-accent">
      {icon}
    </div>
    <h3 className="text-base font-medium text-ink">{title}</h3>
    <p className="mt-1.5 max-w-md text-sm text-ink-secondary">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);
