"""Tool Contract validation service (uses jsonschema when installed, stdlib fallback)."""
from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import ToolContract, Trace


def _type_matches(value: Any, expected: str) -> bool:
    return {
        "string": lambda v: isinstance(v, str),
        "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
        "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
        "boolean": lambda v: isinstance(v, bool),
        "object": lambda v: isinstance(v, dict),
        "array": lambda v: isinstance(v, list),
        "null": lambda v: v is None,
    }.get(expected, lambda _v: True)(value)


def validate_schema(payload: Any, schema: dict[str, Any]) -> list[str]:
    if not schema:
        return []
    try:
        import jsonschema  # type: ignore[import-not-found]

        validator = jsonschema.Draft7Validator(schema)
        return [e.message for e in sorted(validator.iter_errors(payload), key=lambda err: list(err.path))]
    except ImportError:
        pass

    errors: list[str] = []

    def _walk(val: Any, sch: dict[str, Any], path: str) -> None:
        et = sch.get("type")
        if isinstance(et, str) and not _type_matches(val, et):
            errors.append(f"{path}: expected {et}, got {type(val).__name__}")
            return
        if "enum" in sch and val not in sch["enum"]:
            errors.append(f"{path}: {val!r} not in enum {sch['enum']}")
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            if "minimum" in sch and val < sch["minimum"]:
                errors.append(f"{path}: {val} < minimum {sch['minimum']}")
            if "maximum" in sch and val > sch["maximum"]:
                errors.append(f"{path}: {val} > maximum {sch['maximum']}")
        if isinstance(val, str) and "minLength" in sch and len(val) < int(sch["minLength"]):
            errors.append(f"{path}: length < {sch['minLength']}")
        if isinstance(val, dict):
            for req in sch.get("required", []):
                if req not in val:
                    errors.append(f"{path}: missing required key '{req}'")
            props = sch.get("properties", {})
            for k, sub in props.items():
                if k in val and isinstance(sub, dict):
                    _walk(val[k], sub, f"{path}.{k}")
            if sch.get("additionalProperties") is False:
                extra = sorted(set(val) - set(props))
                if extra:
                    errors.append(f"{path}: unexpected keys {extra}")

    _walk(payload, schema, "$")
    return errors


def validate_trace_against_contracts(db: Session, trace: Trace) -> dict[str, Any]:
    contracts = {
        c.tool_name: c
        for c in db.execute(
            select(ToolContract).where(
                ToolContract.workspace_id == trace.workspace_id,
                ToolContract.project_id == trace.project_id,
            )
        )
        .scalars()
        .all()
    }
    violations: list[dict[str, Any]] = []
    checked = 0
    for s in trace.spans or []:
        tname = s.tool_name
        if not tname or tname not in contracts:
            continue
        contract = contracts[tname]
        checked += 1
        in_errs = validate_schema(s.input_data, contract.input_schema_json or {})
        out_errs = (
            validate_schema(s.output_data, contract.output_schema_json or {})
            if s.status == "success"
            else []
        )
        if in_errs or out_errs:
            contract.violation_count += 1
            violations.append(
                {
                    "span_id": s.id,
                    "span_name": s.name,
                    "tool_name": tname,
                    "input_errors": in_errs,
                    "output_errors": out_errs,
                }
            )
    if violations:
        db.commit()
    return {
        "trace_id": trace.id,
        "contracts_checked": checked,
        "violation_count": len(violations),
        "violations": violations,
    }
