from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import CustomRole

ALL_PERMISSIONS: tuple[str, ...] = (
    "traces:read",
    "traces:write",
    "traces:ingest",
    "traces:export",
    "traces:delete",
    "evaluations:create",
    "evaluations:execute",
    "regressions:create",
    "regressions:execute",
    "projects:manage",
    "members:invite",
    "roles:manage",
    "api_keys:rotate",
    "plugins:install",
    "alerts:manage",
    "settings:manage",
    "audit:read",
)

DEFAULT_ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    "owner": frozenset(ALL_PERMISSIONS),
    "admin": frozenset(ALL_PERMISSIONS),
    "developer": frozenset(
        {
            "traces:read",
            "traces:write",
            "traces:ingest",
            "traces:export",
            "evaluations:create",
            "evaluations:execute",
            "regressions:create",
            "regressions:execute",
            "projects:manage",
            "api_keys:rotate",
            "alerts:manage",
        }
    ),
    "analyst": frozenset(
        {
            "traces:read",
            "traces:export",
            "evaluations:create",
            "evaluations:execute",
            "regressions:execute",
        }
    ),
    "viewer": frozenset({"traces:read"}),
    "auditor": frozenset({"traces:read", "traces:export", "audit:read"}),
}


def resolve_role_permissions(db: Session, workspace_id: str, role_name: str) -> set[str]:
    norm = (role_name or "").strip().lower()
    if norm in DEFAULT_ROLE_PERMISSIONS:
        return set(DEFAULT_ROLE_PERMISSIONS[norm])

    custom = db.execute(
        select(CustomRole).where(
            CustomRole.workspace_id == workspace_id,
            CustomRole.name == norm,
        )
    ).scalar_one_or_none()
    if custom:
        return set(custom.permissions_json or [])
    return set()


def has_permission(db: Session, workspace_id: str, role_name: str, permission: str) -> bool:
    perms = resolve_role_permissions(db, workspace_id, role_name)
    return permission in perms
