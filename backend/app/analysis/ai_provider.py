from __future__ import annotations

import json
from abc import ABC, abstractmethod
from typing import Any

import httpx

from app.core.config import get_settings
from app.models.entities import Span, Trace
from app.schemas.schemas import AIAnalysisResult, AnalysisFinding


class AIProvider(ABC):
    name: str = "base"

    @abstractmethod
    def is_configured(self) -> bool:
        raise NotImplementedError

    @abstractmethod
    async def analyze_trace(
        self,
        trace: Trace,
        spans: list[Span],
        findings: list[AnalysisFinding],
    ) -> AIAnalysisResult:
        raise NotImplementedError


class GeminiProvider(AIProvider):
    name = "gemini"

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        settings = get_settings()
        self.api_key = (api_key if api_key is not None else settings.gemini_api_key).strip()
        self.model = (model if model is not None else settings.gemini_model).strip() or "gemini-3.1-flash-lite"

    def is_configured(self) -> bool:
        return bool(self.api_key)

    def _build_prompt(
        self,
        trace: Trace,
        spans: list[Span],
        findings: list[AnalysisFinding],
    ) -> str:
        compact_spans = [
            {
                "name": s.name,
                "type": s.span_type,
                "status": s.status,
                "duration_ms": s.duration_ms,
                "tool_name": s.tool_name,
                "model_name": s.model_name,
                "error_type": s.error_type,
                "error_message": (s.error_message or "")[:240] or None,
            }
            for s in spans[:30]
        ]
        compact_findings = [
            {
                "rule_id": f.rule_id,
                "title": f.title,
                "severity": f.severity,
                "affected_span_name": f.affected_span_name,
                "evidence": [e.model_dump() for e in f.evidence[:4]],
            }
            for f in findings[:15]
        ]
        payload = {
            "trace_name": trace.name,
            "status": trace.status,
            "duration_ms": trace.duration_ms,
            "error_type": trace.error_type,
            "error_message": (trace.error_message or "")[:400] or None,
            "spans": compact_spans,
            "deterministic_findings": compact_findings,
        }
        return (
            "You are an AI agent observability assistant. Analyze ONLY the recorded trace evidence below. "
            "Do NOT claim confirmed root causes; frame explanations as grounded hypotheses. "
            "Return strict JSON with keys: "
            '{"summary": string, "hypotheses": [string], "recommended_checks": [string]}.\n\n'
            f"TRACE_DATA:\n{json.dumps(payload, default=str)}"
        )

    async def analyze_trace(
        self,
        trace: Trace,
        spans: list[Span],
        findings: list[AnalysisFinding],
    ) -> AIAnalysisResult:
        if not self.is_configured():
            return AIAnalysisResult(
                provider=self.name,
                model=self.model,
                available=False,
                status="unconfigured",
                summary=(
                    "Gemini AI analysis is not configured (GEMINI_API_KEY is empty). "
                    "Deterministic failure analysis remains fully active."
                ),
            )

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model}:generateContent"
        )
        body: dict[str, Any] = {
            "contents": [{"parts": [{"text": self._build_prompt(trace, spans, findings)}]}],
            "generationConfig": {
                "temperature": 0.2,
                "responseMimeType": "application/json",
            },
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                response = await client.post(
                    url,
                    headers={"x-goog-api-key": self.api_key},
                    json=body,
                )
            if response.status_code == 429:
                return AIAnalysisResult(
                    provider=self.name,
                    model=self.model,
                    available=True,
                    status="rate_limited",
                    summary=(
                        "Gemini API rate limit reached. Falling back to deterministic analysis."
                    ),
                )
            if response.status_code >= 400:
                return AIAnalysisResult(
                    provider=self.name,
                    model=self.model,
                    available=True,
                    status="error",
                    summary=(
                        f"Gemini API returned HTTP {response.status_code}. "
                        "Deterministic analysis results are unaffected."
                    ),
                )
            data = response.json()
            text = (
                data.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )
            parsed = json.loads(text) if text else {}
            return AIAnalysisResult(
                provider=self.name,
                model=self.model,
                available=True,
                status="completed",
                summary=str(parsed.get("summary", "")) or "Analysis completed.",
                hypotheses=[str(h) for h in parsed.get("hypotheses", []) if h],
                recommended_checks=[str(c) for c in parsed.get("recommended_checks", []) if c],
            )
        except httpx.TimeoutException:
            return AIAnalysisResult(
                provider=self.name,
                model=self.model,
                available=True,
                status="timeout",
                summary=(
                    "Gemini API request timed out after 15s. "
                    "Deterministic findings remain available."
                ),
            )
        except Exception:
            return AIAnalysisResult(
                provider=self.name,
                model=self.model,
                available=True,
                status="error",
                summary=(
                    "Could not parse or complete Gemini AI response. "
                    "Deterministic findings remain available."
                ),
            )


def get_ai_provider() -> AIProvider:
    return GeminiProvider()
