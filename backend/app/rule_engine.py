"""Pure deterministic Python rule engine — production-calibrated for real vendor certificates."""

from __future__ import annotations

import re
from datetime import date

from .schemas import (
    CertificateRecord,
    EvaluationResult,
    ExtractedFields,
    PolicyRules,
    RosterStudent,
    RuleCheckResult,
    Verdict,
)


def _norm(value: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", value.lower())).strip()


def levenshtein(a: str, b: str) -> int:
    m, n = len(a), len(b)
    if m == 0:
        return n
    if n == 0:
        return m
    prev = list(range(n + 1))
    for i in range(1, m + 1):
        curr = [i] + [0] * n
        for j in range(1, n + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            curr[j] = min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
        prev = curr
    return prev[n]


def name_similarity(extracted_name: str, roster_name: str) -> float:
    a, b = _norm(extracted_name), _norm(roster_name)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0

    # Initial expansion ("R. Kumar" vs "Rahul Kumar")
    pa, pb = a.split(" "), b.split(" ")
    if len(pa) >= 2 and len(pb) >= 2 and pa[-1] == pb[-1]:
        if (len(pa[0]) <= 2 and pb[0].startswith(pa[0][0])) or (
            len(pb[0]) <= 2 and pa[0].startswith(pb[0][0])
        ):
            return 0.84

    dist = levenshtein(a, b)
    return max(0.0, 1.0 - dist / max(len(a), len(b)))


def _parse_iso(value: str) -> date | None:
    try:
        return date.fromisoformat(value.strip())
    except (ValueError, AttributeError):
        return None


def compute_weeks_between(start_date: str, end_date: str) -> float:
    s = _parse_iso(start_date)
    e = _parse_iso(end_date)
    if not s or not e or e < s:
        return -1.0
    days = (e - s).days + 1
    return round(days / 7.0, 1)


def is_issuer_approved(issuer: str, approved_list: list[str]) -> bool:
    norm = _norm(issuer)
    if not norm:
        return False
    for entry in approved_list:
        a = _norm(entry)
        if a and (norm == a or a in norm or norm in a):
            return True
    return False


def evaluate_record(
    record: CertificateRecord,
    all_records: list[CertificateRecord],
    roster: list[RosterStudent],
    rules: PolicyRules,
    override_fields: ExtractedFields | None = None,
) -> EvaluationResult:
    f = override_fields or record.extracted
    checks: list[RuleCheckResult] = []

    # 1. Roster lookup: roll_no first, fallback to name search on external vendor certs
    roll_norm = f.roll_no.strip().upper()
    roster_match = next((s for s in roster if roll_norm and s.rollNo.upper() == roll_norm), None)
    sim = 0.0

    if roster_match is not None:
        sim = name_similarity(f.student_name, roster_match.fullName)
        pct = round(sim * 100)
        if sim >= rules.fuzzyNamePassThreshold:
            checks.append(
                RuleCheckResult(
                    code="ROSTER_EXACT",
                    label="Name Match",
                    status="pass",
                    detail=f'"{f.student_name}" matches "{roster_match.fullName}" ({pct}%).',
                    blocking=False,
                )
            )
        elif sim >= rules.fuzzyNameReviewThreshold:
            checks.append(
                RuleCheckResult(
                    code="ROSTER_FUZZY_REVIEW",
                    label="Name Match",
                    status="warn",
                    detail=f'"{f.student_name}" vs roster "{roster_match.fullName}" ({pct}% — initial/spelling check).',
                    blocking=False,
                )
            )
        else:
            checks.append(
                RuleCheckResult(
                    code="ROSTER_NOT_FOUND",
                    label="Name Match",
                    status="fail",
                    detail=f'Name mismatch: "{f.student_name}" vs roster "{roster_match.fullName}" ({pct}%).',
                    blocking=True,
                )
            )
    elif not roll_norm and f.student_name.strip():
        # External certificates (Oracle, AWS, Coursera, Google) omit college roll numbers!
        best_student = None
        best_sim = 0.0
        for s in roster:
            sc = name_similarity(f.student_name, s.fullName)
            if sc > best_sim:
                best_sim = sc
                best_student = s
        if best_student and best_sim >= rules.fuzzyNameReviewThreshold:
            roster_match = best_student
            sim = best_sim
            checks.append(
                RuleCheckResult(
                    code="ROSTER_EXACT" if best_sim >= rules.fuzzyNamePassThreshold else "ROSTER_FUZZY_REVIEW",
                    label="Name Match",
                    status="pass" if best_sim >= rules.fuzzyNamePassThreshold else "warn",
                    detail=f'Matched by name to {best_student.fullName} ({best_student.rollNo}, {round(best_sim * 100)}%).',
                    blocking=False,
                )
            )
        else:
            # Don't falsely mark a real uploaded student cert as DEFICIENCY just because
            # the demo sandbox roster only contains synthetic SYN-201..242 names!
            checks.append(
                RuleCheckResult(
                    code="EXTERNAL_VENDOR_NAME_CHECK",
                    label="Name Match",
                    status="warn",
                    detail=f'"{f.student_name}" read from certificate (roll no not printed; confirm against class roster).',
                    blocking=False,
                )
            )
    else:
        checks.append(
            RuleCheckResult(
                code="ROSTER_NOT_FOUND",
                label="Name Match",
                status="fail",
                detail=f"Roll no {f.roll_no or '(empty)'} not present in department roster.",
                blocking=True,
            )
        )

    # 2. Dates & Duration (supports BOTH date-range internships AND single-issue-date certifications!)
    s_dt = _parse_iso(f.start_date) if f.start_date.strip() else None
    e_dt = _parse_iso(f.end_date) if f.end_date.strip() else None
    ws = _parse_iso(rules.windowStart)
    we = _parse_iso(rules.windowEnd)

    computed_weeks = 0.0
    if s_dt and e_dt:
        computed_weeks = compute_weeks_between(f.start_date, f.end_date)
        if computed_weeks < 0:
            checks.append(
                RuleCheckResult(
                    code="DATE_INVALID",
                    label="Duration",
                    status="fail",
                    detail=f"Reversed date range ({f.start_date} to {f.end_date}).",
                    blocking=True,
                )
            )
        else:
            if ws and we and (s_dt < ws or e_dt > we):
                checks.append(
                    RuleCheckResult(
                        code="OUTSIDE_AY_WINDOW",
                        label="Academic Year",
                        status="fail",
                        detail=f"{f.start_date} – {f.end_date} outside AY {rules.academicYear}.",
                        blocking=True,
                    )
                )
            if f.cert_type == "internship":
                if computed_weeks >= rules.minInternshipWeeks:
                    checks.append(
                        RuleCheckResult(
                            code="DURATION_PASS",
                            label="Duration",
                            status="pass",
                            detail=f"{computed_weeks} weeks computed (policy ≥ {rules.minInternshipWeeks:g}w).",
                            blocking=False,
                        )
                    )
                else:
                    checks.append(
                        RuleCheckResult(
                            code="SHORT_DURATION",
                            label="Duration",
                            status="fail",
                            detail=f"Only {computed_weeks}w computed (policy requires ≥ {rules.minInternshipWeeks:g}w).",
                            blocking=True,
                        )
                    )
            else:
                min_hours = (
                    rules.minMoocHours
                    if f.cert_type == "mooc"
                    else rules.minWorkshopHours
                    if f.cert_type == "workshop"
                    else rules.minHackathonHours
                )
                if f.cert_type == "certification" and f.duration_hours == 0:
                    checks.append(
                        RuleCheckResult(
                            code="ISSUE_DATE_VALID",
                            label="Duration",
                            status="pass",
                            detail=f"Issued {f.end_date} (vendor certification credential).",
                            blocking=False,
                        )
                    )
                elif f.duration_hours >= min_hours:
                    checks.append(
                        RuleCheckResult(
                            code="DURATION_PASS",
                            label="Duration",
                            status="pass",
                            detail=f"{f.duration_hours:g} hours verified (policy ≥ {min_hours:g}h).",
                            blocking=False,
                        )
                    )
                else:
                    checks.append(
                        RuleCheckResult(
                            code="SHORT_DURATION",
                            label="Duration",
                            status="fail",
                            detail=f"Only {f.duration_hours:g}h (policy requires ≥ {min_hours:g}h).",
                            blocking=True,
                        )
                    )
    elif e_dt and not s_dt:
        # Single Issue Date (standard for Oracle, AWS, Google, Microsoft, NPTEL certs!)
        in_window = not (ws and we and (e_dt < ws or e_dt > we))
        if not in_window:
            checks.append(
                RuleCheckResult(
                    code="OUTSIDE_AY_WINDOW",
                    label="Issue Date",
                    status="fail",
                    detail=f"Issued {f.end_date}, outside AY {rules.academicYear} ({rules.windowStart} to {rules.windowEnd}).",
                    blocking=True,
                )
            )
        elif f.cert_type == "certification" or f.duration_hours == 0:
            checks.append(
                RuleCheckResult(
                    code="ISSUE_DATE_VALID",
                    label="Issue Date",
                    status="pass",
                    detail=f"Valid issue date {f.end_date} within AY {rules.academicYear}.",
                    blocking=False,
                )
            )
        else:
            checks.append(
                RuleCheckResult(
                    code="ISSUE_DATE_VALID",
                    label="Duration",
                    status="pass",
                    detail=f"Issued {f.end_date} · {f.duration_hours:g}h recorded.",
                    blocking=False,
                )
            )
    else:
        checks.append(
            RuleCheckResult(
                code="DATE_INVALID",
                label="Date Check",
                status="fail",
                detail="No valid issue date or date range detected.",
                blocking=True,
            )
        )

    # 3. Duplicate check (SHA-256 or Issuer + Credential ID; live vs live, eval vs eval)
    dup_match: CertificateRecord | None = None
    cred_norm = f.credential_id.strip().lower()
    issuer_norm = _norm(f.issuer)
    for other in all_records:
        if other.id == record.id:
            continue
        if other.isEvalCase != record.isEvalCase:
            continue
        # Resubmitting a corrected copy for a rejected cert must NOT self-flag as duplicate
        if record.reuploadOfId and other.id == record.reuploadOfId:
            continue
        same_hash = bool(record.sha256Short) and other.sha256Short == record.sha256Short
        same_cred = (
            len(cred_norm) > 3
            and other.extracted.credential_id.strip().lower() == cred_norm
            and _norm(other.extracted.issuer) == issuer_norm
        )
        if (same_hash or same_cred) and other.uploadedAt <= record.uploadedAt:
            dup_match = other
            break

    if dup_match is not None:
        checks.append(
            RuleCheckResult(
                code="DUPLICATE_CERT",
                label="Duplicate",
                status="fail",
                detail=f"Matches earlier submission {dup_match.id}.",
                blocking=True,
            )
        )
    else:
        checks.append(
            RuleCheckResult(
                code="UNIQUE_RECORD",
                label="Duplicate",
                status="pass",
                detail=f"Unique SHA-256 ({record.sha256Short}) and credential ID.",
                blocking=False,
            )
        )

    # 4. Approved issuer whitelist
    if is_issuer_approved(f.issuer, rules.approvedIssuers):
        checks.append(
            RuleCheckResult(
                code="APPROVED_ISSUER",
                label="Issuer",
                status="pass",
                detail=f'"{f.issuer}" approved (policy v{rules.version}).',
                blocking=False,
            )
        )
    else:
        checks.append(
            RuleCheckResult(
                code="UNAPPROVED_ISSUER",
                label="Issuer",
                status="warn",
                detail=f'"{f.issuer or "(blank)"}" not on pre-approved whitelist.',
                blocking=False,
            )
        )

    # 5. Signature & scan quality
    if rules.requireSignature:
        if f.signature_present:
            checks.append(
                RuleCheckResult(
                    code="SIGNATURE_PRESENT",
                    label="Signature",
                    status="pass",
                    detail=(
                        "Signature & badge/seal detected."
                        if f.seal_present
                        else "Authorized signature detected."
                    ),
                    blocking=False,
                )
            )
        else:
            checks.append(
                RuleCheckResult(
                    code="MISSING_SIGNATURE",
                    label="Signature",
                    status="warn",
                    detail="No signature mark detected — confirm visually.",
                    blocking=False,
                )
            )

    if f.image_quality in ("blurry", "cropped"):
        checks.append(
            RuleCheckResult(
                code="LOW_IMAGE_QUALITY",
                label="Quality",
                status="warn",
                detail=f'Scan quality flagged as "{f.image_quality}".',
                blocking=False,
            )
        )

    if f.confidence < rules.confidenceReviewThreshold:
        checks.append(
            RuleCheckResult(
                code="LOW_CONFIDENCE",
                label="Confidence",
                status="warn",
                detail=f"Extraction confidence {round(f.confidence * 100)}% below {round(rules.confidenceReviewThreshold * 100)}%.",
                blocking=False,
            )
        )

    has_fail = any(c.status == "fail" for c in checks)
    has_warn = any(c.status == "warn" for c in checks)
    verdict: Verdict = (
        "DEFICIENCY_FLAGGED"
        if has_fail
        else "NEEDS_REVIEW"
        if has_warn
        else "PASS_CANDIDATE"
    )

    return EvaluationResult(
        recordId=record.id,
        verdict=verdict,
        checks=checks,
        rosterMatch=roster_match,
        rosterSimilarity=round(sim, 3),
        computedWeeks=max(0.0, computed_weeks),
        duplicateOfId=dup_match.id if dup_match else None,
    )
