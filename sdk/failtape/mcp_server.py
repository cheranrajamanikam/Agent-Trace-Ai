"""Agent Bridge: MCP stdio server exposing FailTape failed traces, tapes, and diffs.

Supports JSON-RPC 2.0 over stdio cleanly with zero required dependencies.
When `mcp` extra is installed (`pip install failtape[mcp]`), it can also be wired
into any MCP client directly.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request
from typing import Any

TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_failed_traces",
        "description": "List recent failed or timed-out traces in the FailTape workspace.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 10},
            },
        },
    },
    {
        "name": "get_tape",
        "description": "Fetch a redacted FailTape recording JSON by tape ID.",
        "inputSchema": {
            "type": "object",
            "properties": {"tape_id": {"type": "string"}},
            "required": ["tape_id"],
        },
    },
    {
        "name": "first_wrong_turn",
        "description": "Compute the first step divergence between a good and bad FailTape recording.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "good_tape_id": {"type": "string"},
                "bad_tape_id": {"type": "string"},
            },
            "required": ["good_tape_id", "bad_tape_id"],
        },
    },
    {
        "name": "list_failure_families",
        "description": "List clustered Failure Families across failed agent executions.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "scan_secret_shield",
        "description": "Run Secret Shield leak and prompt-injection scan on a trace ID.",
        "inputSchema": {
            "type": "object",
            "properties": {"trace_id": {"type": "string"}},
            "required": ["trace_id"],
        },
    },
]


class FailTapeMCPBridge:
    """Handles MCP JSON-RPC 2.0 requests against a FailTape backend URL."""

    def __init__(self, endpoint: str, token: str) -> None:
        self.endpoint = endpoint.rstrip("/")
        self.token = token

    def _request(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        url = f"{self.endpoint}{path}"
        headers = {"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"}
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=15.0) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def call_tool(self, name: str, arguments: dict[str, Any]) -> Any:
        if name == "list_failed_traces":
            limit = int(arguments.get("limit", 10))
            return self._request("GET", f"/api/v1/traces?status=error&page_size={limit}")
        if name == "get_tape":
            return self._request("GET", f"/api/v1/tapes/{arguments['tape_id']}")
        if name == "first_wrong_turn":
            return self._request(
                "POST",
                "/api/v1/tapes/first-wrong-turn",
                {
                    "good_tape_id": arguments["good_tape_id"],
                    "bad_tape_id": arguments["bad_tape_id"],
                },
            )
        if name == "list_failure_families":
            return self._request("GET", "/api/v1/failtape/families")
        if name == "scan_secret_shield":
            return self._request("GET", f"/api/v1/failtape/shield/{arguments['trace_id']}")
        raise ValueError(f"Unknown MCP tool: {name}")

    def handle_rpc(self, msg: dict[str, Any]) -> dict[str, Any]:
        req_id = msg.get("id")
        method = msg.get("method", "")
        params = msg.get("params") or {}
        try:
            if method == "initialize":
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": "2024-11-05",
                        "serverInfo": {"name": "failtape-bridge", "version": "0.2.0"},
                        "capabilities": {"tools": {}},
                    },
                }
            if method == "tools/list":
                return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}}
            if method == "tools/call":
                result = self.call_tool(params["name"], params.get("arguments") or {})
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {"content": [{"type": "text", "text": json.dumps(result, default=str)}]},
                }
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32601, "message": f"Method not found: {method}"},
            }
        except Exception as exc:  # noqa: BLE001
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32000, "message": str(exc)},
            }


def serve_stdio() -> None:
    endpoint = os.environ.get("FAILTAPE_ENDPOINT", "http://127.0.0.1:8000")
    token = os.environ.get("FAILTAPE_TOKEN", "")
    bridge = FailTapeMCPBridge(endpoint, token)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        msg = json.loads(line)
        resp = bridge.handle_rpc(msg)
        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    serve_stdio()
