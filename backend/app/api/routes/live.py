from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from app.api.deps import AuthContext, get_sse_auth_context
from app.core.events import event_broker

router = APIRouter(prefix="/api/v1/live", tags=["live"])


def _format_sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@router.get("/stream")
async def stream_live_events(
    request: Request,
    auth: AuthContext = Depends(get_sse_auth_context),
) -> StreamingResponse:
    workspace_id = auth.workspace.id

    async def event_generator() -> AsyncGenerator[str, None]:
        queue = event_broker.subscribe(workspace_id)
        try:
            yield _format_sse(
                "connected",
                {
                    "workspace_id": workspace_id,
                    "workspace_name": auth.workspace.name,
                    "connected_at": datetime.now(UTC).isoformat(),
                },
            )
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield _format_sse(msg["event"], msg)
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
