import type {
  APIKey,
  APIKeyCreated,
  AuthResponse,
  DashboardMetrics,
  Evaluation,
  EvaluationCompareResponse,
  EvaluationCriterion,
  EvaluationRun,
  MeResponse,
  Project,
  RegressionExpectations,
  RegressionRun,
  RegressionTest,
  ReplayRecord,
  TraceAnalysisResponse,
  TraceDetail,
  TraceDiffResponse,
  TraceListResponse,
  Workspace,
} from '../types';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').replace(
  /\/$/,
  '',
);

const TOKEN_KEY = 'agenttrace_token';
const WORKSPACE_KEY = 'agenttrace_workspace_id';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getStoredWorkspaceId(): string | null {
  return localStorage.getItem(WORKSPACE_KEY);
}

export function setStoredWorkspaceId(id: string | null): void {
  if (id) localStorage.setItem(WORKSPACE_KEY, id);
  else localStorage.removeItem(WORKSPACE_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const workspaceId = getStoredWorkspaceId();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (workspaceId) headers['X-Workspace-Id'] = workspaceId;

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const detail = data?.detail || `Request failed with status ${response.status}`;
    throw new ApiError(typeof detail === 'string' ? detail : JSON.stringify(detail), response.status);
  }
  return data as T;
}

export const api = {
  // Health
  health: () =>
    request<{ status: string; version: string; database: string; ai_provider_configured: boolean }>(
      '/api/v1/health',
    ),

  // Auth & Workspaces
  register: (payload: { email: string; name: string; password: string; workspace_name?: string }) =>
    request<AuthResponse>('/api/v1/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: { email: string; password: string }) =>
    request<AuthResponse>('/api/v1/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  me: () => request<MeResponse>('/api/v1/auth/me'),
  listWorkspaces: () => request<Workspace[]>('/api/v1/workspaces'),
  createWorkspace: (name: string) =>
    request<Workspace>('/api/v1/workspaces', { method: 'POST', body: JSON.stringify({ name }) }),

  // Projects & API Keys
  listProjects: () => request<Project[]>('/api/v1/projects'),
  createProject: (payload: {
    name: string;
    description?: string;
    environment?: string;
    replay_webhook_url?: string;
    redaction_keys?: string[];
  }) => request<Project>('/api/v1/projects', { method: 'POST', body: JSON.stringify(payload) }),
  updateProject: (
    projectId: string,
    payload: {
      name?: string;
      description?: string;
      environment?: string;
      replay_webhook_url?: string | null;
      redaction_keys?: string[];
    },
  ) =>
    request<Project>(`/api/v1/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteProject: (projectId: string) =>
    request<void>(`/api/v1/projects/${projectId}`, { method: 'DELETE' }),
  listApiKeys: (projectId: string) => request<APIKey[]>(`/api/v1/projects/${projectId}/api-keys`),
  createApiKey: (projectId: string, name: string) =>
    request<APIKeyCreated>(`/api/v1/projects/${projectId}/api-keys`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  revokeApiKey: (projectId: string, keyId: string) =>
    request<void>(`/api/v1/projects/${projectId}/api-keys/${keyId}`, { method: 'DELETE' }),

  // Dashboard & Traces
  getDashboardMetrics: (projectId?: string) =>
    request<DashboardMetrics>(
      `/api/v1/dashboard/metrics${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ''}`,
    ),
  listTraces: (params: Record<string, string | number | undefined | null>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString();
    return request<TraceListResponse>(`/api/v1/traces${suffix ? `?${suffix}` : ''}`);
  },
  getTrace: (traceId: string) => request<TraceDetail>(`/api/v1/traces/${traceId}`),
  deleteTrace: (traceId: string) =>
    request<void>(`/api/v1/traces/${traceId}`, { method: 'DELETE' }),

  // Analysis, Diff, Replay
  analyzeTrace: (traceId: string, useAi = false) =>
    request<TraceAnalysisResponse>(`/api/v1/traces/${traceId}/analyze`, {
      method: 'POST',
      body: JSON.stringify({ use_ai: useAi }),
    }),
  diffTraces: (traceAId: string, traceBId: string) =>
    request<TraceDiffResponse>('/api/v1/traces/diff', {
      method: 'POST',
      body: JSON.stringify({ trace_a_id: traceAId, trace_b_id: traceBId }),
    }),
  replayTrace: (
    traceId: string,
    payload: {
      mode: 'recorded_reconstruction' | 'simulated_execution' | 'live_reexecution';
      input_overrides?: Record<string, any> | null;
      span_overrides?: Record<
        string,
        { status?: string; output_data?: any; error_message?: string; duration_ms?: number }
      >;
      confirm_live_execution?: boolean;
      notes?: string;
    },
  ) =>
    request<ReplayRecord>(`/api/v1/traces/${traceId}/replay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listReplays: (traceId: string) => request<ReplayRecord[]>(`/api/v1/traces/${traceId}/replays`),

  // Regressions
  listRegressions: (projectId?: string) =>
    request<RegressionTest[]>(
      `/api/v1/regressions${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ''}`,
    ),
  createRegression: (payload: {
    project_id: string;
    name: string;
    description?: string;
    target_trace_name?: string;
    expectations: RegressionExpectations;
  }) => request<RegressionTest>('/api/v1/regressions', { method: 'POST', body: JSON.stringify(payload) }),
  createRegressionFromTrace: (
    traceId: string,
    payload: { name?: string; description?: string; max_duration_ms?: number } = {},
  ) =>
    request<RegressionTest>(`/api/v1/regressions/from-trace/${traceId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRegression: (
    testId: string,
    payload: Partial<{
      name: string;
      description: string;
      target_trace_name: string;
      expectations: RegressionExpectations;
      is_active: boolean;
    }>,
  ) =>
    request<RegressionTest>(`/api/v1/regressions/${testId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteRegression: (testId: string) =>
    request<void>(`/api/v1/regressions/${testId}`, { method: 'DELETE' }),
  runRegression: (testId: string, traceId?: string) =>
    request<RegressionRun>(`/api/v1/regressions/${testId}/run`, {
      method: 'POST',
      body: JSON.stringify({ trace_id: traceId || null }),
    }),
  listRegressionRuns: (testId: string) =>
    request<RegressionRun[]>(`/api/v1/regressions/${testId}/runs`),

  // Evaluations
  listEvaluations: (projectId?: string) =>
    request<Evaluation[]>(
      `/api/v1/evaluations${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ''}`,
    ),
  createEvaluation: (payload: {
    project_id: string;
    name: string;
    description?: string;
    criteria: EvaluationCriterion[];
    use_ai_judge?: boolean;
  }) => request<Evaluation>('/api/v1/evaluations', { method: 'POST', body: JSON.stringify(payload) }),
  deleteEvaluation: (evalId: string) =>
    request<void>(`/api/v1/evaluations/${evalId}`, { method: 'DELETE' }),
  runEvaluation: (evalId: string, payload: { trace_ids?: string[]; limit?: number } = {}) =>
    request<EvaluationRun>(`/api/v1/evaluations/${evalId}/run`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listEvaluationRuns: (evalId: string) =>
    request<EvaluationRun[]>(`/api/v1/evaluations/${evalId}/runs`),
  compareEvaluationRuns: (evalId: string, runAId: string, runBId: string) =>
    request<EvaluationCompareResponse>(
      `/api/v1/evaluations/${evalId}/compare?run_a_id=${encodeURIComponent(runAId)}&run_b_id=${encodeURIComponent(runBId)}`,
    ),
};
