"""Phase 1 Eval Suite runner — strictly evaluates FROZEN synthetic eval cases.

Live uploaded certificates (`isEvalCase=False`) are intentionally excluded so
ad-hoc testing never contaminates benchmark accuracy numbers.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone

from .rule_engine import evaluate_record
from .schemas import (
    CertificateRecord,
    EvalCaseOutcome,
    EvalSummary,
    ExtractedFields,
    PolicyRules,
    RosterStudent,
)

SCORED_FIELDS = (
    "student_name",
    "roll_no",
    "issuer",
    "start_date",
    "end_date",
    "credential_id",
    "signature_present",
)


def _run_v1_regex_baseline(rec: CertificateRecord) -> ExtractedFields:
    txt = rec.rawOcrText
    roll_m = re.search(r"\b(SYN-\d{3})\b", txt, re.I)
    id_m = re.search(r"(?:ID|Ref|No)[:\s#]+([A-Z0-9-]{6,})", txt, re.I)
    dates = re.findall(r"\b\d{4}-\d{2}-\d{2}\b", txt)
    wk_m = re.search(r"(\d+)\s*(?:weeks?|wks?|w)\b", txt, re.I)
    hr_m = re.search(r"(\d+)\s*(?:hours?|hrs?|h)\b", txt, re.I)
    name_m = re.search(r"(?:Name|Awarded to|Certifies)[:\s]+([A-Za-z.\s]{4,28})", txt, re.I)
    issuer_m = re.search(r"(?:Issuer|From|Org|By)[:\s]+([A-Za-z0-9.\s&-]{3,28})", txt, re.I)
    has_sig_kw = bool(re.search(r"signed|signature|authorized|director", txt, re.I))

    cert_type = (
        "internship"
        if re.search(r"intern", txt, re.I)
        else "mooc"
        if re.search(r"nptel|coursera|mooc|udemy", txt, re.I)
        else "hackathon"
        if re.search(r"hack", txt, re.I)
        else "workshop"
    )
    return ExtractedFields(
        student_name=name_m.group(1).strip() if name_m else "",
        roll_no=roll_m.group(1).upper() if roll_m else "",
        issuer=issuer_m.group(1).strip() if issuer_m else "",
        cert_type=cert_type,  # type: ignore[arg-type]
        title=rec.extracted.title,
        start_date=dates[0] if len(dates) >= 1 else "",
        end_date=dates[1] if len(dates) >= 2 else "",
        duration_weeks=float(wk_m.group(1)) if wk_m else 0.0,
        duration_hours=float(hr_m.group(1)) if hr_m else 0.0,
        credential_id=id_m.group(1) if id_m else "",
        signature_present=has_sig_kw,
        seal_present=False,
        image_quality="clean",
        confidence=0.72 if (len(dates) == 2 and roll_m) else 0.45,
    )


def _count_hits(pred: ExtractedFields, gt: ExtractedFields) -> int:
    hits = 0
    for key in SCORED_FIELDS:
        if str(getattr(pred, key)).strip().lower() == str(getattr(gt, key)).strip().lower():
            hits += 1
    return hits


def run_eval_suite(
    records: list[CertificateRecord],
    roster: list[RosterStudent],
    rules: PolicyRules,
) -> EvalSummary:
    eval_cases = [r for r in records if r.isEvalCase and r.groundTruth is not None]
    outcomes: list[EvalCaseOutcome] = []

    v1_field_sum = 0
    v2_field_sum = 0
    total_slots = 0
    v1_exact_cnt = 0
    v2_exact_cnt = 0
    v1_fp = 0
    v2_fp = 0
    gt_def = 0
    v1_def_caught = 0
    v2_def_caught = 0

    for rec in eval_cases:
        gt = rec.groundTruth
        assert gt is not None
        v1_pred = _run_v1_regex_baseline(rec)
        v1_ev = evaluate_record(rec, eval_cases, roster, rules, v1_pred)
        v2_ev = evaluate_record(rec, eval_cases, roster, rules, rec.extracted)

        v1_hits = _count_hits(v1_pred, gt)
        v2_hits = _count_hits(rec.extracted, gt)
        v1_field_sum += v1_hits
        v2_field_sum += v2_hits
        total_slots += len(SCORED_FIELDS)

        v1_exact = v1_ev.verdict == gt.expectedVerdict
        v2_exact = v2_ev.verdict == gt.expectedVerdict
        if v1_exact:
            v1_exact_cnt += 1
        if v2_exact:
            v2_exact_cnt += 1

        if gt.expectedVerdict != "PASS_CANDIDATE":
            if v1_ev.verdict == "PASS_CANDIDATE":
                v1_fp += 1
            if v2_ev.verdict == "PASS_CANDIDATE":
                v2_fp += 1

        if gt.expectedVerdict == "DEFICIENCY_FLAGGED":
            gt_def += 1
            if v1_ev.verdict == "DEFICIENCY_FLAGGED":
                v1_def_caught += 1
            if v2_ev.verdict == "DEFICIENCY_FLAGGED":
                v2_def_caught += 1

        reason: str | None = None
        if not v2_exact:
            if rec.extracted.student_name != gt.student_name:
                reason = f'OCR misread name ("{rec.extracted.student_name}" vs "{gt.student_name}")'
            elif rec.extracted.signature_present != gt.signature_present:
                reason = f"Signature classifier {'false positive' if rec.extracted.signature_present else 'false negative'}"
            elif rec.extracted.start_date != gt.start_date or rec.extracted.end_date != gt.end_date:
                reason = f"Date parse drift ({rec.extracted.start_date}..{rec.extracted.end_date})"
            else:
                reason = f"Policy threshold shift ({v2_ev.verdict} vs expected {gt.expectedVerdict})"

        outcomes.append(
            EvalCaseOutcome(
                certId=rec.id,
                fileName=rec.fileName,
                certType=rec.extracted.cert_type,
                faults=rec.injectedFaults,
                expectedVerdict=gt.expectedVerdict,
                v1Verdict=v1_ev.verdict,
                v2Verdict=v2_ev.verdict,
                v1FieldHits=v1_hits,
                v2FieldHits=v2_hits,
                totalFields=len(SCORED_FIELDS),
                v1Exact=v1_exact,
                v2Exact=v2_exact,
                v2MismatchReason=reason,
            )
        )

    def pct(num: int, den: int) -> float:
        return round((num / max(1, den)) * 100.0, 1)

    n = max(1, len(eval_cases))
    return EvalSummary(
        ranAt=datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        datasetSize=len(eval_cases),
        policyVersion=rules.version,
        v1FieldAccuracy=pct(v1_field_sum, total_slots),
        v2FieldAccuracy=pct(v2_field_sum, total_slots),
        v1VerdictAccuracy=pct(v1_exact_cnt, n),
        v2VerdictAccuracy=pct(v2_exact_cnt, n),
        v1FalsePassCount=v1_fp,
        v2FalsePassCount=v2_fp,
        v1DeficiencyRecall=pct(v1_def_caught, gt_def),
        v2DeficiencyRecall=pct(v2_def_caught, gt_def),
        outcomes=outcomes,
    )
