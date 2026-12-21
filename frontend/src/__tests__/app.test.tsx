import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { ExecutionTimeline } from '../components/traces/ExecutionTimeline';
import { SeverityBadge, SpanTypeBadge, StatusBadge } from '../components/ui/Badges';
import { GlassCard } from '../components/ui/GlassCard';
import { CircularGauge, Sparkline } from '../components/ui/MiniVisuals';
import { formatDuration, shortId } from '../utils/format';
import { AuthPage } from '../pages/AuthPage';
import { LandingPage } from '../pages/LandingPage';
import { AppProvider } from '../contexts/AppContext';
import { I18nProvider, useI18n } from '../i18n/I18nContext';
import type { Span } from '../types';

const sampleSpans: Span[] = [
  {
    id: 'sp-1',
    trace_id: 'tr-1',
    parent_span_id: null,
    name: 'plan-step',
    span_type: 'agent',
    status: 'error',
    start_time: '2026-12-21T00:00:00.000Z',
    end_time: '2026-12-21T00:00:01.000Z',
    duration_ms: 1000,
    input_data: null,
    output_data: null,
    error_type: 'TimeoutError',
    error_message: 'Timed out',
    error_traceback: null,
    model_name: null,
    tool_name: null,
    tokens_in: null,
    tokens_out: null,
    metadata_json: {},
  },
  {
    id: 'sp-2',
    trace_id: 'tr-1',
    parent_span_id: 'sp-1',
    name: 'web-search',
    span_type: 'tool',
    status: 'error',
    start_time: '2026-12-21T00:00:00.200Z',
    end_time: '2026-12-21T00:00:00.900Z',
    duration_ms: 700,
    input_data: { q: 'chips' },
    output_data: null,
    error_type: 'TimeoutError',
    error_message: 'HTTP timeout',
    error_traceback: null,
    model_name: null,
    tool_name: 'search_api',
    tokens_in: null,
    tokens_out: null,
    metadata_json: {},
  },
];

describe('AgentTrace UI components', () => {
  it('formats durations and IDs consistently', () => {
    expect(formatDuration(0.45)).toBe('0.45 ms');
    expect(formatDuration(245)).toBe('245 ms');
    expect(formatDuration(1520)).toBe('1.52 s');
    expect(formatDuration(null)).toBe('—');
    expect(shortId('1234567890abcdef')).toBe('12345678');
  });

  it('renders status and severity badges', () => {
    render(
      <div>
        <StatusBadge status="success" />
        <StatusBadge status="timeout" />
        <SeverityBadge severity="critical" />
      </div>,
    );
    expect(screen.getByText('success')).toBeInTheDocument();
    expect(screen.getByText('timeout')).toBeInTheDocument();
    expect(screen.getByText('critical')).toBeInTheDocument();
  });

  it('renders hierarchical execution timeline and selects spans', () => {
    const onSelect = vi.fn();
    render(
      <ExecutionTimeline
        spans={sampleSpans}
        traceStartTime="2026-12-21T00:00:00.000Z"
        traceDurationMs={1000}
        selectedSpanId="sp-1"
        onSelectSpan={onSelect}
      />,
    );

    expect(screen.getByText('plan-step')).toBeInTheDocument();
    expect(screen.getByText('web-search')).toBeInTheDocument();
    fireEvent.click(screen.getByText('web-search'));
    expect(onSelect).toHaveBeenCalledWith(sampleSpans[1]);
  });

  it('switches between sign in and create account on AuthPage', () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <AuthPage />
        </AppProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText('Sign in to AgentTrace')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
    expect(screen.getByText('Create your workspace')).toBeInTheDocument();
    expect(screen.getByLabelText(/Full name/i)).toBeInTheDocument();
  });

  it('renders redesigned LandingPage with editorial sections and interactive FAQ', () => {
    render(
      <MotionConfig reducedMotion="user">
        <MemoryRouter>
          <I18nProvider>
            <AppProvider>
              <LandingPage />
            </AppProvider>
          </I18nProvider>
        </MemoryRouter>
      </MotionConfig>,
    );
    expect(screen.getByText(/See Everything Your AI Agents Do/i)).toBeInTheDocument();
    expect(screen.getByText('Built for AI Agent Reliability')).toBeInTheDocument();
    expect(screen.getByText(/Interactive Sample Trace Preview/i)).toBeInTheDocument();

    const faqBtn = screen.getByRole('button', { name: /How do I instrument my AI agent/i });
    fireEvent.click(faqBtn);
    expect(screen.getByText(/zero-dependency Python SDK from sdk/i)).toBeInTheDocument();
  });

  it('switches UI translations dynamically across locales', () => {
    const SwitchDemo = () => {
      const { t, setLocale } = useI18n();
      return (
        <div>
          <span>{t('nav.dashboard')}</span>
          <button type="button" onClick={() => setLocale('hi')}>HI</button>
          <button type="button" onClick={() => setLocale('es')}>ES</button>
          <button type="button" onClick={() => setLocale('fr')}>FR</button>
        </div>
      );
    };
    render(
      <I18nProvider>
        <SwitchDemo />
      </I18nProvider>,
    );
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'HI' }));
    expect(screen.getByText('डैशबोर्ड')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ES' }));
    expect(screen.getByText('Panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'FR' }));
    expect(screen.getByText('Tableau de bord')).toBeInTheDocument();
  });

  it('renders GlassCard, Sparkline, CircularGauge, and SpanTypeBadge', () => {
    render(
      <GlassCard tilt data-testid="glass-kpi">
        <SpanTypeBadge type="llm" />
        <SpanTypeBadge type="tool" />
        <Sparkline data={[2, 5, 4, 8]} color="emerald" />
        <Sparkline data={[1]} color="rose" />
        <CircularGauge value={92.4} label="92%" />
      </GlassCard>,
    );
    expect(screen.getByTestId('glass-kpi')).toHaveClass('glass-tilt-surface');
    expect(screen.getByText('llm')).toHaveClass('at-badge-mint');
    expect(screen.getByText('tool')).toHaveClass('at-badge-amber');
    expect(screen.getByRole('img', { name: 'Trend sparkline' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Insufficient trend data' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '92.4%' })).toBeInTheDocument();
  });
});
