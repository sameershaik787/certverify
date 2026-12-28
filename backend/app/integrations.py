"""Approval-gated Google Sheets & Email delivery with bounded exponential backoff retries.

Emails are ONLY ever sent via `send_email_approved()` when the faculty approver
reviews the pre-filled Subject/To/Body in the Mail Composer and clicks Send Mail.
"""

from __future__ import annotations

import base64
import smtplib
import time
from email.message import EmailMessage
from typing import Literal

import httpx

from .config import Settings
from .pii import redact_text
from .schemas import SheetSyncRow

RETRYABLE_HTTP = frozenset({429, 500, 502, 503, 504})


def append_sheet_rows(
    rows: list[SheetSyncRow],
    settings: Settings,
    max_attempts: int = 3,
    backoff_base: float = 0.4,
) -> tuple[bool, str]:
    """Append approved decision rows to Google Sheets with retries on transient errors."""
    if not rows:
        return True, "No queued rows."
    if not (settings.google_access_token and settings.google_sheet_id):
        return False, "Google Sheets OAuth not configured; rows kept in local sync queue."

    url = (
        f"https://sheets.googleapis.com/v4/spreadsheets/{settings.google_sheet_id}"
        f"/values/{settings.google_sheet_tab}!A:H:append?valueInputOption=USER_ENTERED"
    )
    values = [
        [
            r.certId,
            r.rollNo,
            r.issuer,
            r.certType,
            r.verdict,
            r.facultyDecision,
            r.note,
            r.syncedAt,
        ]
        for r in rows
    ]
    headers = {"Authorization": f"Bearer {settings.google_access_token}"}
    last_err = ""
    for attempt in range(max_attempts):
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(url, headers=headers, json={"values": values})
            if resp.status_code in RETRYABLE_HTTP and attempt < max_attempts - 1:
                time.sleep(backoff_base * (2**attempt))
                continue
            resp.raise_for_status()
            return True, f"Synced {len(rows)} row(s) to Google Sheet."
        except Exception as exc:
            last_err = redact_text(str(exc))[:180]
            if attempt < max_attempts - 1:
                time.sleep(backoff_base * (2**attempt))
    return False, f"Google Sheets sync failed after {max_attempts} attempts: {last_err}"


def send_email_approved(
    to_email: str,
    subject: str,
    body: str,
    settings: Settings,
    max_attempts: int = 3,
    backoff_base: float = 0.4,
) -> tuple[bool, Literal["smtp", "gmail_api", "gmail_compose_fallback"], str | None, str]:
    """Deliver an email ONLY after explicit human review and Send Mail click.

    Supports:
    1. SMTP (e.g., Gmail App Password via SMTP_USER / SMTP_PASSWORD) with bounded retries.
    2. Gmail API messages.send (when GOOGLE_ACCESS_TOKEN is configured) with bounded retries.
    3. Honest fallback directing the UI to open pre-filled Gmail compose.
    """
    msg = EmailMessage()
    msg["To"] = to_email
    msg["Subject"] = subject
    msg["From"] = settings.smtp_from or settings.smtp_user or settings.demo_faculty_email
    msg.set_content(body)

    if settings.smtp_user and settings.smtp_password:
        last_err = ""
        for attempt in range(max_attempts):
            try:
                with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
                    server.ehlo()
                    server.starttls()
                    server.ehlo()
                    server.login(settings.smtp_user, settings.smtp_password)
                    server.send_message(msg)
                return (
                    True,
                    "smtp",
                    None,
                    f"Email delivered to {to_email} via SMTP ({settings.smtp_host}).",
                )
            except smtplib.SMTPAuthenticationError as exc:
                # Auth failure is non-retryable
                return False, "smtp", None, f"SMTP authentication failed: {redact_text(str(exc))[:160]}"
            except Exception as exc:
                last_err = redact_text(str(exc))[:160]
                if attempt < max_attempts - 1:
                    time.sleep(backoff_base * (2**attempt))
        return False, "smtp", None, f"SMTP send failed after {max_attempts} attempts: {last_err}"

    if settings.google_access_token:
        raw = base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")
        url = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
        headers = {"Authorization": f"Bearer {settings.google_access_token}"}
        last_err = ""
        for attempt in range(max_attempts):
            try:
                with httpx.Client(timeout=15.0) as client:
                    resp = client.post(url, headers=headers, json={"raw": raw})
                if resp.status_code in RETRYABLE_HTTP and attempt < max_attempts - 1:
                    time.sleep(backoff_base * (2**attempt))
                    continue
                resp.raise_for_status()
                msg_id = resp.json().get("id")
                return True, "gmail_api", msg_id, f"Email sent to {to_email} via Gmail API."
            except Exception as exc:
                last_err = redact_text(str(exc))[:160]
                if attempt < max_attempts - 1:
                    time.sleep(backoff_base * (2**attempt))
        return False, "gmail_api", None, f"Gmail API send failed after {max_attempts} attempts: {last_err}"

    return (
        False,
        "gmail_compose_fallback",
        None,
        "Direct SMTP / Gmail API is not configured in .env yet. Saved to Outbox — click 'Open in Gmail' to send directly from your email account.",
    )
