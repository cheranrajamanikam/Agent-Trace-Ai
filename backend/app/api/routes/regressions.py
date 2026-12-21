from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import AuthContext, get_auth_context
from app.database.session import get_db
from app.models.entities import Project, RegressionRun, RegressionTest, Trace
from app.schemas.schemas import (
    RegressionCreateRequest,
    RegressionFromTraceRequest,
    RegressionRunRequest,
    RegressionRunResponse,
    RegressionTestResponse,
    RegressionUpdateRequest,
)
from app.services.regression_service import build_expectations_from_trace, run_regression_test

router = APIRouter(prefix="/api/v1/regressions", tags=["regressions"])


def _serialize_test(test: RegressionTest) -> RegressionTestResponse:
    runs = test.runs or []
    latest = RegressionRunResponse.model_validate(runs[0]) if runs else None
    fail_count = sum(1 for r in runs if not r.passed)
    return RegressionTestResponse(
        id=test.id,
        workspace_id=test.workspace_id,
        project_id=test.project_id,
        source_trace_id=test.source_trace_id,
        name=test.name,
        description=test.description,
        target_trace_name=test.target_trace_name,
        expectations_json=test.expectations_json or {},
        is_active=test.is_active,
        created_at=test.created_at,
        updated_at=test.updated_at,
        latest_run=latest,
        run_count=len(runs),
        fail_count=fail_count,
    )


def _get_test(db: Session, workspace_id: str, test_id: str) -> RegressionTest:
    test = db.execute(
        select(RegressionTest)
        .options(selectinload(RegressionTest.runs))
        .where(RegressionTest.id == test_id, RegressionTest.workspace_id == workspace_id)
    ).scalar_one_or_none()
    if not test:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Regression test not found."
        )
    return test


@router.get("", response_model=list[RegressionTestResponse])
def list_regressions(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[RegressionTestResponse]:
    stmt = (
        select(RegressionTest)
        .options(selectinload(RegressionTest.runs))
        .where(RegressionTest.workspace_id == auth.workspace.id)
    )
    if project_id:
        stmt = stmt.where(RegressionTest.project_id == project_id)
    tests = db.execute(stmt.order_by(RegressionTest.updated_at.desc())).scalars().all()
    return [_serialize_test(t) for t in tests]


@router.post("", response_model=RegressionTestResponse, status_code=status.HTTP_201_CREATED)
def create_regression(
    payload: RegressionCreateRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> RegressionTestResponse:
    project = db.execute(
        select(Project).where(
            Project.id == payload.project_id, Project.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    test = RegressionTest(
        workspace_id=auth.workspace.id,
        project_id=project.id,
        source_trace_id=payload.source_trace_id,
        name=payload.name.strip(),
        description=payload.description,
        target_trace_name=payload.target_trace_name,
        expectations_json=payload.expectations.model_dump(),
        is_active=True,
    )
    db.add(test)
    db.commit()
    return _serialize_test(_get_test(db, auth.workspace.id, test.id))


@router.post(
    "/from-trace/{trace_id}",
    response_model=RegressionTestResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_regression_from_trace(
    trace_id: str,
    payload: RegressionFromTraceRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> RegressionTestResponse:
    trace = db.execute(
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.id == trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")

    expectations = build_expectations_from_trace(trace, max_duration_ms=payload.max_duration_ms)
    test_name = (payload.name or f"Regression: {trace.name}").strip()[:160]
    desc = payload.description or (
        f"Auto-generated from trace '{trace.name}' (status={trace.status}, "
        f"error_type={trace.error_type or 'none'})."
    )

    test = RegressionTest(
        workspace_id=auth.workspace.id,
        project_id=trace.project_id,
        source_trace_id=trace.id,
        name=test_name,
        description=desc,
        target_trace_name=trace.name,
        expectations_json=expectations.model_dump(),
        is_active=True,
    )
    db.add(test)
    db.commit()
    return _serialize_test(_get_test(db, auth.workspace.id, test.id))


@router.patch("/{test_id}", response_model=RegressionTestResponse)
def update_regression(
    test_id: str,
    payload: RegressionUpdateRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> RegressionTestResponse:
    test = _get_test(db, auth.workspace.id, test_id)
    if payload.name is not None:
        test.name = payload.name.strip()
    if payload.description is not None:
        test.description = payload.description
    if payload.target_trace_name is not None:
        test.target_trace_name = payload.target_trace_name
    if payload.expectations is not None:
        test.expectations_json = payload.expectations.model_dump()
    if payload.is_active is not None:
        test.is_active = payload.is_active
    db.commit()
    return _serialize_test(_get_test(db, auth.workspace.id, test.id))


@router.delete("/{test_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_regression(
    test_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> Response:
    test = _get_test(db, auth.workspace.id, test_id)
    db.delete(test)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{test_id}/run", response_model=RegressionRunResponse, status_code=status.HTTP_201_CREATED)
def run_regression(
    test_id: str,
    payload: RegressionRunRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> RegressionRunResponse:
    test = _get_test(db, auth.workspace.id, test_id)

    trace: Trace | None = None
    if payload.trace_id:
        trace = db.execute(
            select(Trace)
            .options(selectinload(Trace.spans))
            .where(Trace.id == payload.trace_id, Trace.workspace_id == auth.workspace.id)
        ).scalar_one_or_none()
    elif test.target_trace_name:
        trace = (
            db.execute(
                select(Trace)
                .options(selectinload(Trace.spans))
                .where(
                    Trace.workspace_id == auth.workspace.id,
                    Trace.project_id == test.project_id,
                    Trace.name == test.target_trace_name,
                )
                .order_by(Trace.start_time.desc())
            )
            .scalars()
            .first()
        )
    elif test.source_trace_id:
        trace = db.execute(
            select(Trace)
            .options(selectinload(Trace.spans))
            .where(Trace.id == test.source_trace_id, Trace.workspace_id == auth.workspace.id)
        ).scalar_one_or_none()

    if not trace:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No matching trace found to evaluate this regression test.",
        )

    run = run_regression_test(db, test, trace)
    return RegressionRunResponse.model_validate(run)


@router.get("/{test_id}/runs", response_model=list[RegressionRunResponse])
def list_regression_runs(
    test_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[RegressionRunResponse]:
    _get_test(db, auth.workspace.id, test_id)
    runs = (
        db.execute(
            select(RegressionRun)
            .where(
                RegressionRun.regression_test_id == test_id,
                RegressionRun.workspace_id == auth.workspace.id,
            )
            .order_by(RegressionRun.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [RegressionRunResponse.model_validate(r) for r in runs]
