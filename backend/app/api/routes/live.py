from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, get_sse_auth_context
from app.core.events import event_broker, get_events_since
from app.core.security import generate_stream_ticket
from app.database.session import get_db
from app.models.entities import StreamTicket

router = APIRouter(prefix="/api/v1/live", tags=["live"])


@router.post("/ticket")
def issue_stream_ticket(
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> dict[str, str | int]:
    """Issue a single-use, 60-second SSE stream ticket (replaces JWT in query strings)."""
    raw_ticket, ticket_hash = generate_stream_ticket()
    expires_at = datetime.now(UTC) + timedelta(seconds=60)
    db.add(
        StreamTicket(
            ticket_hash=ticket_hash,
            user_id=auth.user.id,
            workspace_id=auth.workspace.id,
            expires_at=expires_at,
        )
    )
    db.commit()
    return {
        "ticket": raw_ticket,
        "workspace_id": auth.workspace.id,
        "expires_at": expires_at.isoformat(),
        "ttl_seconds": 60,
    }


def _format_sse(event: str, data: dict, event_id: int | str | None = None) -> str:
    prefix = f"id: {event_id}\n" if event_id is not None else ""
    return f"{prefix}event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@router.get("/stream")
async def stream_live_events(
    request: Request,
    since_seq: int | None = Query(default=None, ge=0),
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    auth: AuthContext = Depends(get_sse_auth_context),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    workspace_id = auth.workspace.id

    resume_seq: int | None = since_seq
    if resume_seq is None and last_event_id:
        try:
            resume_seq = int(last_event_id)
        except ValueError:
            resume_seq = None

    missed_events = (
        get_events_since(db, workspace_id, resume_seq, limit=100)
        if resume_seq is not None
        else []
    )

    async def event_generator() -> AsyncGenerator[str, None]:
        queue = event_broker.subscribe(workspace_id)
        try:
            yield _format_sse(
                "connected",
                {
                    "workspace_id": workspace_id,
                    "workspace_name": auth.workspace.name,
                    "connected_at": datetime.now(UTC).isoformat(),
                    "replayed_count": len(missed_events),
                },
            )
            for missed in missed_events:
                yield _format_sse(missed["event"], missed, event_id=missed.get("seq"))

            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield _format_sse(msg["event"], msg, event_id=msg.get("seq"))
                except TimeoutError:
                    yield _format_sse(
                        "heartbeat",
                        {"timestamp": datetime.now(UTC).isoformat()},
                    )
        finally:
            event_broker.unsubscribe(workspace_id, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
