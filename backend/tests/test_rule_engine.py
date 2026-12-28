"""Unit tests for the production-calibrated deterministic rule engine."""

from app.pii import mask_email, mask_roll_no, redact_text
from app.rule_engine import compute_weeks_between, evaluate_record, name_similarity
from app.schemas import CertificateRecord, ExtractedFields
from app.seed_data import INITIAL_POLICY_RULES, build_eval_certificates, build_roster


def test_name_similarity_handles_initials_and_mismatch():
    assert name_similarity("Rahul Kumar", "Rahul Kumar") == 1.0
    assert name_similarity("R. Kumar", "Rahul Kumar") >= 0.80
    assert name_similarity("Prashanth Rao", "Divya Gupta") < 0.40


def test_compute_weeks_between():
    assert compute_weeks_between("2026-05-01", "2026-05-28") == 4.0
    assert compute_weeks_between("2026-06-10", "2026-06-01") == -1.0
    assert compute_weeks_between("not-a-date", "2026-06-01") == -1.0


def test_oracle_style_single_date_certification_has_no_false_errors():
    """Real vendor certs (Oracle/AWS/Google) omit roll no, start date, and hours."""
    roster = build_roster()
    rec = CertificateRecord(
        id="LIVE-ORACLE-1",
        batchId="BATCH-LIVE",
        fileName="oracle_cert.png",
        mimeType="image/png",
        sha256Short="abc1234567",
        uploadedAt="2026-12-24T01:00:00Z",
        source="manual_upload",
        isEvalCase=False,
        hasUploadedFile=True,
        extracted=ExtractedFields(
            student_name="Aarav Nair",
            roll_no="",
            issuer="Oracle University",
            cert_type="certification",
            title="Oracle Certified Foundations Associate",
            start_date="",
            end_date="2026-08-30",
            duration_weeks=0,
            duration_hours=0,
            credential_id="103526160OFAASOFA",
            signature_present=True,
            seal_present=True,
            image_quality="clean",
            confidence=0.91,
        ),
    )
    ev = evaluate_record(rec, [rec], roster, INITIAL_POLICY_RULES)
    assert ev.verdict == "PASS_CANDIDATE"
    assert not any(c.status == "fail" for c in ev.checks)
    assert any(c.code == "ISSUE_DATE_VALID" for c in ev.checks)
    assert any(c.code == "APPROVED_ISSUER" for c in ev.checks)


def test_missing_signature_routes_to_needs_review():
    roster = build_roster()
    certs = build_eval_certificates(roster)
    ev = evaluate_record(certs[0], certs, roster, INITIAL_POLICY_RULES)
    assert ev.verdict == "NEEDS_REVIEW"
    assert any(c.code == "MISSING_SIGNATURE" for c in ev.checks)


def test_short_duration_and_duplicate_are_blocking():
    roster = build_roster()
    certs = build_eval_certificates(roster)
    short_ev = evaluate_record(certs[3], certs, roster, INITIAL_POLICY_RULES)
    dup_ev = evaluate_record(certs[4], certs, roster, INITIAL_POLICY_RULES)
    assert short_ev.verdict == "DEFICIENCY_FLAGGED"
    assert any(c.code == "SHORT_DURATION" and c.blocking for c in short_ev.checks)
    assert dup_ev.verdict == "DEFICIENCY_FLAGGED"
    assert any(c.code == "DUPLICATE_CERT" and c.blocking for c in dup_ev.checks)


def test_pii_redaction():
    assert mask_email("aarav.nair@college.edu") == "aa***@college.edu"
    assert mask_roll_no("SYN-204") == "SYN-***"
    scrubbed = redact_text("Contact ramesh@uni.edu or 9876543210 for SYN-204")
    assert "ramesh@uni.edu" not in scrubbed
    assert "9876543210" not in scrubbed
    assert "SYN-204" not in scrubbed
