"""Deterministic PII detection and masking before logs, memory, or eval persistence."""

import re
from typing import Any, Literal

from schema.career import PiiFinding, PiiMaskResult

CPF_PATTERN = re.compile(r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b")
EMAIL_PATTERN = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_PATTERN = re.compile(
    r"(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,3}\)[\s.-]?|\b\d{2,3}[\s.-])\d{4,5}[\s.-]?\d{4}\b"
)
ADDRESS_PATTERN = re.compile(
    r"\b(?:Rua|Avenida|Av\.|Travessa|Alameda|Street|St\.|Ave\.|Road|Rd\.)\s+[A-Za-zÀ-ÿ0-9\s.,'-]{4,80}\d{1,5}(?:[^\n|]{0,50})?",
    re.IGNORECASE,
)


def mask_pii(text: str) -> PiiMaskResult:
    """Deterministically redact CPF, email, phone, and street address fields."""
    if not text:
        return PiiMaskResult(masked_text="", findings=[])

    findings: list[PiiFinding] = []
    masked = text

    patterns: list[tuple[re.Pattern[str], Literal["CPF", "EMAIL", "PHONE", "ADDRESS"], str]] = [
        (CPF_PATTERN, "CPF", "[CPF_MASKED]"),
        (EMAIL_PATTERN, "EMAIL", "[EMAIL_MASKED]"),
        (PHONE_PATTERN, "PHONE", "[PHONE_MASKED]"),
        (ADDRESS_PATTERN, "ADDRESS", "[ADDRESS_MASKED]"),
    ]

    for regex, pii_type, replacement in patterns:

        def _replace(
            match: re.Match[str],
            *,
            kind: Literal["CPF", "EMAIL", "PHONE", "ADDRESS"] = pii_type,
            token: str = replacement,
        ) -> str:
            findings.append(
                PiiFinding(type=kind, original=match.group(0).strip(), replacement=token)
            )
            return token

        masked = regex.sub(_replace, masked)

    return PiiMaskResult(masked_text=masked, findings=findings)


def contains_raw_pii(text: str) -> bool:
    return len(mask_pii(text).findings) > 0


def sanitize_for_logging(value: Any) -> Any:
    """Recursively mask PII in strings, lists, and dicts prior to persistence or telemetry."""
    if isinstance(value, str):
        return mask_pii(value).masked_text
    if isinstance(value, list):
        return [sanitize_for_logging(item) for item in value]
    if isinstance(value, dict):
        return {k: sanitize_for_logging(v) for k, v in value.items()}
    return value
