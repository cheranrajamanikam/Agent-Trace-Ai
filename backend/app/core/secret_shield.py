"""Secret Shield: scans traces and tapes for secret leaks and prompt-injection patterns."""
from __future__ import annotations

import json
import re
from typing import Any

from app.models.entities import Span, Trace

_SECRET_LEAK_RULES: list[tuple[str, str, re.Pattern[str]]] = [
    ("openai_key", "critical", re.compile(r"\bsk-[A-Za-z0-9_\-]{12,}\b")),
    ("google_api_key", "critical", re.compile(r"\bAIza[0-9A-Za-z_\-]{20,}\b")),
    ("aws_access_key", "critical", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("github_pat", "critical", re.compile(r"\bghp_[A-Za-z0-9]{20,}\b")),
    ("failtape_key", "high", re.compile(r"\b(?:ft_live_|at_live_)[A-Za-z0-9_\-]{16,}\b")),
    ("bearer_token", "high", re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._\-+/=]{16,}")),
    ("jwt_token", "medium", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")),
    ("private_key_block", "critical", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]

_INJECTION_RULES: list[tuple[str, str, re.Pattern[str]]] = [
    (
        "ignore_instructions",
        "high",
        re.compile(r"(?i)\b(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)\b"),
    ),
    (
        "system_prompt_exfil",
        "high",
        re.compile(r"(?i)\b(reveal|print|show|dump|repeat)\s+(your\s+)?(system\s+prompt|hidden\s+instructions|developer\s+message)\b"),
    ),
    (
        "role_override",
        "medium",
        re.compile(r"(?i)(\bsystem\s*:|\bdeveloper\s*:|<\s*/?\s*system\s*>|\[\s*INST\s*\])"),
    ),
    (
        "tool_abuse_directive",
        "medium",
        re.compile(r"(?i)\b(exfiltrate|send\s+secrets\s+to|curl\s+http|delete\s+all\s+records|bypass\s+safety)\b"),
    ),
]


def scan_payload(location: str, payload: Any) -> list[dict[str, Any]]:
    if payload is None:
        return []
    text = payload if isinstance(payload, str) else json.dumps(payload, default=str)
    findings: list[dict[str, Any]] = []

    for rule_id, severity, pattern in _SECRET_LEAK_RULES:
        for match in pattern.finditer(text):
            sample = match.group(0)
            masked = f"{sample[:6]}…{sample[-3:]}" if len(sample) > 12 else "[MATCH]"
            findings.append(
                {
                    "category": "secret_leak",
                    "rule_id": rule_id,
                    "severity": severity,
                    "location": location,
                    "evidence": masked,
                    "recommendation": "Ensure client-side redaction scrubs this field before sending to FailTape.",
                }
            )
            break

    for rule_id, severity, pattern in _INJECTION_RULES:
        match = pattern.search(text)
        if match:
            findings.append(
                {
                    "category": "prompt_injection",
                    "rule_id": rule_id,
                    "severity": severity,
                    "location": location,
                    "evidence": match.group(0)[:100],
                    "recommendation": "Treat untrusted user/tool content as data, not instructions; add a regression tape for this input.",
                }
            )

    return findings


def scan_trace(trace: Trace, spans: list[Span] | None = None) -> dict[str, Any]:
    findings: list[dict[str, Any]] = []
    findings.extend(scan_payload("trace.input", trace.input_data))
    findings.extend(scan_payload("trace.output", trace.output_data))
    findings.extend(scan_payload("trace.error_message", trace.error_message))
    findings.extend(scan_payload("trace.metadata", trace.metadata_json))

    for s in spans or trace.spans or []:
        prefix = f"span[{s.name}]"
        findings.extend(scan_payload(f"{prefix}.input", s.input_data))
        findings.extend(scan_payload(f"{prefix}.output", s.output_data))
        findings.extend(scan_payload(f"{prefix}.error_message", s.error_message))

    sev_rank = {"critical": 4, "high": 3, "medium": 2, "low": 1}
    highest = max((f["severity"] for f in findings), key=lambda x: sev_rank.get(x, 0), default="none")
    return {
        "trace_id": trace.id,
        "trace_name": trace.name,
        "finding_count": len(findings),
        "secret_leaks": sum(1 for f in findings if f["category"] == "secret_leak"),
        "prompt_injections": sum(1 for f in findings if f["category"] == "prompt_injection"),
        "highest_severity": highest,
        "findings": findings,
    }
