"""Vision LLM structured extraction (Gemini REST) + local Windows OCR fallback.

Priority:
1. Gemini Vision (strict JSON schema) when GEMINI_API_KEY is configured.
2. Built-in local Windows Media OCR + ink check on images when GEMINI_API_KEY is unset.
3. Honest blank manual_fallback when neither is available (e.g. scanned PDF on Linux).
"""

from __future__ import annotations

import base64
import json
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

import httpx

from .config import Settings
from .local_ocr import extract_locally
from .pii import redact_text
from .schemas import ExtractedFields, LlmCallLog

EXTRACTION_PROMPT = (
    "You are extracting structured credential data from a student certificate "
    "(internship, MOOC/NPTEL, vendor certification like Oracle/AWS/Google/Microsoft, "
    "workshop, or hackathon). Return strictly valid JSON matching the schema. Rules:\n"
    "- Convert all dates to ISO YYYY-MM-DD (or empty string if unreadable).\n"
    "- If the certificate has only a single Issue Date (e.g. 'August 30, 2026'), put it in end_date and leave start_date empty.\n"
    "- Leave roll_no empty if not printed on the certificate (do not invent one).\n"
    "- Set signature_present=true ONLY if an actual handwritten/digital signature mark is visibly present.\n"
    "- Set image_quality to one of: clean, tilted, blurry, compressed, cropped.\n"
    "- Estimate confidence conservatively between 0.0 and 1.0."
)

RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "student_name": {"type": "STRING"},
        "roll_no": {"type": "STRING"},
        "issuer": {"type": "STRING"},
        "cert_type": {
            "type": "STRING",
            "enum": ["internship", "mooc", "workshop", "hackathon", "certification"],
        },
        "title": {"type": "STRING"},
        "start_date": {"type": "STRING"},
        "end_date": {"type": "STRING"},
        "duration_weeks": {"type": "NUMBER"},
        "duration_hours": {"type": "NUMBER"},
        "credential_id": {"type": "STRING"},
        "signature_present": {"type": "BOOLEAN"},
        "seal_present": {"type": "BOOLEAN"},
        "image_quality": {
            "type": "STRING",
            "enum": ["clean", "tilted", "blurry", "compressed", "cropped"],
        },
        "confidence": {"type": "NUMBER"},
    },
    "required": [
        "student_name",
        "roll_no",
        "issuer",
        "cert_type",
        "start_date",
        "end_date",
        "signature_present",
        "image_quality",
        "confidence",
    ],
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _estimate_cost(in_tok: int, out_tok: int, settings: Settings) -> float:
    return round(
        (in_tok / 1_000_000.0) * settings.input_cost_per_1m
        + (out_tok / 1_000_000.0) * settings.output_cost_per_1m,
        6,
    )


def extract_certificate_fields(
    cert_id: str,
    file_bytes: bytes,
    mime_type: str,
    file_name: str,
    settings: Settings,
    stored_path: Path | None = None,
) -> tuple[
    ExtractedFields,
    str,
    LlmCallLog,
    Literal["gemini_vision", "local_ocr", "manual_fallback"],
]:
    call_id = f"CALL-{uuid.uuid4().hex[:6].upper()}"
    ts = _now_iso()

    # 1. Local OCR / PDF text extraction fallback when GEMINI_API_KEY is unset
    if not settings.gemini_api_key.strip():
        if stored_path is not None and mime_type in ("image/png", "image/jpeg", "application/pdf"):
            t0 = time.perf_counter()
            fields, raw_text = extract_locally(stored_path, file_name, mime_type)
            latency_ms = int((time.perf_counter() - t0) * 1000)
            if raw_text:
                engine_label = "pypdf (local PDF text)" if mime_type == "application/pdf" else "windows-media-ocr (local)"
                log = LlmCallLog(
                    id=call_id,
                    timestamp=ts,
                    certId=cert_id,
                    model=engine_label,
                    promptVersion="local_win_ocr",
                    latencyMs=latency_ms,
                    inputTokens=0,
                    outputTokens=0,
                    costUsd=0.0,
                    status="FALLBACK_LOCAL_OCR",
                    retries=0,
                    note=redact_text(
                        f"{engine_label} read {len(raw_text.splitlines())} lines; issuer={fields.issuer or '?'}, sig={fields.signature_present}, conf={fields.confidence:.2f}"
                    ),
                )
                return fields, raw_text, log, "local_ocr"

        inferred_type = (
            "mooc"
            if any(k in file_name.lower() for k in ("nptel", "coursera", "mooc"))
            else "certification"
            if any(k in file_name.lower() for k in ("oracle", "aws", "azure", "cert"))
            else "workshop"
            if "workshop" in file_name.lower()
            else "hackathon"
            if "hack" in file_name.lower()
            else "internship"
        )
        fallback = ExtractedFields(cert_type=inferred_type, confidence=0.0)  # type: ignore[arg-type]
        log = LlmCallLog(
            id=call_id,
            timestamp=ts,
            certId=cert_id,
            model="none (GEMINI_API_KEY unset)",
            promptVersion="manual_fallback",
            latencyMs=0,
            inputTokens=0,
            outputTokens=0,
            costUsd=0.0,
            status="FALLBACK_MANUAL",
            retries=0,
            note="Uploaded file saved; set GEMINI_API_KEY for live Vision extraction or review manually.",
        )
        return fallback, "", log, "manual_fallback"

    # 2. Live Gemini Vision REST API
    endpoint = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.gemini_model}:generateContent?key={settings.gemini_api_key}"
    )
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": EXTRACTION_PROMPT},
                    {
                        "inline_data": {
                            "mime_type": mime_type,
                            "data": base64.b64encode(file_bytes).decode("ascii"),
                        }
                    },
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.0,
            "responseMimeType": "application/json",
            "responseSchema": RESPONSE_SCHEMA,
        },
    }

    t0 = time.perf_counter()
    last_err = ""
    retries = 0
    for attempt in range(3):
        try:
            with httpx.Client(timeout=35.0) as client:
                resp = client.post(endpoint, json=payload)
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                retries += 1
                time.sleep(0.75 * (2**attempt))
                continue
            resp.raise_for_status()
            data = resp.json()
            latency_ms = int((time.perf_counter() - t0) * 1000)

            usage = data.get("usageMetadata", {})
            in_tok = int(usage.get("promptTokenCount", 0))
            out_tok = int(usage.get("candidatesTokenCount", 0))
            raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
            parsed_json = json.loads(raw_text)
            fields = ExtractedFields.model_validate(parsed_json)

            log = LlmCallLog(
                id=call_id,
                timestamp=ts,
                certId=cert_id,
                model=settings.gemini_model,
                promptVersion="v2_vision_json",
                latencyMs=latency_ms,
                inputTokens=in_tok,
                outputTokens=out_tok,
                costUsd=_estimate_cost(in_tok, out_tok, settings),
                status="RETRY_OK" if retries > 0 else "OK",
                retries=retries,
                note=redact_text(
                    f"Extracted JSON schema valid; sig={fields.signature_present}, conf={fields.confidence:.2f}"
                ),
            )
            return fields, raw_text, log, "gemini_vision"
        except Exception as exc:
            last_err = redact_text(str(exc))[:180]
            if attempt < 2:
                retries += 1
                time.sleep(0.75 * (2**attempt))

    latency_ms = int((time.perf_counter() - t0) * 1000)
    err_log = LlmCallLog(
        id=call_id,
        timestamp=ts,
        certId=cert_id,
        model=settings.gemini_model,
        promptVersion="v2_vision_json",
        latencyMs=latency_ms,
        inputTokens=0,
        outputTokens=0,
        costUsd=0.0,
        status="SCHEMA_ERROR",
        retries=retries,
        note=f"Extraction failed, routed to manual review: {last_err}",
    )
    return ExtractedFields(confidence=0.0), "", err_log, "gemini_vision"
