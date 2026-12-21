import React, { useCallback, useEffect, useRef, useState } from 'react';
import { classNames } from '../../utils/format';

export interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tilt?: boolean;
  maxTilt?: number;
  glow?: 'emerald' | 'rose' | 'none';
  interactive?: boolean;
}

/**
 * Reusable black-glass surface with optional subtle 3D pointer tilt (±2–4°)
 * and pointer-tracking specular light sheen. Automatically disables tilt on
 * touch devices and when prefers-reduced-motion is enabled.
 */
export const GlassCard: React.FC<GlassCardProps> = ({
  tilt = false,
  maxTilt = 3,
  glow = 'emerald',
  interactive = false,
  className,
  style,
  children,
  onMouseMove,
  onMouseLeave,
  ...rest
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [canTilt, setCanTilt] = useState(false);

  useEffect(() => {
    if (!tilt || typeof window === 'undefined' || !window.matchMedia) {
      setCanTilt(false);
      return;
    }
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setCanTilt(finePointer.matches && !reduced.matches);
    update();
    finePointer.addEventListener?.('change', update);
    reduced.addEventListener?.('change', update);
    return () => {
      finePointer.removeEventListener?.('change', update);
      reduced.removeEventListener?.('change', update);
    };
  }, [tilt]);

  const handleMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      onMouseMove?.(e);
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      el.style.setProperty('--mx', `${x.toFixed(1)}px`);
      el.style.setProperty('--my', `${y.toFixed(1)}px`);

      if (canTilt) {
        const px = (x / rect.width - 0.5) * 2;
        const py = (y / rect.height - 0.5) * 2;
        const clampedMax = Math.min(4, Math.max(1, maxTilt));
        const rotY = px * clampedMax;
        const rotX = -py * clampedMax;
        el.style.transform = `perspective(950px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateZ(0)`;
      }
    },
    [canTilt, maxTilt, onMouseMove],
  );

  const handleLeave = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      onMouseLeave?.(e);
      const el = ref.current;
      if (!el) return;
      if (canTilt) {
        el.style.transform = 'perspective(950px) rotateX(0deg) rotateY(0deg) translateZ(0)';
      }
    },
    [canTilt, onMouseLeave],
  );

  const enableSpecular = tilt || interactive || glow !== 'none';

  return (
    <div
      ref={ref}
      onMouseMove={enableSpecular ? handleMove : onMouseMove}
      onMouseLeave={enableSpecular ? handleLeave : onMouseLeave}
      className={classNames(
        'panel',
        enableSpecular && 'glass-tilt-surface',
        glow === 'rose' && 'glass-glow-rose',
        (interactive || tilt) &&
          'hover:border-emerald-500/25 dark:hover:border-emerald-400/25 dark:hover:shadow-glass-hover',
        glow === 'rose' && (interactive || tilt) && 'hover:border-rose-500/30',
        className,
      )}
      style={style}
      {...rest}
    >
      {children}
    </div>
  );
};
