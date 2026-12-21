from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class PluginManifest:
    plugin_id: str
    name: str
    version: str
    description: str
    compatibility: str = ">=0.1.0"
    permissions: tuple[str, ...] = ("traces:read",)
    config_schema: dict[str, Any] = field(default_factory=dict)
    tested_status: str = "verified"


class AgentTracePlugin(ABC):
    """Base contract every AgentTrace plugin must implement."""

    manifest: PluginManifest

    def on_install(self, config: dict[str, Any]) -> None:
        return None

    def on_trace_before_save(
        self,
        trace_payload: dict[str, Any],
        config: dict[str, Any],
    ) -> dict[str, Any]:
        """Optional hook to transform/enrich sanitized trace dicts before persistence."""
        return trace_payload

    @abstractmethod
    def health_check(self, config: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError
