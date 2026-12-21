import React from 'react';
import { classNames } from '../../utils/format';

export const BrandLogo: React.FC<{
  variant?: 'light' | 'dark' | 'auto';
  size?: 'sm' | 'md';
  showWordmark?: boolean;
}> = ({ variant = 'auto', size = 'md', showWordmark = true }) => {
  const iconSize = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7';
  const textClass =
    variant === 'light'
      ? 'text-white'
      : variant === 'dark'
        ? 'text-[#111312]'
        : 'text-ink';

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span
        className={classNames(
          'relative inline-flex shrink-0 items-center justify-center rounded-lg',
          iconSize,
          variant === 'light'
            ? 'bg-emerald-400/15 ring-1 ring-emerald-400/35'
            : 'bg-emerald-500/12 ring-1 ring-emerald-500/30',
        )}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" aria-hidden="true">
          <path
            d="M4 12h4.2l2.1-5.2L13.7 17.2l2.1-5.2H20"
            stroke="#2ED18A"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2" fill="#2ED18A" fillOpacity="0.25" />
        </svg>
      </span>
      {showWordmark && (
        <span
          className={classNames(
            'font-semibold tracking-tight',
            size === 'sm' ? 'text-sm' : 'text-[15px]',
            textClass,
          )}
        >
          AgentTrace{' '}
          <span className={variant === 'light' ? 'text-emerald-300' : 'text-accent'}>AI</span>
        </span>
      )}
    </span>
  );
};
