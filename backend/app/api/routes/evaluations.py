from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import AuthContext, get_auth_context
from app.database.session import get_db
from app.models.entities import Evaluation, EvaluationRun, Project, Trace
from app.schemas.schemas import (
    EvaluationCompareResponse,
    EvaluationCreateRequest,
    EvaluationResponse,
    EvaluationRunRequest,
    EvaluationRunResponse,
    EvaluationUpdateRequest,
)
from app.services.evaluation_service import run_evaluation

router = APIRouter(prefix="/api/v1/evaluations", tags=["evaluations"])


def _serialize_eval(ev: Evaluation) -> EvaluationResponse:
    runs = ev.runs or []
    latest = EvaluationRunResponse.model_validate(runs[0]) if runs else None
    return EvaluationResponse(
        id=ev.id,
        workspace_id=ev.workspace_id,
        project_id=ev.project_id,
        name=ev.name,
        description=ev.description,
        criteria_json=ev.criteria_json or [],
        use_ai_judge=ev.use_ai_judge,
        created_at=ev.created_at,
        updated_at=ev.updated_at,
        latest_run=latest,
        run_count=len(runs),
    )


def _get_eval(db: Session, workspace_id: str, eval_id: str) -> Evaluation:
    ev = db.execute(
        select(Evaluation)
        .options(selectinload(Evaluation.runs))
        .where(Evaluation.id == eval_id, Evaluation.workspace_id == workspace_id)
    ).scalar_one_or_none()
    if not ev:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evaluation not found.")
    return ev


@router.get("", response_model=list[EvaluationResponse])
def list_evaluations(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[EvaluationResponse]:
    stmt = (
        select(Evaluation)
        .options(selectinload(Evaluation.runs))
        .where(Evaluation.workspace_id == auth.workspace.id)
    )
    if project_id:
        stmt = stmt.where(Evaluation.project_id == project_id)
    items = db.execute(stmt.order_by(Evaluation.updated_at.desc())).scalars().all()
    return [_serialize_eval(ev) for ev in items]


@router.post("", response_model=EvaluationResponse, status_code=status.HTTP_201_CREATED)
def create_evaluation(
    payload: EvaluationCreateRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> EvaluationResponse:
    project = db.execute(
        select(Project).where(
            Project.id == payload.project_id, Project.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    ev = Evaluation(
        workspace_id=auth.workspace.id,
        project_id=project.id,
        name=payload.name.strip(),
        description=payload.description,
        criteria_json=[c.model_dump() for c in payload.criteria],
        use_ai_judge=payload.use_ai_judge,
    )
    db.add(ev)
    db.commit()
    return _serialize_eval(_get_eval(db, auth.workspace.id, ev.id))


@router.patch("/{eval_id}", response_model=EvaluationResponse)
def update_evaluation(
    eval_id: str,
    payload: EvaluationUpdateRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> EvaluationResponse:
    ev = _get_eval(db, auth.workspace.id, eval_id)
    if payload.name is not None:
        ev.name = payload.name.strip()
    if payload.description is not None:
        ev.description = payload.description
    if payload.criteria is not None:
        ev.criteria_json = [c.model_dump() for c in payload.criteria]
    if payload.use_ai_judge is not None:
        ev.use_ai_judge = payload.use_ai_judge
    db.commit()
    return _serialize_eval(_get_eval(db, auth.workspace.id, ev.id))


@router.delete("/{eval_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_evaluation(
    eval_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> Response:
    ev = _get_eval(db, auth.workspace.id, eval_id)
    db.delete(ev)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{eval_id}/run", response_model=EvaluationRunResponse, status_code=status.HTTP_201_CREATED)
async def execute_evaluation(
    eval_id: str,
    payload: EvaluationRunRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> EvaluationRunResponse:
    ev = _get_eval(db, auth.workspace.id, eval_id)

    stmt = (
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.workspace_id == auth.workspace.id, Trace.project_id == ev.project_id)
    )
    if payload.trace_ids:
        stmt = stmt.where(Trace.id.in_(payload.trace_ids))
    else:
        stmt = stmt.order_by(Trace.start_time.desc()).limit(payload.limit)

    traces = db.execute(stmt).scalars().all()
    if not traces:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No traces found in this project to evaluate.",
        )

    run = await run_evaluation(db, ev, list(traces))
    return EvaluationRunResponse.model_validate(run)


@router.get("/{eval_id}/runs", response_model=list[EvaluationRunResponse])
def list_evaluation_runs(
    eval_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[EvaluationRunResponse]:
    _get_eval(db, auth.workspace.id, eval_id)
    runs = (
        db.execute(
            select(EvaluationRun)
            .where(
                EvaluationRun.evaluation_id == eval_id,
                EvaluationRun.workspace_id == auth.workspace.id,
            )
            .order_by(EvaluationRun.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [EvaluationRunResponse.model_validate(r) for r in runs]


@router.get("/{eval_id}/compare", response_model=EvaluationCompareResponse)
def compare_evaluation_runs(
    eval_id: str,
    run_a_id: str = Query(...),
    run_b_id: str = Query(...),
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> EvaluationCompareResponse:
    _get_eval(db, auth.workspace.id, eval_id)
    run_a = db.execute(
        select(EvaluationRun).where(
            EvaluationRun.id == run_a_id,
            EvaluationRun.evaluation_id == eval_id,
            EvaluationRun.workspace_id == auth.workspace.id,
        )
    ).scalar_one_or_none()
    run_b = db.execute(
        select(EvaluationRun).where(
            EvaluationRun.id == run_b_id,
            EvaluationRun.evaluation_id == eval_id,
            EvaluationRun.workspace_id == auth.workspace.id,
        )
    ).scalar_one_or_none()
    if not run_a or not run_b:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Evaluation run not found."
        )

    pass_rate_a = round((run_a.passed_traces / run_a.total_traces) * 100.0, 1) if run_a.total_traces else 0.0
    pass_rate_b = round((run_b.passed_traces / run_b.total_traces) * 100.0, 1) if run_b.total_traces else 0.0

    map_a = {r.get("trace_id"): r for r in (run_a.results_json or [])}
    map_b = {r.get("trace_id"): r for r in (run_b.results_json or [])}
    all_ids = list(dict.fromkeys([*map_a.keys(), *map_b.keys()]))
    per_trace = []
    for tid in all_ids:
        ra = map_a.get(tid)
        rb = map_b.get(tid)
        per_trace.append(
            {
                "trace_id": tid,
                "trace_name": (rb or ra or {}).get("trace_name"),
                "score_a": ra.get("score") if ra else None,
                "score_b": rb.get("score") if rb else None,
                "passed_a": ra.get("passed") if ra else None,
                "passed_b": rb.get("passed") if rb else None,
                "score_delta": round((rb.get("score", 0) - ra.get("score", 0)), 3)
                if ra and rb
                else None,
            }
        )

    return EvaluationCompareResponse(
        evaluation_id=eval_id,
        run_a=EvaluationRunResponse.model_validate(run_a),
        run_b=EvaluationRunResponse.model_validate(run_b),
        score_delta=round(run_b.average_score - run_a.average_score, 3),
        pass_rate_a=pass_rate_a,
        pass_rate_b=pass_rate_b,
        pass_rate_delta=round(pass_rate_b - pass_rate_a, 1),
        per_trace_changes=per_trace,
    )
