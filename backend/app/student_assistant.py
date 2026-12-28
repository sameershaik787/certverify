"""Friendly AI coaching suggestions for students uploading certificates.

Combines deterministic rule results + retrieved Policy Handbook RAG clauses
(and optional Gemini synthesis when GEMINI_API_KEY is configured) so students
immediately understand what looks good, what might delay approval, and how to fix it.
"""

from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timezone

import httpx

from .config import Settings
from .pii import redact_text
from .rag_engine import rag_index
from .schemas import AiSuggestion, CertificateRecord, EvaluationResult, LlmCallLog

_FALLBACK_TIPS: dict[str, tuple[str, str, str]] = {
    "MISSING_SIGNATURE": (
        "Add a signed copy",
        "Your certificate does not show a visible signature mark. Faculty reviewers need an authorized HR, faculty, or issuer signature (or a verifiable online credential link).",
        "Re-upload the official signed PDF or include a copy showing the signatory clearly.",
    ),
    "SHORT_DURATION": (
        "Duration below minimum requirement",
        "The detected internship weeks or course hours are below the department threshold.",
        "Double-check the printed dates/hours—or attach a supporting mentor completion letter if combined from multiple phases.",
    ),
    "DATE_INVALID": (
        "Issue date missing or unclear",
        "No valid date could be read from your file. Certificates without an issue date are held for manual review.",
        "Upload the original PDF or a sharper image with the issue date clearly visible.",
    ),
    "OUTSIDE_AY_WINDOW": (
        "Date outside current academic year",
        "This certificate appears to be issued outside the AY 2026–27 credit window.",
        "Check if a newer certificate is available, or include HoD/Dean condonation approval in your submission.",
    ),
    "DUPLICATE_CERT": (
        "Possible duplicate submission",
        "A certificate with the same file hash or credential ID already exists in the system.",
        "Submit a different credential—or use 'Re-upload Fixed Copy' on your rejected item instead of creating a new entry.",
    ),
    "UNAPPROVED_ISSUER": (
        "Issuer not yet on pre-approved list",
        "Your issuing organization isn't in the 130-issuer whitelist yet, so faculty will verify it manually.",
        "Make sure the organization's official name, logo, and verification URL are clearly visible.",
    ),
    "ROSTER_FUZZY_REVIEW": (
        "Name spelling or initial difference",
        "The name on the certificate uses an initial or slight spelling variation compared to your roster profile.",
        "Ensure your roll number is correct so the coordinator can quickly confirm it belongs to you.",
    ),
    "EXTERNAL_VENDOR_NAME_CHECK": (
        "External vendor certificate detected",
        "External certifications (Oracle, AWS, Google, Microsoft, etc.) often omit college roll numbers—that's completely normal!",
        "Keep the credential ID visible so faculty can verify your badge on the issuer portal.",
    ),
    "LOW_IMAGE_QUALITY": (
        "Image looks blurry or cropped",
        "Low sharpness or cropped edges make fields harder to read and can delay approval.",
        "Retake the photo in bright light, flat on a desk, with all four corners inside the frame (or upload the original PDF).",
    ),
    "LOW_CONFIDENCE": (
        "Double-check extracted details",
        "Automatic reading had lower confidence on some fields of your file.",
        "Compare the preview with your expected name, date, and credential ID before finishing.",
    ),
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def generate_student_suggestions(
    record: CertificateRecord,
    evaluation: EvaluationResult,
    settings: Settings,
) -> tuple[list[AiSuggestion], LlmCallLog | None]:
    """Produce actionable, RAG-cited coaching tips tailored to this certificate."""
    issues = [c for c in evaluation.checks if c.status != "pass"]

    # Retrieve relevant Policy RAG clause(s) for grounding
    flag_query = " ".join(c.code.replace("_", " ") for c in issues)
    rag_hits = rag_index.retrieve(
        f"{record.extracted.cert_type} {record.extracted.issuer} {flag_query}".strip(),
        top_k=2,
    )
    top_ref = f"{rag_hits[0]['section']} ({rag_hits[0]['fileName']}, p.{rag_hits[0]['page']})" if rag_hits else ""

    # Optional Gemini LLM student coaching (strictly structured JSON + logged + retried)
    llm_err_log: LlmCallLog | None = None
    if settings.gemini_api_key.strip() and issues:
        context = "\n".join(f"- {c.code}: {c.detail}" for c in issues)
        policy_txt = "\n".join(f"[{r['section']}] {r['quote']}" for r in rag_hits)
        prompt = (
            "You are a friendly college advisor helping a student understand why their uploaded "
            "certificate might be delayed or rejected. Return a JSON array of 1–3 concise objects "
            "with keys: severity ('warning'|'tip'|'pass'), title (max 7 words), message (1 sentence), "
            "fixStep (1 actionable sentence), policyRef (section code like '§4.1' or ''). "
            "Use ONLY the checks and policy excerpts below.\n\n"
            f"CERT: {record.extracted.cert_type} from {record.extracted.issuer or 'unknown'}\n"
            f"CHECKS:\n{context}\n\nPOLICY:\n{policy_txt}"
        )
        endpoint = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{settings.gemini_model}:generateContent?key={settings.gemini_api_key}"
        )
        t0 = time.perf_counter()
        retries = 0
        last_err = ""
        for attempt in range(2):
            try:
                with httpx.Client(timeout=15.0) as client:
                    resp = client.post(
                        endpoint,
                        json={
                            "contents": [{"parts": [{"text": prompt}]}],
                            "generationConfig": {
                                "temperature": 0.2,
                                "responseMimeType": "application/json",
                            },
                        },
                    )
                if resp.status_code in (429, 500, 502, 503, 504) and attempt < 1:
                    retries += 1
                    time.sleep(0.5)
                    continue
                resp.raise_for_status()
                data = resp.json()
                latency_ms = int((time.perf_counter() - t0) * 1000)
                usage = data.get("usageMetadata", {})
                in_tok = int(usage.get("promptTokenCount", 0))
                out_tok = int(usage.get("candidatesTokenCount", 0))
                cost = round(
                    (in_tok / 1_000_000.0) * settings.input_cost_per_1m
                    + (out_tok / 1_000_000.0) * settings.output_cost_per_1m,
                    6,
                )
                raw = data["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(raw)
                if isinstance(parsed, list) and parsed:
                    log = LlmCallLog(
                        id=f"TIP-{uuid.uuid4().hex[:6].upper()}",
                        timestamp=_now_iso(),
                        certId=record.id,
                        model=settings.gemini_model,
                        promptVersion="student_coach",
                        latencyMs=latency_ms,
                        inputTokens=in_tok,
                        outputTokens=out_tok,
                        costUsd=cost,
                        status="RETRY_OK" if retries > 0 else "OK",
                        retries=retries,
                        note=redact_text(f"Generated {min(4, len(parsed))} student coaching tip(s)."),
                    )
                    return [AiSuggestion.model_validate(item) for item in parsed[:4]], log
            except Exception as exc:
                last_err = redact_text(str(exc))[:160]
                if attempt < 1:
                    retries += 1
                    time.sleep(0.5)

        llm_err_log = LlmCallLog(
            id=f"TIP-{uuid.uuid4().hex[:6].upper()}",
            timestamp=_now_iso(),
            certId=record.id,
            model=settings.gemini_model,
            promptVersion="student_coach",
            latencyMs=int((time.perf_counter() - t0) * 1000),
            inputTokens=0,
            outputTokens=0,
            costUsd=0.0,
            status="SCHEMA_ERROR",
            retries=retries,
            note=f"Student coach LLM failed, used deterministic RAG tips: {last_err}",
        )

    # Deterministic, zero-hallucination RAG-cited coaching
    suggestions: list[AiSuggestion] = []
    if not issues:
        suggestions.append(
            AiSuggestion(
                severity="pass",
                title="Ready for fast approval",
                message=f"Your {record.extracted.cert_type} certificate passed all automated checks ({record.extracted.issuer or 'issuer'}).",
                fixStep="No action needed — wait for the faculty coordinator's final sign-off.",
                policyRef=top_ref,
            )
        )
        return suggestions, llm_err_log

    for chk in issues[:4]:
        info = _FALLBACK_TIPS.get(chk.code)
        if info:
            title, msg, fix = info
        else:
            title, msg, fix = (
                chk.label,
                chk.detail,
                "Verify this detail against your original certificate before coordinator review.",
            )
        clause_hits = rag_index.retrieve(f"{chk.code.replace('_', ' ')} {record.extracted.cert_type}", top_k=1)
        ref = f"{clause_hits[0]['section']} · p.{clause_hits[0]['page']}" if clause_hits else top_ref
        suggestions.append(
            AiSuggestion(
                severity="warning" if chk.status == "fail" else "tip",
                title=title,
                message=msg,
                fixStep=fix,
                policyRef=ref,
            )
        )
    return suggestions, llm_err_log
