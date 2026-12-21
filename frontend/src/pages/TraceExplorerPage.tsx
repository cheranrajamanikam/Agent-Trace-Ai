import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  GitCompare,
  ListTree,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { api } from '../services/api';
import type { TraceListResponse } from '../types';
import { formatDuration, formatTimestamp, shortId } from '../utils/format';
import { StatusBadge } from '../components/ui/Badges';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/ui/States';

export const TraceExplorerPage: React.FC = () => {
  const { selectedProjectId } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  const [modelFilter, setModelFilter] = useState(searchParams.get('model') || '');
  const [toolFilter, setToolFilter] = useState(searchParams.get('tool') || '');
  const [sortBy, setSortBy] = useState<'start_time' | 'duration_ms'>('start_time');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [models, setModels] = useState<string[]>([]);
  const [tools, setTools] = useState<string[]>([]);
  const [data, setData] = useState<TraceListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const urlSearch = searchParams.get('search');
    if (urlSearch !== null && urlSearch !== search) {
      setSearch(urlSearch);
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const loadFacets = useCallback(async () => {
    try {
      const m = await api.getDashboardMetrics(selectedProjectId || undefined);
      setModels(m.available_models);
      setTools(m.available_tools);
    } catch {
      // Facets optional
    }
  }, [selectedProjectId]);

  const loadTraces = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listTraces({
        project_id: selectedProjectId || undefined,
        status: statusFilter || undefined,
        search: search.trim() || undefined,
        model: modelFilter || undefined,
        tool: toolFilter || undefined,
        sort_by: sortBy,
        sort_order: sortOrder,
        page,
        page_size: 20,
      });
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load traces.');
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId, statusFilter, search, modelFilter, toolFilter, sortBy, sortOrder, page]);

  useEffect(() => {
    void loadFacets();
  }, [loadFacets]);

  useEffect(() => {
    void loadTraces();
  }, [loadTraces]);

  const handleDelete = async (traceId: string) => {
    if (!window.confirm('Delete this recorded trace and all of its spans?')) return;
    await api.deleteTrace(traceId);
    void loadTraces();
  };

  const handleClearFilters = () => {
    setSearch('');
    setStatusFilter('');
    setModelFilter('');
    setToolFilter('');
    setPage(1);
    setSearchParams({});
  };

  return (
    <div>
      <PageHeader
        eyebrow="Observability"
        title="Trace Explorer"
        subtitle="Search, filter, sort, and inspect recorded AI agent execution traces."
        actions={
          <button type="button" onClick={() => void loadTraces()} className="btn-secondary">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        }
      />

      {/* Filter toolbar */}
      <div className="panel mb-5 grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by trace name, ID, or error…"
            className="input-field pl-8"
          />
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="input-field"
        >
          <option value="">All statuses</option>
          <option value="success">Success</option>
          <option value="error">Error</option>
          <option value="timeout">Timeout</option>
          <option value="running">Running</option>
        </select>

        <select
          aria-label="Filter by model"
          value={modelFilter}
          onChange={(e) => {
            setModelFilter(e.target.value);
            setPage(1);
          }}
          className="input-field"
        >
          <option value="">All models</option>
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by tool"
          value={toolFilter}
          onChange={(e) => {
            setToolFilter(e.target.value);
            setPage(1);
          }}
          className="input-field"
        >
          <option value="">All tools</option>
          {tools.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort traces"
          value={`${sortBy}:${sortOrder}`}
          onChange={(e) => {
            const [sb, so] = e.target.value.split(':') as ['start_time' | 'duration_ms', 'asc' | 'desc'];
            setSortBy(sb);
            setSortOrder(so);
            setPage(1);
          }}
          className="input-field"
        >
          <option value="start_time:desc">Newest first</option>
          <option value="start_time:asc">Oldest first</option>
          <option value="duration_ms:desc">Slowest first</option>
          <option value="duration_ms:asc">Fastest first</option>
        </select>
      </div>

      {loading && <LoadingState label="Loading traces…" />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadTraces()} />}

      {!loading && !error && data && data.items.length === 0 && (
        <EmptyState
          icon={<ListTree className="h-5 w-5" />}
          title="No matching traces"
          description={
            search || statusFilter || modelFilter || toolFilter
              ? 'No recorded traces matched your active filters.'
              : 'Send your first trace using the Python SDK or OTLP/JSON ingestion endpoint.'
          }
          action={
            search || statusFilter || modelFilter || toolFilter ? (
              <button type="button" onClick={handleClearFilters} className="btn-secondary">
                Clear filters
              </button>
            ) : (
              <Link to="/settings" className="btn-primary">
                Configure SDK
              </Link>
            )
          }
        />
      )}

      {!loading && !error && data && data.items.length > 0 && (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-elevated/50 text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">Trace</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Model / Tools</th>
                  <th className="px-3 py-3 font-medium text-right">Spans</th>
                  <th className="px-3 py-3 font-medium text-right">Duration</th>
                  <th className="px-3 py-3 font-medium">Started</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((t) => (
                  <tr key={t.id} className="hover:bg-hover/50">
                      <td className="px-4 py-3.5">
                        <Link
                          to={`/traces/${t.id}`}
                          className="block font-semibold text-ink hover:text-accent"
                        >
                          {t.name}
                        </Link>
                        <div className="mt-0.5 flex items-center gap-2 font-mono-num text-[11px] text-ink-muted">
                          <span>{shortId(t.id)}</span>
                          {t.project_name && <span>· {t.project_name}</span>}
                          {t.error_type && (
                            <span className="text-rose-600 dark:text-rose-300">· {t.error_type}</span>
                          )}
                        </div>
                      </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={t.status} compact />
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-mono-num text-ink-secondary">
                        {t.model_name || '—'}
                      </div>
                      {t.tools_used.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {t.tools_used.slice(0, 3).map((tool) => (
                            <span
                              key={tool}
                              className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono-num text-[10px] text-ink-muted"
                            >
                              {tool}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num text-ink-secondary">
                      {t.span_count}
                      {t.error_span_count > 0 && (
                      <span className="ml-1 text-rose-600 dark:text-rose-300">({t.error_span_count} err)</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num text-ink">
                      {formatDuration(t.duration_ms)}
                    </td>
                    <td className="px-3 py-3 text-ink-muted">
                      {formatTimestamp(t.start_time)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <Link
                          to={`/diff?traceA=${t.id}`}
                          className="rounded p-1.5 text-ink-muted hover:bg-hover hover:text-accent"
                          title="Compare in Trace Diff"
                        >
                          <GitCompare className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleDelete(t.id)}
                          className="rounded-full p-1.5 text-ink-muted hover:bg-hover hover:text-rose-600 dark:hover:text-rose-300"
                          title="Delete trace"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-line bg-elevated/30 px-4 py-3 text-xs text-ink-secondary">
            <span>
              Showing {data.items.length} of {data.total} traces (Page {data.page} of{' '}
              {data.total_pages})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="btn-ghost border border-line"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={page >= data.total_pages}
                onClick={() => setPage((p) => p + 1)}
                className="btn-ghost border border-line"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
