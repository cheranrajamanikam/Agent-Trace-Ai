import React, { useId } from 'react';
import { classNames } from '../../utils/format';

export const Sparkline: React.FC<{
  data: number[];
  color?: 'emerald' | 'rose' | 'neutral';
  height?: number;
  className?: string;
}> = ({ data, color = 'emerald', height = 38, className }) => {
  const gradId = useId().replace(/:/g, '');
  const width = 140;
  const padY = 5;

  const palette = {
    emerald: { stroke: '#34d399', fill: '#10b981', dot: '#6ee7b7' },
    rose: { stroke: '#fb7185', fill: '#e11d48', dot: '#fda4af' },
    neutral: { stroke: '#94a3b8', fill: '#64748b', dot: '#cbd5e1' },
  }[color];

  if (!data || data.length < 2) {
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={classNames('w-full overflow-visible', className)}
        style={{ height }}
        role="img"
        aria-label="Insufficient trend data"
      >
        <line
          x1="2"
          y1={height / 2}
          x2={width - 2}
          y2={height / 2}
          stroke={palette.stroke}
          strokeOpacity="0.28"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
      </svg>
    );
  }

  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = Math.max(max - min, 0.001);
  const innerH = height - padY * 2;
  const stepX = (width - 8) / (data.length - 1);

  const points = data.map((val, i) => ({
    x: 4 + i * stepX,
    y: padY + innerH - ((val - min) / range) * innerH,
  }));

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height - 1} L ${points[0].x.toFixed(1)} ${height - 1} Z`;
  const last = points[points.length - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={classNames('w-full overflow-visible', className)}
      style={{ height }}
      preserveAspectRatio="none"
      role="img"
      aria-label="Trend sparkline"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.fill} stopOpacity="0.28" />
          <stop offset="100%" stopColor={palette.fill} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={palette.stroke}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r="3" fill={palette.dot} stroke="#050706" strokeWidth="1.2" />
    </svg>
  );
};

export const CircularGauge: React.FC<{
  value: number;
  size?: number;
  strokeWidth?: number;
  color?: 'emerald' | 'amber' | 'rose';
  label?: string;
  sublabel?: string;
  className?: string;
}> = ({
  value,
  size = 76,
  strokeWidth = 6,
  color = 'emerald',
  label,
  sublabel,
  className,
}) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  const palette = {
    emerald: { stroke: '#34d399', glow: 'rgba(52, 211, 153, 0.45)' },
    amber: { stroke: '#fbbf24', glow: 'rgba(251, 191, 36, 0.4)' },
    rose: { stroke: '#fb7185', glow: 'rgba(251, 113, 133, 0.45)' },
  }[color];

  return (
    <div
      className={classNames('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${clamped.toFixed(1)}%`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          className="text-black/[0.08] dark:text-white/[0.09]"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={palette.stroke}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{
            filter: `drop-shadow(0 0 6px ${palette.glow})`,
            transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      </svg>
      {(label || sublabel) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-none">
          {label && <span className="font-mono-num text-[11px] font-semibold text-ink">{label}</span>}
          {sublabel && <span className="mt-0.5 text-[9px] text-ink-muted">{sublabel}</span>}
        </div>
      )}
    </div>
  );
};
