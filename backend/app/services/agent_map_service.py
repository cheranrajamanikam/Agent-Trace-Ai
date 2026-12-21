from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.entities import Trace


def build_agent_dependency_map(
    db: Session,
    workspace_id: str,
    project_id: str | None = None,
) -> dict[str, Any]:
    stmt = (
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.workspace_id == workspace_id)
    )
    if project_id:
        stmt = stmt.where(Trace.project_id == project_id)
    traces = db.execute(stmt).scalars().all()

    nodes: dict[str, dict[str, Any]] = {}
    edges: dict[tuple[str, str], dict[str, Any]] = {}
    risks: list[dict[str, Any]] = []

    def ensure_node(node_id: str, label: str, node_type: str) -> dict[str, Any]:
        if node_id not in nodes:
            nodes[node_id] = {
                "id": node_id,
                "label": label,
                "type": node_type,
                "calls": 0,
                "errors": 0,
                "total_duration_ms": 0.0,
            }
        return nodes[node_id]

    def add_edge(src: str, dst: str, failed: bool, duration_ms: float | None, relation: str) -> None:
        key = (src, dst)
        if key not in edges:
            edges[key] = {
                "source": src,
                "target": dst,
                "relation": relation,
                "calls": 0,
                "errors": 0,
                "total_duration_ms": 0.0,
            }
        edges[key]["calls"] += 1
        if failed:
            edges[key]["errors"] += 1
        if duration_ms is not None:
            edges[key]["total_duration_ms"] += float(duration_ms)

    adjacency: dict[str, set[str]] = defaultdict(set)

    for trace in traces:
        root_id = f"agent:{trace.agent_name or trace.name}"
        root_node = ensure_node(root_id, trace.agent_name or trace.name, "agent")
        root_node["calls"] += 1
        if trace.status in {"error", "timeout"}:
            root_node["errors"] += 1
        if trace.duration_ms:
            root_node["total_duration_ms"] += float(trace.duration_ms)

        span_by_id = {s.id: s for s in trace.spans}
        tool_counts = Counter(s.tool_name for s in trace.spans if s.tool_name)
        for tname, cnt in tool_counts.items():
            if cnt >= 3:
                risks.append(
                    {
                        "type": "duplicate_tool_calls",
                        "severity": "medium",
                        "message": f"'{trace.agent_name or trace.name}' invoked tool '{tname}' {cnt} times in trace {trace.id[:8]}.",
                        "trace_id": trace.id,
                    }
                )

        for s in trace.spans:
            parent_node_id = root_id
            if s.parent_span_id and s.parent_span_id in span_by_id:
                parent_span = span_by_id[s.parent_span_id]
                if parent_span.span_type == "agent":
                    parent_node_id = f"agent:{parent_span.name}"
                    ensure_node(parent_node_id, parent_span.name, "agent")

            failed = s.status in {"error", "timeout"}
            if s.span_type == "agent":
                child_id = f"agent:{s.name}"
                n = ensure_node(child_id, s.name, "agent")
                n["calls"] += 1
                if failed:
                    n["errors"] += 1
                if s.duration_ms:
                    n["total_duration_ms"] += float(s.duration_ms)
                if child_id != parent_node_id:
                    add_edge(parent_node_id, child_id, failed, s.duration_ms, "delegates_to")
                    adjacency[parent_node_id].add(child_id)
                    if failed:
                        risks.append(
                            {
                                "type": "failed_handoff",
                                "severity": "high",
                                "message": f"Failed delegation handoff from '{parent_node_id.split(':',1)[1]}' to '{s.name}'.",
                                "trace_id": trace.id,
                            }
                        )
            elif s.tool_name:
                tool_id = f"tool:{s.tool_name}"
                n = ensure_node(tool_id, s.tool_name, "tool")
                n["calls"] += 1
                if failed:
                    n["errors"] += 1
                if s.duration_ms:
                    n["total_duration_ms"] += float(s.duration_ms)
                add_edge(parent_node_id, tool_id, failed, s.duration_ms, "calls_tool")
            elif s.model_name:
                model_id = f"llm:{s.model_name}"
                n = ensure_node(model_id, s.model_name, "llm")
                n["calls"] += 1
                if failed:
                    n["errors"] += 1
                if s.duration_ms:
                    n["total_duration_ms"] += float(s.duration_ms)
                add_edge(parent_node_id, model_id, failed, s.duration_ms, "invokes_model")

    # Simple cycle check across agent-to-agent edges
    for a, targets in adjacency.items():
        for b in targets:
            if a in adjacency.get(b, set()):
                risks.append(
                    {
                        "type": "circular_dependency",
                        "severity": "high",
                        "message": f"Potential circular delegation between '{a}' and '{b}'.",
                    }
                )

    node_list = [
        {
            **n,
            "avg_duration_ms": round(n["total_duration_ms"] / n["calls"], 1) if n["calls"] else 0.0,
            "error_rate_pct": round((n["errors"] / n["calls"]) * 100.0, 1) if n["calls"] else 0.0,
        }
        for n in nodes.values()
    ]
    edge_list = [
        {
            **e,
            "avg_duration_ms": round(e["total_duration_ms"] / e["calls"], 1) if e["calls"] else 0.0,
            "error_rate_pct": round((e["errors"] / e["calls"]) * 100.0, 1) if e["calls"] else 0.0,
        }
        for e in edges.values()
    ]

    return {
        "total_traces_analyzed": len(traces),
        "nodes": node_list,
        "edges": edge_list,
        "risks": risks[:20],
    }
