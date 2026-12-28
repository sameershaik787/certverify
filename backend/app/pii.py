"""Deterministic PII redaction applied before writing logs or error traces."""

from __future__ import annotations

import re

_EMAIL_RE = re.compile(
    r"\b([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b"
)
_PHONE_RE = re.compile(r"\b(?:\+?91[\s-]?)?[6-9]\d{9}\b")
_ROLL_DASH_RE = re.compile(r"\b([A-Z]{2,5})-(\d{2,4})\b")
# Matches common Indian university roll numbers like 22CSE045, CS2021045, 21A91A0501
_ROLL_COMPACT_RE = re.compile(
    r"\b(\d{2}[A-Z]{2,4})\d{3,4}\b|\b([A-Z]{2,4}\d{4})\d{2,4}\b|\b(\d{2}[A-Z]\d{2}[A-Z])\d{3,4}\b"
)


def mask_email(email: str) -> str:
    if "@" not in email:
        return "***@masked"
    user, dom = email.split("@", 1)
    prefix = user[:2] if len(user) >= 2 else user[:1]
    return f"{prefix}***@{dom}"


def mask_roll_no(roll_no: str) -> str:
    clean = roll_no.strip()
    if len(clean) <= 4:
        return "****"
    if "-" in clean:
        head, _ = clean.split("-", 1)
        return f"{head}-***"
    return f"{clean[:3]}***"


def redact_text(text: str) -> str:
    """Scrub emails, 10-digit Indian phone numbers, and roll numbers from log strings."""
    if not text:
        return ""
    out = _EMAIL_RE.sub(r"\1***@\2", text)
    out = _PHONE_RE.sub("[PHONE_REDACTED]", out)
    out = _ROLL_DASH_RE.sub(r"\1-***", out)
    out = _ROLL_COMPACT_RE.sub(
        lambda m: f"{(m.group(1) or m.group(2) or m.group(3))}***", out
    )
    return out
