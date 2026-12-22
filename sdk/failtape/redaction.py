from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

REDACTED_VALUE = "[REDACTED]"

DEFAULT_SENSITIVE_KEYS: frozenset[str] = frozenset(
    {
        "password",
        "passwd",
        "pwd",
        "secret",
        "client_secret",
        "api_key",
        "apikey",
        "x-api-key",
        "token",
        "access_token",
        "refresh_token",
        "id_token",
        "auth_token",
        "authorization",
        "cookie",
        "set-cookie",
        "credit_card",
        "card_number",
        "cvv",
        "ssn",
        "private_key",
    }
)

_SECRET_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"(?i)\b(bearer\s+)[A-Za-z0-9._\-+/=]{8,}"), r"\1[REDACTED]"),
    (re.compile(r"\bsk-[A-Za-z0-9_\-]{12,}\b"), "[REDACTED]"),
    (re.compile(r"\bAIza[0-9A-Za-z_\-]{20,}\b"), "[REDACTED]"),
    (re.compile(r"\bft_live_[A-Za-z0-9_\-]{16,}\b"), "[REDACTED]"),
    (re.compile(r"\bat_live_[A-Za-z0-9_\-]{16,}\b"), "[REDACTED]"),
    (re.compile(r"\bghp_[A-Za-z0-9]{20,}\b"), "[REDACTED]"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "[REDACTED]"),
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"), "[REDACTED_PRIVATE_KEY]"),
]


def _is_sensitive_key(key: str, sensitive_keys: frozenset[str]) -> bool:
    normalized = key.strip().lower()
    if normalized in sensitive_keys:
        return True
    return any(
        token in normalized
        for token in ("password", "secret", "api_key", "apikey", "private_key", "access_token")
    )


def redact_string(value: str) -> str:
    result = value
    for pattern, replacement in _SECRET_PATTERNS:
        result = pattern.sub(replacement, result)
    return result


def redact_data(
    value: Any,
    extra_keys: Iterable[str] | None = None,
    _depth: int = 0,
) -> Any:
    """Recursively redact sensitive keys and secret-like strings before storage or export."""
    if _depth > 20:
        return "[REDACTED_MAX_DEPTH]"

    sensitive_keys = (
        DEFAULT_SENSITIVE_KEYS.union(k.strip().lower() for k in extra_keys if k and k.strip())
        if extra_keys
        else DEFAULT_SENSITIVE_KEYS
    )

    if isinstance(value, dict):
        cleaned: dict[str, Any] = {}
        for k, v in value.items():
            key_str = str(k)
            if _is_sensitive_key(key_str, sensitive_keys):
                cleaned[key_str] = REDACTED_VALUE
            else:
                cleaned[key_str] = redact_data(v, extra_keys=extra_keys, _depth=_depth + 1)
        return cleaned
    if isinstance(value, list):
        return [redact_data(item, extra_keys=extra_keys, _depth=_depth + 1) for item in value]
    if isinstance(value, tuple):
        return [redact_data(item, extra_keys=extra_keys, _depth=_depth + 1) for item in value]
    if isinstance(value, str):
        return redact_string(value)
    return value
