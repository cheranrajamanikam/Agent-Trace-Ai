import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ExecutionTimeline } from '../components/traces/ExecutionTimeline';
import { SeverityBadge, StatusBadge } from '../components/ui/Badges';
import { formatDuration, shortId } from '../utils/format';
import { AuthPage } from '../pages/AuthPage';
import { AppProvider } from '../contexts/AppContext';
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
      <AppProvider>
        <AuthPage />
      </AppProvider>,
    );
    expect(screen.getByText('Sign in to AgentTrace AI')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
    expect(screen.getByText('Create your workspace')).toBeInTheDocument();
    expect(screen.getByLabelText(/Full name/i)).toBeInTheDocument();
  });
});
