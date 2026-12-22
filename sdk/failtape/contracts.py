from __future__ import annotations

from typing import Any


class ToolContractViolation(ValueError):
    """Raised when a tool call request or response violates its registered JSON Schema."""

    def __init__(self, tool_name: str, direction: str, errors: list[str]) -> None:
        self.tool_name = tool_name
        self.direction = direction
        self.errors = errors
        super().__init__(
            f"Tool contract violation on '{tool_name}' ({direction}): {'; '.join(errors)}"
        )


def _type_matches(value: Any, expected: str) -> bool:
    if expected == "string":
        return isinstance(value, str)
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if expected == "boolean":
        return isinstance(value, bool)
    if expected == "object":
        return isinstance(value, dict)
    if expected == "array":
        return isinstance(value, list)
    if expected == "null":
        return value is None
    return True


def validate_json_schema(payload: Any, schema: dict[str, Any]) -> list[str]:
    """Validate payload against JSON Schema using jsonschema if available, else stdlib subset."""
    try:
        import jsonschema  # type: ignore[import-not-found]

        validator = jsonschema.Draft7Validator(schema)
        return [err.message for err in sorted(validator.iter_errors(payload), key=lambda e: list(e.path))]
    except ImportError:
        pass

    errors: list[str] = []

    def _check(val: Any, sch: dict[str, Any], path: str) -> None:
        expected_type = sch.get("type")
        if isinstance(expected_type, str) and not _type_matches(val, expected_type):
            errors.append(f"{path}: expected type '{expected_type}', got '{type(val).__name__}'")
            return
        if "enum" in sch and val not in sch["enum"]:
            errors.append(f"{path}: value {val!r} not in enum {sch['enum']}")
        if isinstance(val, str):
            if "minLength" in sch and len(val) < int(sch["minLength"]):
                errors.append(f"{path}: length < minLength {sch['minLength']}")
            if "maxLength" in sch and len(val) > int(sch["maxLength"]):
                errors.append(f"{path}: length > maxLength {sch['maxLength']}")
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            if "minimum" in sch and val < sch["minimum"]:
                errors.append(f"{path}: value {val} < minimum {sch['minimum']}")
            if "maximum" in sch and val > sch["maximum"]:
                errors.append(f"{path}: value {val} > maximum {sch['maximum']}")
        if isinstance(val, dict):
            for req in sch.get("required", []):
                if req not in val:
                    errors.append(f"{path}: missing required property '{req}'")
            props = sch.get("properties", {})
            for key, sub_schema in props.items():
                if key in val and isinstance(sub_schema, dict):
                    _check(val[key], sub_schema, f"{path}.{key}")
            if sch.get("additionalProperties") is False:
                extra = sorted(set(val) - set(props))
                if extra:
                    errors.append(f"{path}: unexpected properties {extra}")

    _check(payload, schema, "$")
    return errors


class ToolContractRegistry:
    """In-memory registry for validating tool arguments and responses against contracts."""

    def __init__(self) -> None:
        self._schemas: dict[str, dict[str, dict[str, Any]]] = {}

    def register(
        self,
        tool_name: str,
        *,
        input_schema: dict[str, Any] | None = None,
        output_schema: dict[str, Any] | None = None,
    ) -> None:
        self._schemas[tool_name] = {
            "input": input_schema or {},
            "output": output_schema or {},
        }

    def check_input(self, tool_name: str, payload: Any, *, raise_on_error: bool = True) -> list[str]:
        sch = self._schemas.get(tool_name, {}).get("input")
        if not sch:
            return []
        errs = validate_json_schema(payload, sch)
        if errs and raise_on_error:
            raise ToolContractViolation(tool_name, "input", errs)
        return errs

    def check_output(self, tool_name: str, payload: Any, *, raise_on_error: bool = True) -> list[str]:
        sch = self._schemas.get(tool_name, {}).get("output")
        if not sch:
            return []
        errs = validate_json_schema(payload, sch)
        if errs and raise_on_error:
            raise ToolContractViolation(tool_name, "output", errs)
        return errs
