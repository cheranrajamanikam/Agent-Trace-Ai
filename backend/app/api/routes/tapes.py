from __future__ import annotations

import hashlib
import json
import re
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import (
    AuthContext,
    get_auth_context,
    require_permission,
    resolve_ingestion_project,
)
from app.core.events import emit_domain_event
from app.core.redaction import redact_data
from app.database.session import get_db
from app.models.entities import Project, TapeRecord, TapeRerunRecord, Trace
from app.services.divergence_service import compute_first_wrong_turn, spans_to_steps

router = APIRouter(prefix="/api/v1/tapes", tags=["tapes"])


class TapeIngestRequest(BaseModel):
    project_id: str | None = None
    trace_id: str | None = None
    tape: dict[str, Any]


class TapeForkRequest(BaseModel):
    step_index: int = Field(ge=0)
    override_response: Any = None
    notes: str | None = None


class FirstWrongTurnRequest(BaseModel):
    good_tape_id: str | None = None
    bad_tape_id: str | None = None
    good_trace_id: str | None = None
    bad_trace_id: str | None = None


class GenerateTestRequest(BaseModel):
    test_name: str | None = None
    target_module: str = "my_agent"
    target_callable: str = "run_agent"
    expect_no_error: bool = True


class RerunLogRequest(BaseModel):
    passed: bool
    mismatch_step_index: int | None = None
    error_type: str | None = None
    error_message: str | None = None
    diff_json: list[dict[str, Any]] = Field(default_factory=list)
    steps_replayed: int = 0
    steps_live: int = 0
    fork_step_index: int | None = None
    allow_live_after_fork: bool = False
    duration_ms: float = 0.0
    cost_usd: float = 0.0


def _serialize_tape(t: TapeRecord) -> dict[str, Any]:
    return {
        "id": t.id,
        "workspace_id": t.workspace_id,
        "project_id": t.project_id,
        "trace_id": t.trace_id,
        "parent_tape_id": t.parent_tape_id,
        "fork_step_index": t.fork_step_index,
        "agent_name": t.agent_name,
        "status": t.status,
        "error_type": t.error_type,
        "error_message": t.error_message,
        "input": t.input_data,
        "output": t.output_data,
        "steps": t.steps_json or [],
        "step_count": len(t.steps_json or []),
        "metadata": t.metadata_json or {},
        "total_duration_ms": t.total_duration_ms,
        "total_tokens": t.total_tokens,
        "total_cost_usd": t.total_cost_usd,
        "schema_version": t.schema_version,
        "digest": t.digest,
        "created_at": t.created_at.isoformat(),
    }


def _digest(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _safe_slug(name: str) -> str:
    return re.sub(r"[^a-zA-Z0-9]+", "_", name.strip().lower()).strip("_") or "agent_case"


@router.post("/ingest", status_code=status.HTTP_201_CREATED)
def ingest_tape(
    payload: TapeIngestRequest,
    x_api_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project = resolve_ingestion_project(
        project_id=payload.project_id,
        x_api_key=x_api_key,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        db=db,
    )
    extra = project.redaction_keys or []
    raw_tape = redact_data(payload.tape, extra_keys=extra)
    steps = raw_tape.get("steps") or []
    record = TapeRecord(
        workspace_id=project.workspace_id,
        project_id=project.id,
        trace_id=payload.trace_id,
        parent_tape_id=raw_tape.get("parent_tape_id"),
        fork_step_index=raw_tape.get("fork_step_index"),
        agent_name=str(raw_tape.get("agent_name") or "agent")[:160],
        status=str(raw_tape.get("status") or "success").lower(),
        error_type=raw_tape.get("error_type"),
        error_message=raw_tape.get("error_message"),
        input_data=raw_tape.get("input"),
        output_data=raw_tape.get("output"),
        steps_json=steps,
        metadata_json=raw_tape.get("metadata") or {},
        total_duration_ms=float(raw_tape.get("total_duration_ms") or 0.0),
        total_tokens=int(raw_tape.get("total_tokens") or 0),
        total_cost_usd=float(raw_tape.get("total_cost_usd") or 0.0),
        schema_version=str(raw_tape.get("schema_version") or "1.0"),
        digest=_digest(raw_tape),
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    emit_domain_event(
        db,
        project.workspace_id,
        "tape.recorded",
        {"tape_id": record.id, "agent_name": record.agent_name, "status": record.status},
        project_id=project.id,
    )
    return _serialize_tape(record)


@router.get("")
def list_tapes(
    project_id: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(TapeRecord).where(TapeRecord.workspace_id == auth.workspace.id)
    if project_id:
        stmt = stmt.where(TapeRecord.project_id == project_id)
    if status_filter:
        stmt = stmt.where(TapeRecord.status == status_filter.lower())
    rows = db.execute(stmt.order_by(TapeRecord.created_at.desc()).limit(100)).scalars().all()
    return [_serialize_tape(r) for r in rows]


@router.post("/from-trace/{trace_id}", status_code=status.HTTP_201_CREATED)
def create_tape_from_trace(
    trace_id: str,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    trace = db.execute(
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.id == trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")

    project = db.get(Project, trace.project_id)
    extra = project.redaction_keys if project else []
    steps = spans_to_steps(trace.spans or [])
    tape_data = {
        "schema_version": "1.0",
        "agent_name": trace.agent_name or trace.name,
        "status": trace.status,
        "input": trace.input_data,
        "output": trace.output_data,
        "steps": steps,
    }
    record = TapeRecord(
        workspace_id=trace.workspace_id,
        project_id=trace.project_id,
        trace_id=trace.id,
        agent_name=trace.agent_name or trace.name,
        status=trace.status,
        error_type=trace.error_type,
        error_message=trace.error_message,
        input_data=redact_data(trace.input_data, extra_keys=extra),
        output_data=redact_data(trace.output_data, extra_keys=extra),
        steps_json=redact_data(steps, extra_keys=extra),
        metadata_json={"source_trace_id": trace.id, "from_trace": True},
        total_duration_ms=float(trace.duration_ms or 0.0),
        total_tokens=int(trace.total_tokens or 0),
        total_cost_usd=float(trace.estimated_cost_usd or 0.0),
        schema_version="1.0",
        digest=_digest(tape_data),
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return _serialize_tape(record)


@router.get("/{tape_id}")
def get_tape(
    tape_id: str,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.execute(
        select(TapeRecord).where(
            TapeRecord.id == tape_id, TapeRecord.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tape not found.")
    reruns = (
        db.execute(
            select(TapeRerunRecord)
            .where(TapeRerunRecord.tape_id == row.id)
            .order_by(TapeRerunRecord.created_at.desc())
            .limit(20)
        )
        .scalars()
        .all()
    )
    data = _serialize_tape(row)
    data["reruns"] = [
        {
            "id": r.id,
            "passed": r.passed,
            "mismatch_step_index": r.mismatch_step_index,
            "error_type": r.error_type,
            "error_message": r.error_message,
            "steps_replayed": r.steps_replayed,
            "steps_live": r.steps_live,
            "fork_step_index": r.fork_step_index,
            "duration_ms": r.duration_ms,
            "cost_usd": r.cost_usd,
            "created_at": r.created_at.isoformat(),
        }
        for r in reruns
    ]
    return data


@router.post("/{tape_id}/fork", status_code=status.HTTP_201_CREATED)
def fork_tape(
    tape_id: str,
    payload: TapeForkRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    parent = db.execute(
        select(TapeRecord).where(
            TapeRecord.id == tape_id, TapeRecord.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not parent:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tape not found.")
    steps = list(parent.steps_json or [])
    if payload.step_index >= len(steps):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"step_index {payload.step_index} out of range (tape has {len(steps)} steps).",
        )
    project = db.get(Project, parent.project_id)
    extra = project.redaction_keys if project else []

    new_steps = [dict(s) for s in steps]
    target = dict(new_steps[payload.step_index])
    target["response"] = redact_data(payload.override_response, extra_keys=extra)
    target["error_type"] = None
    target["error_message"] = None
    target_meta = dict(target.get("metadata") or {})
    target_meta["fork_override"] = True
    target["metadata"] = target_meta
    new_steps[payload.step_index] = target

    forked = TapeRecord(
        workspace_id=parent.workspace_id,
        project_id=parent.project_id,
        trace_id=parent.trace_id,
        parent_tape_id=parent.id,
        fork_step_index=payload.step_index,
        agent_name=parent.agent_name,
        status="forked",
        input_data=parent.input_data,
        output_data=parent.output_data,
        steps_json=new_steps,
        metadata_json={
            **(parent.metadata_json or {}),
            "forked_from": parent.id,
            "fork_step_index": payload.step_index,
            "notes": payload.notes,
        },
        total_duration_ms=parent.total_duration_ms,
        total_tokens=parent.total_tokens,
        total_cost_usd=parent.total_cost_usd,
        schema_version=parent.schema_version,
        digest=_digest({"steps": new_steps, "parent": parent.id}),
    )
    db.add(forked)
    db.commit()
    db.refresh(forked)
    return _serialize_tape(forked)


@router.post("/{tape_id}/generate-test")
def generate_test_bundle(
    tape_id: str,
    payload: GenerateTestRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.execute(
        select(TapeRecord).where(
            TapeRecord.id == tape_id, TapeRecord.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tape not found.")

    slug = _safe_slug(payload.test_name or row.agent_name)
    fn_name = slug if slug.startswith("test_") else f"test_failtape_{slug}"
    fixture_filename = f"{slug}.tape.json"
    test_filename = f"{fn_name}.py"

    tape_fixture = {
        "schema_version": row.schema_version,
        "tape_id": row.id,
        "agent_name": row.agent_name,
        "status": row.status,
        "input": row.input_data,
        "output": row.output_data,
        "error_type": row.error_type,
        "error_message": row.error_message,
        "total_duration_ms": row.total_duration_ms,
        "total_tokens": row.total_tokens,
        "total_cost_usd": row.total_cost_usd,
        "metadata": row.metadata_json or {},
        "steps": row.steps_json or [],
    }
    assertion_line = (
        '    assert result.passed, f"Diverged at step {result.mismatch_step_index}: {result.error_message}"\n'
        '    assert result.error is None, f"Agent raised unexpectedly: {result.error}"'
        if payload.expect_no_error
        else "    assert result is not None"
    )
    pytest_code = f'''"""Auto-generated FailTape offline regression test.

Source tape ID: {row.id}
Agent: {row.agent_name}
Original status: {row.status}
Original error: {row.error_type or "none"}

Run offline (outbound network blocked automatically):
    pytest {test_filename}
"""
from __future__ import annotations

from pathlib import Path

from failtape.rerun import rerun_with_tape
from failtape.tape import Tape

# Replace with your actual agent entrypoint:
# from {payload.target_module} import {payload.target_callable}


def {payload.target_callable}(input_data, player):
    raise NotImplementedError("Wire {payload.target_module}.{payload.target_callable} here.")


def {fn_name}() -> None:
    tape = Tape.load(Path(__file__).parent / "{fixture_filename}")
    result = rerun_with_tape(
        lambda player: {payload.target_callable}(tape.input_data, player),
        tape,
        strict_args=True,
        block_network=True,
    )
{assertion_line}
'''
    return {
        "tape_id": row.id,
        "test_filename": test_filename,
        "fixture_filename": fixture_filename,
        "pytest_code": pytest_code,
        "tape_json": json.dumps(tape_fixture, indent=2, default=str),
    }


@router.get("/{tape_id}/export")
def export_tape(
    tape_id: str,
    fmt: str = Query(default="json", alias="format", pattern="^(json|zstd)$"),
    auth: AuthContext = Depends(require_permission("traces:export")),
    db: Session = Depends(get_db),
) -> Response:
    row = db.execute(
        select(TapeRecord).where(
            TapeRecord.id == tape_id, TapeRecord.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tape not found.")
    raw = json.dumps(_serialize_tape(row), indent=2, default=str).encode("utf-8")
    if fmt == "zstd":
        try:
            import zstandard as zstd  # type: ignore[import-not-found]
        except ImportError as exc:
            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail="zstandard package is not installed on the server. Export with format=json.",
            ) from exc
        compressed = zstd.ZstdCompressor(level=3).compress(raw)
        return Response(
            content=compressed,
            media_type="application/zstd",
            headers={"Content-Disposition": f'attachment; filename="{row.id}.tape.zst"'},
        )
    return Response(
        content=raw,
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{row.id}.tape.json"'},
    )


@router.post("/{tape_id}/reruns", status_code=status.HTTP_201_CREATED)
def record_tape_rerun(
    tape_id: str,
    payload: RerunLogRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.execute(
        select(TapeRecord).where(
            TapeRecord.id == tape_id, TapeRecord.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tape not found.")
    rerun = TapeRerunRecord(
        workspace_id=auth.workspace.id,
        tape_id=row.id,
        **payload.model_dump(),
    )
    db.add(rerun)
    db.commit()
    db.refresh(rerun)
    return {"id": rerun.id, "passed": rerun.passed, "created_at": rerun.created_at.isoformat()}


@router.post("/first-wrong-turn")
def first_wrong_turn_endpoint(
    payload: FirstWrongTurnRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if payload.good_tape_id and payload.bad_tape_id:
        good_t = db.execute(
            select(TapeRecord).where(
                TapeRecord.id == payload.good_tape_id, TapeRecord.workspace_id == auth.workspace.id
            )
        ).scalar_one_or_none()
        bad_t = db.execute(
            select(TapeRecord).where(
                TapeRecord.id == payload.bad_tape_id, TapeRecord.workspace_id == auth.workspace.id
            )
        ).scalar_one_or_none()
        if not good_t or not bad_t:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tape not found.")
        return {
            "source": "tapes",
            "good_id": good_t.id,
            "bad_id": bad_t.id,
            **compute_first_wrong_turn(good_t.steps_json or [], bad_t.steps_json or []),
        }

    if payload.good_trace_id and payload.bad_trace_id:
        good_tr = db.execute(
            select(Trace)
            .options(selectinload(Trace.spans))
            .where(Trace.id == payload.good_trace_id, Trace.workspace_id == auth.workspace.id)
        ).scalar_one_or_none()
        bad_tr = db.execute(
            select(Trace)
            .options(selectinload(Trace.spans))
            .where(Trace.id == payload.bad_trace_id, Trace.workspace_id == auth.workspace.id)
        ).scalar_one_or_none()
        if not good_tr or not bad_tr:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
        return {
            "source": "traces",
            "good_id": good_tr.id,
            "bad_id": bad_tr.id,
            **compute_first_wrong_turn(spans_to_steps(good_tr.spans or []), spans_to_steps(bad_tr.spans or [])),
        }

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Provide either (good_tape_id, bad_tape_id) or (good_trace_id, bad_trace_id).",
    )
