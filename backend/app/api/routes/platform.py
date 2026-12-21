from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, require_permission
from app.database.session import get_db
from app.models.entities import AlertEvent, AlertRule, Integration, PluginRecord
from app.plugins.manager import PLUGIN_REGISTRY, emit_plugin_status, list_catalog
from app.services.audit_service import record_audit

router = APIRouter(prefix="/api/v1/platform", tags=["platform"])


class PluginInstallRequest(BaseModel):
    plugin_id: str
    config: dict[str, Any] = Field(default_factory=dict)


class PluginUpdateRequest(BaseModel):
    enabled: bool | None = None
    config: dict[str, Any] | None = None


class IntegrationCreateRequest(BaseModel):
    provider: str = Field(pattern="^(webhook|slack|email|exporter)$")
    name: str = Field(min_length=2, max_length=120)
    endpoint_url: str | None = Field(default=None, max_length=500)
    config: dict[str, Any] = Field(default_factory=dict)


class AlertRuleCreateRequest(BaseModel):
    project_id: str | None = None
    name: str = Field(min_length=2, max_length=160)
    metric: str = Field(pattern="^(latency_ms|error_flag|cost_usd|tokens)$")
    operator: str = Field(default="gt", pattern="^(gt|gte|lt)$")
    threshold: float
    severity: str = Field(default="high", pattern="^(critical|high|medium|low)$")
    integration_id: str | None = None


# --- Plugins ---
@router.get("/plugins/catalog")
def get_plugin_catalog(auth: AuthContext = Depends(require_permission("traces:read"))) -> list[dict[str, Any]]:
    _ = auth
    return list_catalog()


@router.get("/plugins")
def list_installed_plugins(
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.execute(select(PluginRecord).where(PluginRecord.workspace_id == auth.workspace.id)).scalars().all()
    return [
        {
            "id": p.id,
            "plugin_id": p.plugin_id,
            "name": p.name,
            "version": p.version,
            "description": p.description,
            "permissions": p.permissions_json,
            "config": p.config_json,
            "enabled": p.enabled,
            "health_status": p.health_status,
            "last_error": p.last_error,
            "installed_at": p.installed_at.isoformat(),
        }
        for p in rows
    ]


@router.post("/plugins/install", status_code=status.HTTP_201_CREATED)
def install_plugin(
    payload: PluginInstallRequest,
    auth: AuthContext = Depends(require_permission("plugins:install")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    plugin = PLUGIN_REGISTRY.get(payload.plugin_id)
    if not plugin:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plugin not found in catalog.")

    existing = db.execute(
        select(PluginRecord).where(
            PluginRecord.workspace_id == auth.workspace.id,
            PluginRecord.plugin_id == payload.plugin_id,
        )
    ).scalar_one_or_none()
    if existing:
        existing.enabled = True
        existing.config_json = payload.config or existing.config_json
        db.commit()
        db.refresh(existing)
        emit_plugin_status(db, existing)
        return {"id": existing.id, "plugin_id": existing.plugin_id, "enabled": existing.enabled, "health_status": existing.health_status}

    health = plugin.health_check(payload.config)
    rec = PluginRecord(
        workspace_id=auth.workspace.id,
        plugin_id=plugin.manifest.plugin_id,
        name=plugin.manifest.name,
        version=plugin.manifest.version,
        description=plugin.manifest.description,
        permissions_json=list(plugin.manifest.permissions),
        config_json=payload.config,
        enabled=True,
        health_status=str(health.get("status", "healthy")),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    emit_plugin_status(db, rec)
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="plugin.installed",
        resource_type="plugin",
        resource_id=rec.plugin_id,
    )
    return {
        "id": rec.id,
        "plugin_id": rec.plugin_id,
        "name": rec.name,
        "version": rec.version,
        "enabled": rec.enabled,
        "health_status": rec.health_status,
    }


@router.patch("/plugins/{plugin_record_id}")
def update_plugin(
    plugin_record_id: str,
    payload: PluginUpdateRequest,
    auth: AuthContext = Depends(require_permission("plugins:install")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rec = db.execute(
        select(PluginRecord).where(
            PluginRecord.id == plugin_record_id, PluginRecord.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Installed plugin not found.")
    if payload.enabled is not None:
        rec.enabled = payload.enabled
    if payload.config is not None:
        rec.config_json = payload.config
    db.commit()
    db.refresh(rec)
    emit_plugin_status(db, rec)
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="plugin.updated",
        resource_type="plugin",
        resource_id=rec.plugin_id,
        details={"enabled": rec.enabled},
    )
    return {"id": rec.id, "plugin_id": rec.plugin_id, "enabled": rec.enabled, "health_status": rec.health_status}


@router.delete("/plugins/{plugin_record_id}", status_code=status.HTTP_204_NO_CONTENT)
def uninstall_plugin(
    plugin_record_id: str,
    auth: AuthContext = Depends(require_permission("plugins:install")),
    db: Session = Depends(get_db),
) -> Response:
    rec = db.execute(
        select(PluginRecord).where(
            PluginRecord.id == plugin_record_id, PluginRecord.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Installed plugin not found.")
    pid = rec.plugin_id
    db.delete(rec)
    db.commit()
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="plugin.uninstalled",
        resource_type="plugin",
        resource_id=pid,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Integrations ---
@router.get("/integrations")
def list_integrations(
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.execute(select(Integration).where(Integration.workspace_id == auth.workspace.id)).scalars().all()
    return [
        {
            "id": i.id,
            "provider": i.provider,
            "name": i.name,
            "endpoint_url": i.endpoint_url,
            "enabled": i.enabled,
            "status": i.status,
            "created_at": i.created_at.isoformat(),
        }
        for i in rows
    ]


@router.post("/integrations", status_code=status.HTTP_201_CREATED)
def create_integration(
    payload: IntegrationCreateRequest,
    auth: AuthContext = Depends(require_permission("alerts:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = Integration(
        workspace_id=auth.workspace.id,
        provider=payload.provider,
        name=payload.name.strip(),
        endpoint_url=payload.endpoint_url,
        config_json=payload.config,
        enabled=True,
        status="configured",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "provider": row.provider,
        "name": row.name,
        "endpoint_url": row.endpoint_url,
        "enabled": row.enabled,
        "status": row.status,
    }


@router.delete("/integrations/{integration_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_integration(
    integration_id: str,
    auth: AuthContext = Depends(require_permission("alerts:manage")),
    db: Session = Depends(get_db),
) -> Response:
    row = db.execute(
        select(Integration).where(
            Integration.id == integration_id, Integration.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Integration not found.")
    db.delete(row)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Alert Rules & Events ---
@router.get("/alerts/rules")
def list_alert_rules(
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.execute(select(AlertRule).where(AlertRule.workspace_id == auth.workspace.id)).scalars().all()
    return [
        {
            "id": r.id,
            "project_id": r.project_id,
            "name": r.name,
            "metric": r.metric,
            "operator": r.operator,
            "threshold": r.threshold,
            "severity": r.severity,
            "enabled": r.enabled,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/alerts/rules", status_code=status.HTTP_201_CREATED)
def create_alert_rule(
    payload: AlertRuleCreateRequest,
    auth: AuthContext = Depends(require_permission("alerts:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rule = AlertRule(
        workspace_id=auth.workspace.id,
        project_id=payload.project_id,
        name=payload.name.strip(),
        metric=payload.metric,
        operator=payload.operator,
        threshold=payload.threshold,
        severity=payload.severity,
        integration_id=payload.integration_id,
        enabled=True,
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="alert_rule.created",
        resource_type="alert_rule",
        resource_id=rule.id,
        details={"name": rule.name, "metric": rule.metric, "threshold": rule.threshold},
    )
    return {
        "id": rule.id,
        "name": rule.name,
        "metric": rule.metric,
        "operator": rule.operator,
        "threshold": rule.threshold,
        "severity": rule.severity,
        "enabled": rule.enabled,
    }


@router.delete("/alerts/rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_alert_rule(
    rule_id: str,
    auth: AuthContext = Depends(require_permission("alerts:manage")),
    db: Session = Depends(get_db),
) -> Response:
    r = db.execute(
        select(AlertRule).where(AlertRule.id == rule_id, AlertRule.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert rule not found.")
    db.delete(r)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/alerts/events")
def list_alert_events(
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        db.execute(
            select(AlertEvent)
            .where(AlertEvent.workspace_id == auth.workspace.id)
            .order_by(AlertEvent.created_at.desc())
            .limit(50)
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": e.id,
            "rule_id": e.rule_id,
            "severity": e.severity,
            "message": e.message,
            "observed_value": e.observed_value,
            "status": e.status,
            "delivery_status": e.delivery_status,
            "created_at": e.created_at.isoformat(),
        }
        for e in rows
    ]


@router.patch("/alerts/events/{event_id}/resolve")
def resolve_alert_event(
    event_id: str,
    auth: AuthContext = Depends(require_permission("alerts:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    e = db.execute(
        select(AlertEvent).where(AlertEvent.id == event_id, AlertEvent.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert event not found.")
    e.status = "resolved"
    db.commit()
    return {"id": e.id, "status": e.status}
