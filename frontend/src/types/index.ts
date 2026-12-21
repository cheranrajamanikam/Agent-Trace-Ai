export interface User {
  id: string;
  email: string;
  name: string;
  is_active: boolean;
  created_at: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  role?: string | null;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
  workspace: Workspace;
  workspaces: Workspace[];
}

export interface MeResponse {
  user: User;
  active_workspace: Workspace;
  workspaces: Workspace[];
}

export interface Project {
  id: string;
  workspace_id: string;
  name: string;
  slug: string;
  description: string | null;
  environment: string;
  replay_webhook_url: string | null;
  redaction_keys: string[];
  created_at: string;
  trace_count: number;
  error_count: number;
}

export interface APIKey {
  id: string;
  project_id: string;
  workspace_id: string;
  name: string;
  key_prefix: string;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export interface APIKeyCreated extends APIKey {
  raw_key: string;
}

export interface Span {
  id: string;
  trace_id: string;
  parent_span_id: string | null;
  name: string;
  span_type: string;
  status: string;
  start_time: string;
  end_time: string | null;
  duration_ms: number | null;
  input_data: any;
  output_data: any;
  error_type: string | null;
  error_message: string | null;
  error_traceback: string | null;
  model_name: string | null;
  tool_name: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  metadata_json: Record<string, any>;
}

export interface TraceSummary {
  id: string;
  workspace_id: string;
  project_id: string;
  project_name: string | null;
  external_trace_id: string | null;
  name: string;
  status: string;
  start_time: string;
  end_time: string | null;
  duration_ms: number | null;
  error_type: string | null;
  error_message: string | null;
  model_name: string | null;
  total_tokens: number | null;
  tags: string[];
  span_count: number;
  error_span_count: number;
  tools_used: string[];
  created_at: string;
}

export interface TraceDetail extends TraceSummary {
  input_data: any;
  output_data: any;
  error_traceback: string | null;
  metadata_json: Record<string, any>;
  spans: Span[];
}

export interface TraceListResponse {
  items: TraceSummary[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface DailyTrendPoint {
  date: string;
  total: number;
  success: number;
  error: number;
  avg_duration_ms: number;
}

export interface ErrorDistributionItem {
  label: string;
  count: number;
  category: string;
}

export interface ProjectSummaryItem {
  id: string;
  name: string;
  environment: string;
  trace_count: number;
  error_count: number;
  success_rate: number;
}

export interface DashboardMetrics {
  total_traces: number;
  success_count: number;
  error_count: number;
  timeout_count: number;
  running_count: number;
  success_rate: number;
  failure_rate?: number;
  tool_failure_rate?: number;
  avg_duration_ms: number;
  p95_duration_ms: number;
  p99_duration_ms?: number;
  total_tokens?: number;
  estimated_cost_usd?: number;
  total_spans: number;
  error_distribution: ErrorDistributionItem[];
  daily_trend: DailyTrendPoint[];
  recent_traces: TraceSummary[];
  projects_summary: ProjectSummaryItem[];
  available_models: string[];
  available_tools: string[];
}

export interface FindingEvidence {
  field: string;
  value: any;
}

export interface AnalysisFinding {
  id: string;
  rule_id: string;
  title: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  category: string;
  affected_span_id: string | null;
  affected_span_name: string | null;
  evidence: FindingEvidence[];
  possible_explanation: string;
  suggested_action: string;
}

export interface AIAnalysisResult {
  provider: string;
  model: string | null;
  available: boolean;
  status: string;
  summary: string | null;
  hypotheses: string[];
  recommended_checks: string[];
  disclaimer: string;
}

export interface TraceAnalysisResponse {
  trace_id: string;
  trace_name: string;
  trace_status: string;
  finding_count: number;
  findings: AnalysisFinding[];
  ai_analysis: AIAnalysisResult | null;
  analyzed_at: string;
}

export interface FieldChange {
  path: string;
  change_type: 'added' | 'removed' | 'changed';
  before?: any;
  after?: any;
}

export interface SpanDiffItem {
  key: string;
  span_name: string;
  span_type: string;
  change_status: 'unchanged' | 'modified' | 'added' | 'removed';
  status_a: string | null;
  status_b: string | null;
  duration_a_ms: number | null;
  duration_b_ms: number | null;
  duration_delta_ms: number | null;
  tool_a: string | null;
  tool_b: string | null;
  model_a: string | null;
  model_b: string | null;
  error_a: string | null;
  error_b: string | null;
  input_changes: FieldChange[];
  output_changes: FieldChange[];
}

export interface TraceDiffResponse {
  trace_a: TraceSummary;
  trace_b: TraceSummary;
  duration_delta_ms: number | null;
  status_changed: boolean;
  span_count_delta: number;
  error_count_delta: number;
  tools_added: string[];
  tools_removed: string[];
  path_summary: string[];
  input_changes: FieldChange[];
  output_changes: FieldChange[];
  span_diffs: SpanDiffItem[];
}

export interface ReplayRecord {
  id: string;
  workspace_id: string;
  project_id: string;
  source_trace_id: string;
  mode: 'recorded_reconstruction' | 'simulated_execution' | 'live_reexecution';
  executed_live: boolean;
  overrides_json: Record<string, any>;
  result_timeline_json: any[];
  diff_summary_json: Record<string, any>;
  status: string;
  notes: string | null;
  created_at: string;
}

export interface RegressionExpectations {
  expect_status: string;
  max_duration_ms: number | null;
  forbid_error_types: string[];
  require_all_tools_succeed: boolean;
  required_output_keys: string[];
  output_contains: string[];
  min_spans: number | null;
}

export interface RegressionRun {
  id: string;
  regression_test_id: string;
  workspace_id: string;
  evaluated_trace_id: string | null;
  passed: boolean;
  assertion_results_json: Array<{
    name: string;
    passed: boolean;
    expected: any;
    actual: any;
    evidence: string;
  }>;
  summary: string;
  created_at: string;
}

export interface RegressionTest {
  id: string;
  workspace_id: string;
  project_id: string;
  source_trace_id: string | null;
  name: string;
  description: string | null;
  target_trace_name: string | null;
  expectations_json: RegressionExpectations;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  latest_run: RegressionRun | null;
  run_count: number;
  fail_count: number;
}

export type CriterionType =
  | 'output_presence'
  | 'expected_output_contains'
  | 'tool_execution_success'
  | 'max_duration_ms'
  | 'no_errors'
  | 'required_output_fields'
  | 'gemini_rubric';

export interface EvaluationCriterion {
  id: string;
  name: string;
  type: CriterionType;
  config: Record<string, any>;
  weight: number;
}

export interface EvaluationRun {
  id: string;
  evaluation_id: string;
  workspace_id: string;
  status: string;
  total_traces: number;
  passed_traces: number;
  average_score: number;
  results_json: Array<{
    trace_id: string;
    trace_name: string;
    trace_status: string;
    duration_ms: number | null;
    passed: boolean;
    score: number;
    criteria: Array<{
      criterion_id: string;
      criterion_name: string;
      type: string;
      weight: number;
      passed: boolean;
      score: number;
      evidence: string;
    }>;
  }>;
  created_at: string;
}

export interface Evaluation {
  id: string;
  workspace_id: string;
  project_id: string;
  name: string;
  description: string | null;
  criteria_json: EvaluationCriterion[];
  use_ai_judge: boolean;
  created_at: string;
  updated_at: string;
  latest_run: EvaluationRun | null;
  run_count: number;
}

export interface EvaluationCompareResponse {
  evaluation_id: string;
  run_a: EvaluationRun;
  run_b: EvaluationRun;
  score_delta: number;
  pass_rate_a: number;
  pass_rate_b: number;
  pass_rate_delta: number;
  per_trace_changes: Array<{
    trace_id: string;
    trace_name: string;
    score_a: number | null;
    score_b: number | null;
    passed_a: boolean | null;
    passed_b: boolean | null;
    score_delta: number | null;
  }>;
}

export interface LiveEvent {
  event: string;
  timestamp: string;
  data: {
    trace_id?: string;
    project_id?: string;
    project_name?: string;
    name?: string;
    status?: string;
    duration_ms?: number | null;
    model_name?: string | null;
    span_count?: number;
    error_type?: string | null;
    start_time?: string;
  };
}
