from __future__ import annotations

import json
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.analysis.deterministic import analyze_trace_deterministically
from app.core.config import get_settings
from app.core.redaction import redact_data
from app.models.entities import ReleaseChange, Trace
from app.services.reliability_service import compute_reliability_index


async def answer_copilot_question(
    db: Session,
    workspace_id: str,
    question: str,
    *,
    trace_id: str | None = None,
    project_id: str | None = None,
) -> dict[str, Any]:
    stmt = (
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.workspace_id == workspace_id)
    )
    if project_id:
        stmt = stmt.where(Trace.project_id == project_id)
    traces = db.execute(stmt.order_by(Trace.start_time.desc()).limit(25)).scalars().all()

    focused = next((t for t in traces if trace_id and t.id == trace_id), None)
    if not focused and trace_id:
        focused = db.execute(
            select(Trace)
            .options(selectinload(Trace.spans))
            .where(Trace.id == trace_id, Trace.workspace_id == workspace_id)
        ).scalar_one_or_none()

    failing = [t for t in traces if t.status in {"error", "timeout"}]
    reliability = compute_reliability_index(db, workspace_id, project_id=project_id)
    changes = (
        db.execute(
            select(ReleaseChange)
            .where(ReleaseChange.workspace_id == workspace_id)
            .order_by(ReleaseChange.occurred_at.desc())
            .limit(5)
        )
        .scalars()
        .all()
    )

    confirmed_facts: list[str] = []
    citations: list[dict[str, Any]] = []
    hypotheses: list[str] = []
    tool_failures: dict[str, int] = {}

    for t in traces:
        for s in t.spans:
            if s.tool_name and s.status in {"error", "timeout"}:
                tool_failures[s.tool_name] = tool_failures.get(s.tool_name, 0) + 1

    confirmed_facts.append(f"Workspace has {len(traces)} recent traces analyzed ({len(failing)} failed/timeout).")
    if tool_failures:
        top_tool, top_count = max(tool_failures.items(), key=lambda x: x[1])
        confirmed_facts.append(f"Most frequently failing tool: '{top_tool}' ({top_count} failed span(s)).")

    if focused:
        det = analyze_trace_deterministically(focused, focused.spans)
        confirmed_facts.append(
            f"Focused trace '{focused.name}' ({focused.id[:8]}) status={focused.status}, duration={focused.duration_ms}ms."
        )
        citations.append({"type": "trace", "trace_id": focused.id, "label": focused.name, "status": focused.status})
        for f in det[:5]:
            hypotheses.append(f"[{f.severity.upper()}] {f.title}: {f.possible_explanation}")
            if f.affected_span_id:
                citations.append(
                    {
                        "type": "span",
                        "trace_id": focused.id,
                        "span_id": f.affected_span_id,
                        "label": f.affected_span_name or f.affected_span_id[:8],
                    }
                )
    else:
        for ft in failing[:3]:
            citations.append({"type": "trace", "trace_id": ft.id, "label": ft.name, "status": ft.status})
            hypotheses.append(
                f"Recent failure '{ft.name}' ({ft.id[:8]}) recorded {ft.error_type or ft.status}: {(ft.error_message or '')[:120]}"
            )

    if reliability["agents"]:
        worst = reliability["agents"][0]
        confirmed_facts.append(
            f"Lowest reliability index agent: '{worst['agent_name']}' (score {worst['score']}/100, grade {worst['grade']})."
        )

    evidence_bundle = redact_data(
        {
            "question": question,
            "confirmed_facts": confirmed_facts,
            "hypotheses": hypotheses,
            "recent_changes": [
                {"title": c.title, "type": c.change_type, "version": c.version_ref}
                for c in changes
            ],
        }
    )

    settings = get_settings()
    provider = "deterministic"
    answer_text = (
        f"Based on {len(traces)} recorded traces ({len(failing)} failed/timeout): "
        + " ".join(confirmed_facts[:3])
    )
    if hypotheses:
        answer_text += f" Top hypothesis: {hypotheses[0]}"

    if settings.ai_provider_configured:
        prompt = (
            "You are the AgentTrace AI Debugging Copilot. Answer the developer's question using ONLY "
            "the redacted recorded evidence below. Separate confirmed facts from hypotheses. Be concise.\n"
            f"EVIDENCE:\n{json.dumps(evidence_bundle, default=str)}"
        )
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
        try:
            async with httpx.AsyncClient(timeout=18.0) as client:
                resp = await client.post(
                    url,
                    headers={"x-goog-api-key": settings.gemini_api_key.strip()},
                    json={
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {"temperature": 0.2},
                    },
                )
            if resp.status_code == 200:
                ai_text = (
                    resp.json()
                    .get("candidates", [{}])[0]
                    .get("content", {})
                    .get("parts", [{}])[0]
                    .get("text", "")
                    .strip()
                )
                if ai_text:
                    answer_text = ai_text
                    provider = f"gemini:{settings.gemini_model}"
        except Exception:
            provider = "deterministic_fallback"

    return {
        "question": question,
        "provider": provider,
        "answer": answer_text,
        "confirmed_facts": confirmed_facts,
        "hypotheses": hypotheses,
        "citations": citations,
        "disclaimer": (
            "Responses are grounded strictly in redacted workspace trace data. "
            "Hypotheses are not confirmed root causes."
        ),
    }
