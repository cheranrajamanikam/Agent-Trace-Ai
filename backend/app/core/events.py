from __future__ import annotations

import asyncio
import contextlib
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any


class EventBroker:
    """In-process async pub/sub broker partitioned by workspace_id for SSE streaming."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self, workspace_id: str) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=200)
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

    def publish(self, workspace_id: str, event_type: str, data: dict[str, Any]) -> None:
        payload = {
            "event": event_type,
            "timestamp": datetime.now(UTC).isoformat(),
            "data": data,
        }
        try:
            running_loop = asyncio.get_running_loop()
            running_loop.call_soon(self._enqueue, workspace_id, payload)
        except RuntimeError:
            if self._loop and self._loop.is_running():
                self._loop.call_soon_threadsafe(self._enqueue, workspace_id, payload)


event_broker = EventBroker()
