from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context
from app.core.security import generate_api_key
from app.database.session import get_db
from app.models.entities import APIKey, Project, Trace
from app.schemas.schemas import (
    APIKeyCreatedResponse,
    APIKeyCreateRequest,
    APIKeyResponse,
    ProjectCreateRequest,
    ProjectResponse,
    ProjectUpdateRequest,
)
from app.services.trace_service import slugify

router = APIRouter(prefix="/api/v1/projects", tags=["projects"])


def _get_workspace_project(db: Session, workspace_id: str, project_id: str) -> Project:
    project = db.execute(
        select(Project).where(Project.id == project_id, Project.workspace_id == workspace_id)
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    return project


def _project_response(db: Session, project: Project) -> ProjectResponse:
    total = int(
        db.execute(select(func.count(Trace.id)).where(Trace.project_id == project.id)).scalar_one()
    )
    errors = int(
        db.execute(
            select(func.count(Trace.id)).where(
                Trace.project_id == project.id,
                Trace.status.in_(["error", "timeout"]),
            )
        ).scalar_one()
    )
    return ProjectResponse(
        id=project.id,
        workspace_id=project.workspace_id,
        name=project.name,
        slug=project.slug,
        description=project.description,
        environment=project.environment,
        replay_webhook_url=project.replay_webhook_url,
        redaction_keys=project.redaction_keys or [],
        created_at=project.created_at,
        trace_count=total,
        error_count=errors,
    )


@router.get("", response_model=list[ProjectResponse])
def list_projects(
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[ProjectResponse]:
    projects = (
        db.execute(
            select(Project)
            .where(Project.workspace_id == auth.workspace.id)
            .order_by(Project.created_at.asc())
        )
        .scalars()
        .all()
    )
    return [_project_response(db, p) for p in projects]


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreateRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    base_slug = slugify(payload.name)
    slug = base_slug
    exists = db.execute(
        select(Project).where(Project.workspace_id == auth.workspace.id, Project.slug == slug)
    ).scalar_one_or_none()
    if exists:
        slug = f"{base_slug}-{uuid.uuid4().hex[:5]}"

    project = Project(
        workspace_id=auth.workspace.id,
        name=payload.name.strip(),
        slug=slug,
        description=payload.description,
        environment=payload.environment.strip() or "development",
        replay_webhook_url=(payload.replay_webhook_url or "").strip() or None,
        redaction_keys=[k.strip() for k in payload.redaction_keys if k.strip()],
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return _project_response(db, project)


@router.get("/{project_id}", response_model=ProjectResponse)
def get_project(
    project_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    project = _get_workspace_project(db, auth.workspace.id, project_id)
    return _project_response(db, project)


@router.patch("/{project_id}", response_model=ProjectResponse)
def update_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    project = _get_workspace_project(db, auth.workspace.id, project_id)
    if payload.name is not None:
        project.name = payload.name.strip()
    if payload.description is not None:
        project.description = payload.description
    if payload.environment is not None:
        project.environment = payload.environment.strip() or project.environment
    if payload.replay_webhook_url is not None:
        project.replay_webhook_url = payload.replay_webhook_url.strip() or None
    if payload.redaction_keys is not None:
        project.redaction_keys = [k.strip() for k in payload.redaction_keys if k.strip()]
    db.commit()
    db.refresh(project)
    return _project_response(db, project)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> Response:
    project = _get_workspace_project(db, auth.workspace.id, project_id)
    db.delete(project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{project_id}/api-keys", response_model=list[APIKeyResponse])
def list_api_keys(
    project_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[APIKeyResponse]:
    _get_workspace_project(db, auth.workspace.id, project_id)
    keys = (
        db.execute(
            select(APIKey)
            .where(APIKey.project_id == project_id, APIKey.workspace_id == auth.workspace.id)
            .order_by(APIKey.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [APIKeyResponse.model_validate(k) for k in keys]


@router.post(
    "/{project_id}/api-keys",
    response_model=APIKeyCreatedResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_api_key(
    project_id: str,
    payload: APIKeyCreateRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> APIKeyCreatedResponse:
    project = _get_workspace_project(db, auth.workspace.id, project_id)
    raw_key, key_prefix, key_hash = generate_api_key()
    api_key = APIKey(
        project_id=project.id,
        workspace_id=auth.workspace.id,
        name=payload.name.strip(),
        key_prefix=key_prefix,
        key_hash=key_hash,
        scopes=list(dict.fromkeys(payload.scopes or ["traces:ingest", "traces:read"])),
        is_active=True,
    )
    db.add(api_key)
    db.commit()
    db.refresh(api_key)
    return APIKeyCreatedResponse(
        **APIKeyResponse.model_validate(api_key).model_dump(),
        raw_key=raw_key,
    )


@router.delete("/{project_id}/api-keys/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_api_key(
    project_id: str,
    key_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> Response:
    _get_workspace_project(db, auth.workspace.id, project_id)
    api_key = db.execute(
        select(APIKey).where(
            APIKey.id == key_id,
            APIKey.project_id == project_id,
            APIKey.workspace_id == auth.workspace.id,
        )
    ).scalar_one_or_none()
    if not api_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="API key not found.")
    db.delete(api_key)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
