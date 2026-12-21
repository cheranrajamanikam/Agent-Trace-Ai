from __future__ import annotations

import asyncio
import contextlib
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import DomainEvent


class EventBroker:
    """In-process async pub/sub broker partitioned by workspace_id for SSE streaming."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self, workspace_id: str) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=400)
        self._subscribers[workspace_id].add(queue)
        return queue

    def unsubscribe(self, workspace_id: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        subs = self._subscribers.get(workspace_id)
        if not subs:
            return
        subs.discard(queue)
        if not subs:
            self._subscribers.pop(workspace_id, None)

    def _enqueue(self, workspace_id: str, payload: dict[str, Any]) -> None:
        for queue in list(self._subscribers.get(workspace_id, ())):
            if queue.full():
                with contextlib.suppress(asyncio.QueueEmpty):
                    queue.get_nowait()
            with contextlib.suppress(asyncio.QueueFull):
                queue.put_nowait(payload)

    def publish_raw(self, workspace_id: str, payload: dict[str, Any]) -> None:
        try:
            running_loop = asyncio.get_running_loop()
            running_loop.call_soon(self._enqueue, workspace_id, payload)
        except RuntimeError:
            if self._loop and self._loop.is_running():
                self._loop.call_soon_threadsafe(self._enqueue, workspace_id, payload)

    def publish(
        self,
        workspace_id: str,
        event_type: str,
        data: dict[str, Any],
        *,
        seq: int | None = None,
        event_id: str | None = None,
    ) -> None:
        payload = {
            "seq": seq,
            "event_id": event_id,
            "event": event_type,
            "timestamp": datetime.now(UTC).isoformat(),
            "data": data,
        }
        self.publish_raw(workspace_id, payload)


event_broker = EventBroker()


def emit_domain_event(
    db: Session,
    workspace_id: str,
    event_type: str,
    data: dict[str, Any],
    *,
    project_id: str | None = None,
    commit: bool = True,
) -> DomainEvent:
    """Persist event in the transactional outbox (`domain_events`) and fan out via SSE."""
    row = DomainEvent(
        workspace_id=workspace_id,
        project_id=project_id,
        event_type=event_type,
        payload_json=data,
    )
    db.add(row)
    if commit:
        db.commit()
        db.refresh(row)
    else:
        db.flush()

    event_broker.publish(
        workspace_id,
        event_type,
        data,
        seq=row.seq,
        event_id=row.event_id,
    )
    return row


def get_events_since(
    db: Session,
    workspace_id: str,
    since_seq: int,
    limit: int = 100,
) -> list[dict[str, Any]]:
    rows = (
        db.execute(
            select(DomainEvent)
            .where(DomainEvent.workspace_id == workspace_id, DomainEvent.seq > since_seq)
            .order_by(DomainEvent.seq.asc())
            .limit(limit)
        )
        .scalars()
        .all()
    )
    return [
        {
            "seq": r.seq,
            "event_id": r.event_id,
            "event": r.event_type,
            "timestamp": r.created_at.isoformat(),
            "data": r.payload_json or {},
        }
        for r in rows
    ]
