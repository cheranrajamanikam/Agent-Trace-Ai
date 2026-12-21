from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

TraceStatus = Literal["running", "success", "error", "timeout"]
SpanType = Literal["agent", "llm", "tool", "retrieval", "chain", "function", "http"]
ReplayMode = Literal["recorded_reconstruction", "simulated_execution", "live_reexecution"]
Severity = Literal["critical", "high", "medium", "low", "info"]


# ---------------------------------------------------------------------------
# Auth & Workspace
# ---------------------------------------------------------------------------
class RegisterRequest(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    workspace_name: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    name: str
    is_active: bool
    created_at: datetime


class WorkspaceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    slug: str
    role: str | None = None
    created_at: datetime


class WorkspaceCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
    workspace: WorkspaceResponse
    workspaces: list[WorkspaceResponse] = Field(default_factory=list)


class MeResponse(BaseModel):
    user: UserResponse
    active_workspace: WorkspaceResponse
    workspaces: list[WorkspaceResponse]


# ---------------------------------------------------------------------------
# Projects & API Keys
# ---------------------------------------------------------------------------
class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    environment: str = Field(default="development", max_length=40)
    replay_webhook_url: str | None = Field(default=None, max_length=500)
    redaction_keys: list[str] = Field(default_factory=list)


class ProjectUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    environment: str | None = Field(default=None, max_length=40)
    replay_webhook_url: str | None = Field(default=None, max_length=500)
    redaction_keys: list[str] | None = None


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    name: str
    slug: str
    description: str | None
    environment: str
    replay_webhook_url: str | None
    redaction_keys: list[str]
    created_at: datetime
    trace_count: int = 0
    error_count: int = 0


class APIKeyCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    scopes: list[str] = Field(default_factory=lambda: ["traces:ingest", "traces:read"])


class APIKeyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    project_id: str
    workspace_id: str
    name: str
    key_prefix: str
    scopes: list[str] = Field(default_factory=list)
    is_active: bool
    last_used_at: datetime | None
    created_at: datetime


class APIKeyCreatedResponse(APIKeyResponse):
    raw_key: str


# ---------------------------------------------------------------------------
# Traces & Spans
# ---------------------------------------------------------------------------
class SpanIngestInput(BaseModel):
    id: str | None = Field(default=None, max_length=128)
    parent_span_id: str | None = Field(default=None, max_length=128)
    name: str = Field(min_length=1, max_length=200)
    span_type: str = Field(default="function", max_length=40)
    status: str = Field(default="success", max_length=32)
    start_time: datetime
    end_time: datetime | None = None
    duration_ms: float | None = Field(default=None, ge=0)
    input_data: Any | None = None
    output_data: Any | None = None
    error_type: str | None = Field(default=None, max_length=160)
    error_message: str | None = None
    error_traceback: str | None = None
    model_name: str | None = Field(default=None, max_length=120)
    tool_name: str | None = Field(default=None, max_length=120)
    tokens_in: int | None = Field(default=None, ge=0)
    tokens_out: int | None = Field(default=None, ge=0)
    metadata_json: dict[str, Any] = Field(default_factory=dict)


class TraceIngestRequest(BaseModel):
    project_id: str | None = None
    external_trace_id: str | None = Field(default=None, max_length=128)
    idempotency_key: str | None = Field(default=None, max_length=128)
    agent_name: str | None = Field(default=None, max_length=160)
    agent_version: str | None = Field(default=None, max_length=64)
    session_id: str | None = Field(default=None, max_length=128)
    name: str = Field(min_length=1, max_length=200)
    status: str = Field(default="success", max_length=32)
    start_time: datetime
    end_time: datetime | None = None
    duration_ms: float | None = Field(default=None, ge=0)
    input_data: Any | None = None
    output_data: Any | None = None
    error_type: str | None = Field(default=None, max_length=160)
    error_message: str | None = None
    error_traceback: str | None = None
    model_name: str | None = Field(default=None, max_length=120)
    total_tokens: int | None = Field(default=None, ge=0)
    metadata_json: dict[str, Any] = Field(default_factory=dict)
    tags: list[str] = Field(default_factory=list)
    spans: list[SpanIngestInput] = Field(default_factory=list)


class SpanResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    trace_id: str
    parent_span_id: str | None
    name: str
    span_type: str
    status: str
    start_time: datetime
    end_time: datetime | None
    duration_ms: float | None
    input_data: Any | None
    output_data: Any | None
    error_type: str | None
    error_message: str | None
    error_traceback: str | None
    model_name: str | None
    tool_name: str | None
    tokens_in: int | None
    tokens_out: int | None
    metadata_json: dict[str, Any]


class TraceSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    project_id: str
    project_name: str | None = None
    external_trace_id: str | None
    agent_name: str | None = None
    agent_version: str | None = None
    session_id: str | None = None
    name: str
    status: str
    start_time: datetime
    end_time: datetime | None
    duration_ms: float | None
    error_type: str | None
    error_message: str | None
    model_name: str | None
    total_tokens: int | None
    estimated_cost_usd: float | None = None
    detected_language: str | None = None
    tags: list[str]
    span_count: int = 0
    error_span_count: int = 0
    tools_used: list[str] = Field(default_factory=list)
    created_at: datetime


class TraceDetailResponse(TraceSummaryResponse):
    input_data: Any | None
    output_data: Any | None
    error_traceback: str | None
    metadata_json: dict[str, Any]
    spans: list[SpanResponse] = Field(default_factory=list)


class TraceListResponse(BaseModel):
    items: list[TraceSummaryResponse]
    total: int
    page: int
    page_size: int
    total_pages: int


class TraceIngestResponse(BaseModel):
    trace_id: str
    external_trace_id: str | None
    status: str
    span_count: int
    redacted: bool = True
    deduplicated: bool = False


# ---------------------------------------------------------------------------
# Dashboard Metrics
# ---------------------------------------------------------------------------
class DailyTrendPoint(BaseModel):
    date: str
    total: int
    success: int
    error: int
    avg_duration_ms: float


class ErrorDistributionItem(BaseModel):
    label: str
    count: int
    category: str


class ProjectSummaryItem(BaseModel):
    id: str
    name: str
    environment: str
    trace_count: int
    error_count: int
    success_rate: float


class DashboardMetricsResponse(BaseModel):
    total_traces: int
    success_count: int
    error_count: int
    timeout_count: int
    running_count: int
    success_rate: float
    failure_rate: float = 0.0
    tool_failure_rate: float = 0.0
    avg_duration_ms: float
    p95_duration_ms: float
    p99_duration_ms: float = 0.0
    total_tokens: int = 0
    estimated_cost_usd: float = 0.0
    total_spans: int
    error_distribution: list[ErrorDistributionItem]
    daily_trend: list[DailyTrendPoint]
    recent_traces: list[TraceSummaryResponse]
    projects_summary: list[ProjectSummaryItem]
    available_models: list[str]
    available_tools: list[str]


# ---------------------------------------------------------------------------
# Failure Intelligence
# ---------------------------------------------------------------------------
class FindingEvidence(BaseModel):
    field: str
    value: Any


class AnalysisFinding(BaseModel):
    id: str
    rule_id: str
    title: str
    severity: Severity
    category: str
    affected_span_id: str | None = None
    affected_span_name: str | None = None
    evidence: list[FindingEvidence]
    possible_explanation: str
    suggested_action: str


class AIAnalysisResult(BaseModel):
    provider: str
    model: str | None = None
    available: bool
    status: str
    summary: str | None = None
    hypotheses: list[str] = Field(default_factory=list)
    recommended_checks: list[str] = Field(default_factory=list)
    disclaimer: str = (
        "AI-generated explanations are grounded hypotheses based on recorded trace data, "
        "not confirmed root causes."
    )


class TraceAnalysisRequest(BaseModel):
    use_ai: bool = False


class TraceAnalysisResponse(BaseModel):
    trace_id: str
    trace_name: str
    trace_status: str
    finding_count: int
    findings: list[AnalysisFinding]
    ai_analysis: AIAnalysisResult | None = None
    analyzed_at: datetime


# ---------------------------------------------------------------------------
# Trace Diff
# ---------------------------------------------------------------------------
class TraceDiffRequest(BaseModel):
    trace_a_id: str
    trace_b_id: str


class FieldChange(BaseModel):
    path: str
    change_type: Literal["added", "removed", "changed"]
    before: Any = None
    after: Any = None


class SpanDiffItem(BaseModel):
    key: str
    span_name: str
    span_type: str
    change_status: Literal["unchanged", "modified", "added", "removed"]
    status_a: str | None = None
    status_b: str | None = None
    duration_a_ms: float | None = None
    duration_b_ms: float | None = None
    duration_delta_ms: float | None = None
    tool_a: str | None = None
    tool_b: str | None = None
    model_a: str | None = None
    model_b: str | None = None
    error_a: str | None = None
    error_b: str | None = None
    input_changes: list[FieldChange] = Field(default_factory=list)
    output_changes: list[FieldChange] = Field(default_factory=list)


class TraceDiffResponse(BaseModel):
    trace_a: TraceSummaryResponse
    trace_b: TraceSummaryResponse
    duration_delta_ms: float | None
    status_changed: bool
    span_count_delta: int
    error_count_delta: int
    tools_added: list[str]
    tools_removed: list[str]
    path_summary: list[str]
    input_changes: list[FieldChange]
    output_changes: list[FieldChange]
    span_diffs: list[SpanDiffItem]


# ---------------------------------------------------------------------------
# Replay Studio
# ---------------------------------------------------------------------------
class SpanOverride(BaseModel):
    status: str | None = None
    output_data: Any | None = None
    error_message: str | None = None
    duration_ms: float | None = Field(default=None, ge=0)


class ReplayRequest(BaseModel):
    mode: ReplayMode
    input_overrides: dict[str, Any] | None = None
    span_overrides: dict[str, SpanOverride] = Field(default_factory=dict)
    confirm_live_execution: bool = False
    notes: str | None = Field(default=None, max_length=1000)


class ReplayRecordResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    project_id: str
    source_trace_id: str
    mode: str
    executed_live: bool
    overrides_json: dict[str, Any]
    result_timeline_json: list[dict[str, Any]]
    diff_summary_json: dict[str, Any]
    status: str
    notes: str | None
    created_at: datetime


# ---------------------------------------------------------------------------
# Regression Lab
# ---------------------------------------------------------------------------
class RegressionExpectations(BaseModel):
    expect_status: str = "success"
    max_duration_ms: float | None = Field(default=None, ge=0)
    forbid_error_types: list[str] = Field(default_factory=list)
    require_all_tools_succeed: bool = True
    required_output_keys: list[str] = Field(default_factory=list)
    output_contains: list[str] = Field(default_factory=list)
    min_spans: int | None = Field(default=None, ge=0)


class RegressionCreateRequest(BaseModel):
    project_id: str
    name: str = Field(min_length=1, max_length=160)
    description: str | None = None
    target_trace_name: str | None = None
    source_trace_id: str | None = None
    expectations: RegressionExpectations = Field(default_factory=RegressionExpectations)


class RegressionFromTraceRequest(BaseModel):
    name: str | None = Field(default=None, max_length=160)
    description: str | None = None
    max_duration_ms: float | None = Field(default=None, ge=0)


class RegressionUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = None
    target_trace_name: str | None = None
    expectations: RegressionExpectations | None = None
    is_active: bool | None = None


class RegressionRunRequest(BaseModel):
    trace_id: str | None = None


class RegressionRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    regression_test_id: str
    workspace_id: str
    evaluated_trace_id: str | None
    passed: bool
    assertion_results_json: list[dict[str, Any]]
    summary: str
    created_at: datetime


class RegressionTestResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    project_id: str
    source_trace_id: str | None
    name: str
    description: str | None
    target_trace_name: str | None
    expectations_json: dict[str, Any]
    is_active: bool
    created_at: datetime
    updated_at: datetime
    latest_run: RegressionRunResponse | None = None
    run_count: int = 0
    fail_count: int = 0


# ---------------------------------------------------------------------------
# Evaluation Lab
# ---------------------------------------------------------------------------
CriterionType = Literal[
    "output_presence",
    "expected_output_contains",
    "tool_execution_success",
    "max_duration_ms",
    "no_errors",
    "required_output_fields",
    "gemini_rubric",
]


class EvaluationCriterion(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    type: CriterionType
    config: dict[str, Any] = Field(default_factory=dict)
    weight: float = Field(default=1.0, gt=0)


class EvaluationCreateRequest(BaseModel):
    project_id: str
    name: str = Field(min_length=1, max_length=160)
    description: str | None = None
    criteria: list[EvaluationCriterion] = Field(min_length=1)
    use_ai_judge: bool = False


class EvaluationUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = None
    criteria: list[EvaluationCriterion] | None = None
    use_ai_judge: bool | None = None


class EvaluationRunRequest(BaseModel):
    trace_ids: list[str] | None = None
    limit: int = Field(default=20, ge=1, le=200)


class EvaluationRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    evaluation_id: str
    workspace_id: str
    status: str
    total_traces: int
    passed_traces: int
    average_score: float
    results_json: list[dict[str, Any]]
    created_at: datetime


class EvaluationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    project_id: str
    name: str
    description: str | None
    criteria_json: list[dict[str, Any]]
    use_ai_judge: bool
    created_at: datetime
    updated_at: datetime
    latest_run: EvaluationRunResponse | None = None
    run_count: int = 0


class EvaluationCompareResponse(BaseModel):
    evaluation_id: str
    run_a: EvaluationRunResponse
    run_b: EvaluationRunResponse
    score_delta: float
    pass_rate_a: float
    pass_rate_b: float
    pass_rate_delta: float
    per_trace_changes: list[dict[str, Any]]
