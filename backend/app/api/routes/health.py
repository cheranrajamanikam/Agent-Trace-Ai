from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.session import get_db

router = APIRouter(tags=["health"])


def _health_payload(db: Session) -> dict:
    settings = get_settings()
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False
    return {
        "status": "ok" if db_ok else "degraded",
        "service": settings.app_name,
        "version": settings.app_version,
        "database": "connected" if db_ok else "unavailable",
        "ai_provider": "gemini" if settings.ai_provider_configured else "unconfigured",
        "ai_provider_configured": settings.ai_provider_configured,
    }


@router.get("/health")
def health_root(db: Session = Depends(get_db)) -> dict:
    return _health_payload(db)


@router.get("/api/v1/health")
def health_api(db: Session = Depends(get_db)) -> dict:
    return _health_payload(db)
