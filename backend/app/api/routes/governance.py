from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, require_permission
from app.core.rbac import ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS
from app.database.session import get_db
from app.models.entities import (
    AuditLog,
    CustomRole,
    Organization,
    User,
    WorkspaceInvitation,
    WorkspaceMember,
)
from app.services.audit_service import record_audit
from app.services.trace_service import slugify

router = APIRouter(prefix="/api/v1/governance", tags=["governance"])


class OrgCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class InviteMemberRequest(BaseModel):
    email: EmailStr
    role: str = Field(default="developer", max_length=48)


class RoleUpdateRequest(BaseModel):
    role: str = Field(min_length=2, max_length=48)


class CustomRoleCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=48)
    description: str | None = None
    permissions: list[str] = Field(min_length=1)


class LanguagePrefRequest(BaseModel):
    preferred_language: str = Field(pattern="^(en|hi|kn|ta|es|fr)$")


@router.get("/permissions")
def get_my_permissions(auth: AuthContext = Depends(get_auth_context)) -> dict[str, Any]:
    return {
        "role": auth.role,
        "permissions": sorted(auth.permissions),
        "all_permissions": list(ALL_PERMISSIONS),
        "default_roles": {k: sorted(v) for k, v in DEFAULT_ROLE_PERMISSIONS.items()},
    }


@router.get("/organizations")
def list_orgs(auth: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    rows = db.execute(select(Organization).where(Organization.owner_user_id == auth.user.id)).scalars().all()
    return [
        {"id": o.id, "name": o.name, "slug": o.slug, "created_at": o.created_at.isoformat()}
        for o in rows
    ]


@router.post("/organizations", status_code=status.HTTP_201_CREATED)
def create_org(
    payload: OrgCreateRequest,
    auth: AuthContext = Depends(require_permission("settings:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    org = Organization(
        name=payload.name.strip(),
        slug=f"{slugify(payload.name)}-{uuid.uuid4().hex[:5]}",
        owner_user_id=auth.user.id,
    )
    db.add(org)
    db.flush()
    auth.workspace.organization_id = org.id
    db.commit()
    db.refresh(org)
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="organization.created",
        resource_type="organization",
        resource_id=org.id,
        details={"name": org.name},
    )
    return {"id": org.id, "name": org.name, "slug": org.slug, "created_at": org.created_at.isoformat()}


@router.get("/members")
def list_members(
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    members = db.execute(
        select(WorkspaceMember, User)
        .join(User, User.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == auth.workspace.id)
    ).all()
    invites = (
        db.execute(
            select(WorkspaceInvitation)
            .where(WorkspaceInvitation.workspace_id == auth.workspace.id)
            .order_by(WorkspaceInvitation.created_at.desc())
        )
        .scalars()
        .all()
    )
    return {
        "members": [
            {
                "id": m.id,
                "user_id": u.id,
                "name": u.name,
                "email": u.email,
                "role": m.role,
                "created_at": m.created_at.isoformat(),
            }
            for m, u in members
        ],
        "invitations": [
            {
                "id": inv.id,
                "email": inv.email,
                "role": inv.role,
                "status": inv.status,
                "created_at": inv.created_at.isoformat(),
            }
            for inv in invites
        ],
    }


@router.post("/invitations", status_code=status.HTTP_201_CREATED)
def invite_member(
    payload: InviteMemberRequest,
    auth: AuthContext = Depends(require_permission("members:invite")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    inv = WorkspaceInvitation(
        workspace_id=auth.workspace.id,
        email=payload.email.strip().lower(),
        role=payload.role.strip().lower(),
        status="pending",
        invited_by_user_id=auth.user.id,
    )
    db.add(inv)
    db.commit()
    db.refresh(inv)
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="member.invited",
        resource_type="invitation",
        resource_id=inv.id,
        details={"email": inv.email, "role": inv.role},
    )
    return {
        "id": inv.id,
        "email": inv.email,
        "role": inv.role,
        "status": inv.status,
        "created_at": inv.created_at.isoformat(),
    }


@router.patch("/members/{member_id}")
def update_member_role(
    member_id: str,
    payload: RoleUpdateRequest,
    auth: AuthContext = Depends(require_permission("roles:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    member = db.execute(
        select(WorkspaceMember).where(
            WorkspaceMember.id == member_id, WorkspaceMember.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not member:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")
    old_role = member.role
    member.role = payload.role.strip().lower()
    db.commit()
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="member.role_updated",
        resource_type="member",
        resource_id=member.id,
        details={"from": old_role, "to": member.role},
    )
    return {"id": member.id, "role": member.role}


@router.get("/roles")
def list_custom_roles(
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.execute(select(CustomRole).where(CustomRole.workspace_id == auth.workspace.id)).scalars().all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "description": r.description,
            "permissions": r.permissions_json or [],
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/roles", status_code=status.HTTP_201_CREATED)
def create_custom_role(
    payload: CustomRoleCreateRequest,
    auth: AuthContext = Depends(require_permission("roles:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    invalid = [p for p in payload.permissions if p not in ALL_PERMISSIONS]
    if invalid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown permissions: {invalid}",
        )
    role = CustomRole(
        workspace_id=auth.workspace.id,
        name=payload.name.strip().lower(),
        description=payload.description,
        permissions_json=sorted(set(payload.permissions)),
    )
    db.add(role)
    db.commit()
    db.refresh(role)
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="role.created",
        resource_type="custom_role",
        resource_id=role.id,
        details={"name": role.name, "permissions": role.permissions_json},
    )
    return {
        "id": role.id,
        "name": role.name,
        "description": role.description,
        "permissions": role.permissions_json,
        "created_at": role.created_at.isoformat(),
    }


@router.delete("/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_custom_role(
    role_id: str,
    auth: AuthContext = Depends(require_permission("roles:manage")),
    db: Session = Depends(get_db),
) -> Response:
    r = db.execute(
        select(CustomRole).where(CustomRole.id == role_id, CustomRole.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found.")
    db.delete(r)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/audit-logs")
def list_audit_logs(
    limit: int = Query(default=50, ge=1, le=200),
    auth: AuthContext = Depends(require_permission("audit:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        db.execute(
            select(AuditLog)
            .where(AuditLog.workspace_id == auth.workspace.id)
            .order_by(AuditLog.created_at.desc())
            .limit(limit)
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": a.id,
            "actor_email": a.actor_email,
            "action": a.action,
            "resource_type": a.resource_type,
            "resource_id": a.resource_id,
            "details_json": a.details_json,
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]


@router.patch("/preferences/language")
def update_language_preference(
    payload: LanguagePrefRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    auth.user.preferred_language = payload.preferred_language
    db.commit()
    return {"preferred_language": auth.user.preferred_language}
