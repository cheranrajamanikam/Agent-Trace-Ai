from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from fastapi import Depends, Header, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.rbac import resolve_role_permissions
from app.core.security import (
    SUPPORTED_API_KEY_PREFIXES,
    decode_access_token,
    hash_api_key,
)
from app.database.session import get_db
from app.models.entities import APIKey, Project, StreamTicket, User, Workspace, WorkspaceMember


@dataclass
class AuthContext:
    user: User
    workspace: Workspace
    role: str
    permissions: set[str] = field(default_factory=set)


def _extract_bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


def _resolve_user_workspace(
    db: Session,
    user: User,
    preferred_workspace_id: str | None = None,
) -> tuple[Workspace, str]:
    memberships = (
        db.execute(select(WorkspaceMember).where(WorkspaceMember.user_id == user.id))
        .scalars()
        .all()
    )
    if not memberships:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User does not belong to any workspace.",
        )

    chosen = memberships[0]
    if preferred_workspace_id:
        for m in memberships:
            if m.workspace_id == preferred_workspace_id:
                chosen = m
                break
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access to the requested workspace is denied.",
            )

    workspace = db.get(Workspace, chosen.workspace_id)
    if not workspace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace not found.")
    return workspace, chosen.role


def get_auth_context(
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> AuthContext:
    token = _extract_bearer(authorization)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
        )
    user = db.get(User, str(payload["sub"]))
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found or inactive.",
        )
    preferred_wid = x_workspace_id or payload.get("wid")
    workspace, role = _resolve_user_workspace(db, user, preferred_wid)
    perms = resolve_role_permissions(db, workspace.id, role)
    return AuthContext(user=user, workspace=workspace, role=role, permissions=perms)


def require_permission(permission: str) -> Callable[..., AuthContext]:
    def _checker(auth: AuthContext = Depends(get_auth_context)) -> AuthContext:
        if permission not in auth.permissions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission '{permission}' required for role '{auth.role}'.",
            )
        return auth

    return _checker


def get_sse_auth_context(
    ticket: str | None = Query(default=None),
    token: str | None = Query(default=None),
    workspace_id: str | None = Query(default=None),
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> AuthContext:
    # Preferred: single-use short-lived stream ticket (never exposes JWT in URLs)
    if ticket:
        ticket_hash = hash_api_key(ticket.strip())
        now = datetime.now(UTC)
        row = db.execute(
            select(StreamTicket).where(StreamTicket.ticket_hash == ticket_hash)
        ).scalar_one_or_none()
        if not row:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid stream ticket.",
            )
        exp = row.expires_at if row.expires_at.tzinfo else row.expires_at.replace(tzinfo=UTC)
        if row.consumed_at is not None or exp < now:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Stream ticket has expired or was already used.",
            )
        row.consumed_at = now
        db.commit()
        user = db.get(User, row.user_id)
        if not user or not user.is_active:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Inactive user.")
        workspace, role = _resolve_user_workspace(db, user, row.workspace_id)
        perms = resolve_role_permissions(db, workspace.id, role)
        return AuthContext(user=user, workspace=workspace, role=role, permissions=perms)

    # Authorization header Bearer token (for CLI/SDK streaming)
    raw_token = _extract_bearer(authorization)
    if not raw_token and token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="JWT query parameter is disabled for security. Request a single-use ticket via POST /api/v1/live/ticket.",
        )
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Provide ?ticket=<single_use_ticket> or Authorization Bearer header for live stream.",
        )
    payload = decode_access_token(raw_token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired stream token.",
        )
    user = db.get(User, str(payload["sub"]))
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Inactive user.")
    workspace, role = _resolve_user_workspace(db, user, workspace_id or payload.get("wid"))
    perms = resolve_role_permissions(db, workspace.id, role)
    return AuthContext(user=user, workspace=workspace, role=role, permissions=perms)


def resolve_ingestion_project(
    project_id: str | None,
    x_api_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
    required_scope: str = "traces:ingest",
) -> Project:
    """Authenticate trace ingestion via scoped project API key OR authorized JWT."""
    bearer = _extract_bearer(authorization)
    candidate_key = x_api_key or (
        bearer if bearer and bearer.startswith(SUPPORTED_API_KEY_PREFIXES) else None
    )

    if candidate_key:
        key_hash = hash_api_key(candidate_key.strip())
        api_key = db.execute(
            select(APIKey).where(APIKey.key_hash == key_hash, APIKey.is_active.is_(True))
        ).scalar_one_or_none()
        if not api_key:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or revoked API key.",
            )
        scopes = set(api_key.scopes or ["traces:ingest", "traces:read"])
        if required_scope not in scopes and "*" not in scopes:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"API key lacks required scope '{required_scope}'.",
            )
        project = db.get(Project, api_key.project_id)
        if not project:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        api_key.last_used_at = datetime.now(UTC)
        db.commit()
        return project

    if bearer:
        payload = decode_access_token(bearer)
        if not payload:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired access token.",
            )
        user = db.get(User, str(payload["sub"]))
        if not user or not user.is_active:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Inactive user.")
        workspace, role = _resolve_user_workspace(db, user, x_workspace_id or payload.get("wid"))
        perms = resolve_role_permissions(db, workspace.id, role)
        if "traces:ingest" not in perms and "traces:write" not in perms:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{role}' is not permitted to ingest traces.",
            )
        if project_id:
            project = db.execute(
                select(Project).where(
                    Project.id == project_id, Project.workspace_id == workspace.id
                )
            ).scalar_one_or_none()
            if not project:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Project not found in active workspace.",
                )
            return project
        default_proj = (
            db.execute(
                select(Project)
                .where(Project.workspace_id == workspace.id)
                .order_by(Project.created_at.asc())
            )
            .scalars()
            .first()
        )
        if not default_proj:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No project exists in this workspace yet.",
            )
        return default_proj

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Provide X-API-Key or Authorization Bearer token for trace ingestion.",
    )
