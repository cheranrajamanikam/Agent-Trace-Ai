from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context
from app.core.security import create_access_token, hash_password, verify_password
from app.database.session import get_db
from app.models.entities import Project, User, Workspace, WorkspaceMember
from app.schemas.schemas import (
    AuthResponse,
    LoginRequest,
    MeResponse,
    RegisterRequest,
    UserResponse,
    WorkspaceCreateRequest,
    WorkspaceResponse,
)
from app.services.trace_service import slugify

router = APIRouter(prefix="/api/v1", tags=["auth"])


def _list_user_workspaces(db: Session, user_id: str) -> list[WorkspaceResponse]:
    rows = db.execute(
        select(Workspace, WorkspaceMember.role)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .where(WorkspaceMember.user_id == user_id)
        .order_by(Workspace.created_at.asc())
    ).all()
    return [
        WorkspaceResponse(
            id=ws.id,
            name=ws.name,
            slug=ws.slug,
            role=role,
            created_at=ws.created_at,
        )
        for ws, role in rows
    ]


@router.post("/auth/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)) -> AuthResponse:
    email_norm = payload.email.strip().lower()
    existing = db.execute(select(User).where(User.email == email_norm)).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with that email already exists.",
        )

    user = User(
        email=email_norm,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.flush()

    ws_name = (payload.workspace_name or f"{payload.name.strip()}'s Workspace").strip()
    ws_slug = f"{slugify(ws_name)}-{uuid.uuid4().hex[:6]}"
    workspace = Workspace(name=ws_name, slug=ws_slug)
    db.add(workspace)
    db.flush()

    membership = WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role="owner")
    db.add(membership)

    # Create one empty starter project so the user can generate an API key immediately.
    # No fake traces are ever seeded.
    default_project = Project(
        workspace_id=workspace.id,
        name="Default Agent Project",
        slug="default-agent-project",
        description="Starter project for your first instrumented AI agent.",
        environment="development",
        redaction_keys=[],
    )
    db.add(default_project)
    db.commit()
    db.refresh(user)
    db.refresh(workspace)

    token = create_access_token(subject=user.id, workspace_id=workspace.id)
    ws_resp = WorkspaceResponse(
        id=workspace.id,
        name=workspace.name,
        slug=workspace.slug,
        role="owner",
        created_at=workspace.created_at,
    )
    return AuthResponse(
        access_token=token,
        user=UserResponse.model_validate(user),
        workspace=ws_resp,
        workspaces=[ws_resp],
    )


@router.post("/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> AuthResponse:
    email_norm = payload.email.strip().lower()
    user = db.execute(select(User).where(User.email == email_norm)).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated.",
        )

    workspaces = _list_user_workspaces(db, user.id)
    active_ws = workspaces[0]
    token = create_access_token(subject=user.id, workspace_id=active_ws.id)
    return AuthResponse(
        access_token=token,
        user=UserResponse.model_validate(user),
        workspace=active_ws,
        workspaces=workspaces,
    )


@router.get("/auth/me", response_model=MeResponse)
def get_me(
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> MeResponse:
    workspaces = _list_user_workspaces(db, auth.user.id)
    active_ws = WorkspaceResponse(
        id=auth.workspace.id,
        name=auth.workspace.name,
        slug=auth.workspace.slug,
        role=auth.role,
        created_at=auth.workspace.created_at,
    )
    return MeResponse(
        user=UserResponse.model_validate(auth.user),
        active_workspace=active_ws,
        workspaces=workspaces,
    )


@router.get("/workspaces", response_model=list[WorkspaceResponse])
def list_workspaces(
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[WorkspaceResponse]:
    return _list_user_workspaces(db, auth.user.id)


@router.post("/workspaces", response_model=WorkspaceResponse, status_code=status.HTTP_201_CREATED)
def create_workspace(
    payload: WorkspaceCreateRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> WorkspaceResponse:
    ws_slug = f"{slugify(payload.name)}-{uuid.uuid4().hex[:6]}"
    workspace = Workspace(name=payload.name.strip(), slug=ws_slug)
    db.add(workspace)
    db.flush()

    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=auth.user.id, role="owner"))
    db.add(
        Project(
            workspace_id=workspace.id,
            name="Default Agent Project",
            slug="default-agent-project",
            description="Starter project for this workspace.",
            environment="development",
            redaction_keys=[],
        )
    )
    db.commit()
    db.refresh(workspace)
    return WorkspaceResponse(
        id=workspace.id,
        name=workspace.name,
        slug=workspace.slug,
        role="owner",
        created_at=workspace.created_at,
    )
