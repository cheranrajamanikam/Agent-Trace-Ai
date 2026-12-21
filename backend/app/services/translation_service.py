from __future__ import annotations

import json
import re
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.redaction import redact_data
from app.models.entities import Trace

LANGUAGE_NAMES: dict[str, str] = {
    "en": "English",
    "hi": "Hindi",
    "kn": "Kannada",
    "ta": "Tamil",
    "es": "Spanish",
    "fr": "French",
}

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_KANNADA_RE = re.compile(r"[\u0C80-\u0CFF]")
_TAMIL_RE = re.compile(r"[\u0B80-\u0BFF]")
_SPANISH_HINTS = ("gracias", "hola", "por favor", "error de", "reembolso", "pedido", "necesito", "cómo", "¿")
_FRENCH_HINTS = ("bonjour", "merci", "s'il vous", "remboursement", "commande", "besoin", "problème", "être")


def _extract_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        return " ".join(_extract_text(v) for k, v in value.items() if k not in {"id", "trace_id", "span_id"})
    if isinstance(value, list):
        return " ".join(_extract_text(x) for x in value)
    return ""


def detect_language(value: Any) -> str:
    text = _extract_text(value).strip()
    if not text:
        return "en"
    if _DEVANAGARI_RE.search(text):
        return "hi"
    if _KANNADA_RE.search(text):
        return "kn"
    if _TAMIL_RE.search(text):
        return "ta"
    lower = text.lower()
    if any(h in lower for h in _SPANISH_HINTS):
        return "es"
    if any(h in lower for h in _FRENCH_HINTS):
        return "fr"
    return "en"


async def translate_trace_payload(
    trace: Trace,
    target_language: str,
) -> dict[str, Any]:
    """Translate natural-language trace summary/IO/error safely (redacted, preserving originals)."""
    lang = target_language.strip().lower()
    if lang not in LANGUAGE_NAMES:
        lang = "en"
    source_lang = trace.detected_language or detect_language([trace.input_data, trace.output_data])

    safe_input = redact_data(trace.input_data)
    safe_output = redact_data(trace.output_data)
    safe_error = redact_data(trace.error_message) if trace.error_message else None

    if source_lang == lang:
        return {
            "source_language": source_lang,
            "target_language": lang,
            "translated_summary": f"Trace '{trace.name}' ended with status '{trace.status}'.",
            "translated_input": safe_input,
            "translated_output": safe_output,
            "translated_error": safe_error,
            "provider": "passthrough",
        }

    settings = get_settings()
    if not settings.ai_provider_configured:
        return {
            "source_language": source_lang,
            "target_language": lang,
            "translated_summary": (
                f"[{LANGUAGE_NAMES[lang]} summary unavailable — GEMINI_API_KEY not configured] "
                f"Original trace '{trace.name}' ({source_lang}) status={trace.status}."
            ),
            "translated_input": safe_input,
            "translated_output": safe_output,
            "translated_error": safe_error,
            "provider": "unconfigured",
        }

    prompt = (
        f"Translate ONLY natural-language prose values (not JSON keys, IDs, code, or stack traces) "
        f"from {LANGUAGE_NAMES.get(source_lang, source_lang)} into {LANGUAGE_NAMES[lang]}. "
        "Return strict JSON with keys: "
        '{"translated_summary": string, "translated_input": any, "translated_output": any, "translated_error": string|null}.\n'
        f"DATA:\n{json.dumps({'name': trace.name, 'status': trace.status, 'input': safe_input, 'output': safe_output, 'error': safe_error}, ensure_ascii=False, default=str)}"
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            resp = await client.post(
                url,
                headers={"x-goog-api-key": settings.gemini_api_key.strip()},
                json={
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"temperature": 0.1, "responseMimeType": "application/json"},
                },
            )
        if resp.status_code != 200:
            raise RuntimeError(f"HTTP {resp.status_code}")
        raw_text = (
            resp.json()
            .get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "{}")
        )
        parsed = json.loads(raw_text)
        return {
            "source_language": source_lang,
            "target_language": lang,
            "translated_summary": str(parsed.get("translated_summary") or f"{trace.name} ({trace.status})"),
            "translated_input": parsed.get("translated_input", safe_input),
            "translated_output": parsed.get("translated_output", safe_output),
            "translated_error": parsed.get("translated_error", safe_error),
            "provider": f"gemini:{settings.gemini_model}",
        }
    except Exception:
        return {
            "source_language": source_lang,
            "target_language": lang,
            "translated_summary": f"Translation provider error; showing redacted original ({source_lang}).",
            "translated_input": safe_input,
            "translated_output": safe_output,
            "translated_error": safe_error,
            "provider": "fallback_error",
        }
