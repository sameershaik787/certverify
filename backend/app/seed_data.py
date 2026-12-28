"""Deterministic synthetic seed generator (zero real student PII)."""

from __future__ import annotations

from .approved_issuers import VERIFIED_ISSUERS_130
from .schemas import (
    CertificateRecord,
    ExtractedFields,
    GroundTruthFields,
    LlmCallLog,
    PolicyRules,
    RosterStudent,
    SheetSyncRow,
    VisualVariant,
)

INITIAL_POLICY_RULES = PolicyRules(
    version="2.3",
    academicYear="2026-27",
    windowStart="2026-01-01",
    windowEnd="2026-12-31",
    minInternshipWeeks=4,
    minMoocHours=30,
    minWorkshopHours=8,
    minHackathonHours=16,
    requireSignature=True,
    fuzzyNamePassThreshold=0.92,
    fuzzyNameReviewThreshold=0.72,
    confidenceReviewThreshold=0.75,
    approvedIssuers=list(VERIFIED_ISSUERS_130),
)

_FIRST = [
    "Aarav", "Ananya", "Karthik", "Divya", "Rahul", "Sneha", "Vikram", "Meghana",
    "Siddharth", "Pooja", "Nikhil", "Harini", "Rohan", "Keerthi", "Pranav", "Swathi",
    "Arjun", "Lakshmi", "Tarun", "Bhavana", "Manoj", "Riya", "Aditya", "Nandini",
    "Surya", "Ishita", "Varun", "Aishwarya",
]
_LAST = [
    "Reddy", "Nair", "Sharma", "Kumar", "Iyer", "Rao", "Verma", "Patel",
    "Desai", "Menon", "Gupta", "Kulkarni", "Choudhary", "Joshi", "Bose", "Pillai",
]
_TITLES = {
    "internship": [
        "Summer Software Engineering Internship",
        "Backend & API Development Internship",
        "Embedded Systems Field Internship",
        "Data Engineering Trainee Program",
    ],
    "mooc": [
        "Database Management Systems (12-Week)",
        "Deep Learning Fundamentals & Practice",
        "Cloud Architecture & Distributed Systems",
        "Introduction to Machine Learning",
    ],
    "workshop": [
        "Hands-on Docker & CI/CD Workshop",
        "Applied Natural Language Processing Lab",
        "PCB Design & Rapid Prototyping Bootcamp",
        "Secure Web Application Testing Clinic",
    ],
    "hackathon": [
        "National Civic-Tech Hackathon 2026",
        "University AI Systems Buildathon",
        "Smart Campus Sustainability Sprint",
        "Open Source Contribution Challenge",
    ],
}
_APPROVED = {
    "internship": ["TechLabs India Pvt. Ltd.", "AICTE Internship Portal", "Kaveri Embedded Systems", "Deccan Data Labs"],
    "mooc": ["NPTEL", "Coursera", "Infosys Springboard", "AWS Academy"],
    "workshop": ["Dept. of CSE IEEE Chapter", "IIT Madras Outreach", "Google Cloud Skills", "Microsoft Learn"],
    "hackathon": ["Smart India Hackathon", "Dept. of CSE IEEE Chapter", "Google Cloud Skills"],
}
_UNAPPROVED = [
    "QuickCert Online Academy",
    "Global Skills Free Institute",
    "InstantEdu Bootcamps",
    "SkillBoost Express",
]
_ACCENTS = ["#1b365d", "#24476e", "#2c4a3e", "#4c3556", "#3d3f47"]

_SCENARIOS = [
    "missing_sig", "clean", "initial_name", "short_duration", "duplicate", "blurry",
    "unapproved", "clean", "expired", "clean", "cropped", "clean",
    "clean", "clean", "clean", "clean", "clean", "clean", "clean", "clean",
    "clean", "clean", "clean", "clean", "clean", "clean", "clean", "clean",
    "missing_sig", "missing_sig", "missing_sig", "missing_sig",
    "initial_name", "initial_name", "typo_name", "typo_name",
    "short_duration", "short_duration", "short_duration",
    "blurry", "blurry", "cropped",
    "duplicate", "duplicate",
    "unapproved", "unapproved", "unapproved",
    "expired", "expired",
    "mismatch_roll",
    "v2_ocr_miss", "v2_ocr_miss", "v2_sig_fp", "v2_sig_fp",
    "clean", "clean",
]


def _fake_hash(seed: int) -> str:
    chars = "0123456789abcdef"
    x = (seed * 2654435761) & 0xFFFFFFFF
    out = []
    for _ in range(10):
        x = (x * 1664525 + 1013904223) & 0xFFFFFFFF
        out.append(chars[(x >> 24) & 0xF])
    return "".join(out)


def build_roster() -> list[RosterStudent]:
    roster: list[RosterStudent] = []
    for idx in range(42):
        fn = _FIRST[idx % len(_FIRST)]
        ln = _LAST[(idx * 3 + 1) % len(_LAST)]
        roster.append(
            RosterStudent(
                rollNo=f"SYN-{201 + idx:03d}",
                fullName=f"{fn} {ln}",
                emailMasked=f"{fn[:2].lower()}***@demo-college.edu",
                section=("A", "B", "C")[idx % 3],
                semester=5 if idx % 2 == 0 else 7,
            )
        )
    return roster


def build_eval_certificates(roster: list[RosterStudent]) -> list[CertificateRecord]:
    types = ["internship", "mooc", "workshop", "hackathon"]
    records: list[CertificateRecord] = []
    dup_targets: list[tuple[str, str, str]] = []

    for i, kind in enumerate(_SCENARIOS):
        student = roster[i % len(roster)]
        cert_type = "internship" if i == 0 else types[i % len(types)]
        cert_id = f"CERT-2026-{i + 1:03d}"
        title = _TITLES[cert_type][i % len(_TITLES[cert_type])]
        issuer = (
            _UNAPPROVED[i % len(_UNAPPROVED)]
            if kind == "unapproved"
            else _APPROVED[cert_type][i % len(_APPROVED[cert_type])]
        )

        if kind == "expired":
            sd, ed, wks, hrs = "2025-05-12", "2025-07-04", 7.7, 160
        elif kind == "short_duration":
            if cert_type == "internship":
                sd, ed, wks, hrs = "2026-06-08", "2026-06-19", 1.7, 60
            elif cert_type == "mooc":
                sd, ed, wks, hrs = "2026-02-01", "2026-02-20", 2.8, 14
            else:
                sd, ed, wks, hrs = "2026-03-10", "2026-03-10", 0.1, 4
        else:
            m = (i % 7) + 2
            if cert_type == "internship":
                sd, ed, wks, hrs = f"2026-{m:02d}-04", f"2026-{m + 2:02d}-01", 8.4, 240
            elif cert_type == "mooc":
                sd, ed, wks, hrs = f"2026-{m:02d}-02", f"2026-{m + 2:02d}-15", 10.6, 42
            elif cert_type == "hackathon":
                sd, ed, wks, hrs = f"2026-{m:02d}-14", f"2026-{m:02d}-16", 0.4, 36
            else:
                sd, ed, wks, hrs = f"2026-{m:02d}-18", f"2026-{m:02d}-19", 0.3, 12

        prefix = {"internship": "INT", "mooc": "NP", "hackathon": "HK", "workshop": "WS"}[cert_type]
        cred_id = f"{prefix}-26-{4100 + i * 7}"
        sha = _fake_hash(1000 + i * 31)

        s_name = student.fullName
        if kind == "initial_name":
            parts = student.fullName.split(" ")
            s_name = f"{parts[0][0]}. {' '.join(parts[1:])}"
        elif kind == "typo_name":
            s_name = student.fullName.replace("a", "e").replace("i", "y")
        elif kind == "mismatch_roll":
            s_name = "Prashanth Rao"

        sig_present = True
        seal_present = i % 3 != 1
        img_q = "tilted" if i % 5 == 2 else "compressed" if i % 7 == 4 else "clean"
        conf = round(min(0.99, 0.91 + (i % 8) * 0.01), 2)
        faults: list[str] = []
        exp_verdict = "PASS_CANDIDATE"

        if kind == "missing_sig":
            sig_present, seal_present, conf = False, False, 0.78
            faults, exp_verdict = ["missing_signature"], "NEEDS_REVIEW"
        elif kind == "initial_name":
            conf, faults, exp_verdict = 0.86, ["name_initial"], "NEEDS_REVIEW"
        elif kind == "typo_name":
            conf, faults, exp_verdict = 0.82, ["name_typo"], "NEEDS_REVIEW"
        elif kind == "short_duration":
            faults, exp_verdict = ["short_duration"], "DEFICIENCY_FLAGGED"
        elif kind == "blurry":
            img_q, conf = "blurry", 0.64
            faults, exp_verdict = ["blurry_scan"], "NEEDS_REVIEW"
        elif kind == "cropped":
            img_q, conf = "cropped", 0.71
            faults, exp_verdict = ["cropped_edge"], "NEEDS_REVIEW"
        elif kind == "unapproved":
            faults, exp_verdict = ["unapproved_issuer"], "NEEDS_REVIEW"
        elif kind == "expired":
            faults, exp_verdict = ["outside_ay_window"], "DEFICIENCY_FLAGGED"
        elif kind == "mismatch_roll":
            faults, exp_verdict = ["name_mismatch"], "DEFICIENCY_FLAGGED"
        elif kind == "duplicate":
            t_sha, t_cred, t_iss = dup_targets[0]
            sha, cred_id, issuer = t_sha, t_cred, t_iss
            faults, exp_verdict = ["duplicate_submission"], "DEFICIENCY_FLAGGED"
        elif kind == "v2_ocr_miss":
            faults, exp_verdict = ["heavy_watermark", "handwritten_name"], "PASS_CANDIDATE"
        elif kind == "v2_sig_fp":
            faults, exp_verdict = ["stamp_near_sig_box"], "NEEDS_REVIEW"

        if kind == "clean" and len(dup_targets) < 3:
            dup_targets.append((sha, cred_id, issuer))

        gt = GroundTruthFields(
            student_name=student.fullName if kind == "v2_ocr_miss" else s_name,
            roll_no=student.rollNo,
            issuer=issuer,
            cert_type=cert_type,  # type: ignore[arg-type]
            title=title,
            start_date=sd,
            end_date=ed,
            duration_weeks=wks,
            duration_hours=hrs,
            credential_id=cred_id,
            signature_present=False if kind == "v2_sig_fp" else sig_present,
            seal_present=seal_present,
            image_quality=img_q,  # type: ignore[arg-type]
            confidence=conf,
            expectedVerdict=exp_verdict,  # type: ignore[arg-type]
        )
        ext = ExtractedFields(**gt.model_dump(exclude={"expectedVerdict"}))
        if kind == "v2_ocr_miss":
            ext.student_name = f"{student.fullName.split(' ')[0]} X."
            ext.confidence = 0.69
        elif kind == "v2_sig_fp":
            ext.signature_present = True
            ext.confidence = 0.85

        if kind in ("blurry", "cropped"):
            raw = f"{issuer[:6]}.. c3rtif!cate {cert_type} awardd to {gt.student_name[:7]} dur {wks}w {sd[:4]} (faded scan)"
        elif kind == "missing_sig":
            raw = (
                f"Certificate of {cert_type}\nAwarded to: {gt.student_name}\nRoll: {gt.roll_no}\n"
                f"From: {issuer}\nPeriod: {sd} to {ed}\nCredential ID: {cred_id}\nAuthorized Signature: ____________"
            )
        elif kind in ("initial_name", "typo_name"):
            raw = f"This certifies that {gt.student_name} completed {title} at {issuer} ({gt.roll_no}) from May to July 2026. Ref #{cred_id}."
        else:
            raw = (
                f"Certificate of {cert_type}\nName: {gt.student_name}\nRoll: {gt.roll_no}\nOrg: {issuer}\n"
                f"Dates: {sd} to {ed}\nDuration: {wks} weeks / {hrs} hours\nID: {cred_id}\nSigned by Director"
            )

        ext_name = ("pdf", "jpg", "png")[i % 3]
        mime = {"pdf": "application/pdf", "jpg": "image/jpeg", "png": "image/png"}[ext_name]
        day = 1 + (i % 19)
        hr = 9 + (i % 9)
        mn = (i * 11) % 60

        records.append(
            CertificateRecord(
                id=cert_id,
                batchId="BATCH-INT-01" if cert_type == "internship" else "BATCH-MOOC-02" if cert_type == "mooc" else "BATCH-ACT-03",
                fileName=f"{student.rollNo}_{cert_type}_{i + 1:03d}.{ext_name}",
                mimeType=mime,  # type: ignore[arg-type]
                sha256Short=sha,
                uploadedAt=f"2026-12-{day:02d}T{hr:02d}:{mn:02d}:00Z",
                source="drive_drop" if i % 4 == 0 else "manual_upload" if i % 7 == 0 else "google_form",
                isEvalCase=True,
                hasUploadedFile=False,
                visualVariant=VisualVariant(
                    rotationDeg=(-3.2 if i % 2 == 0 else 2.6) if img_q == "tilted" else -1.4 if kind == "blurry" else 0.0,
                    blurPx=1.8 if kind == "blurry" else 0.0,
                    contrast=0.92 if img_q == "compressed" else 1.0,
                    cropHint=kind == "cropped",
                    accentHex=_ACCENTS[i % len(_ACCENTS)],
                ),
                rawOcrText=raw,
                extracted=ext,
                groundTruth=gt,
                injectedFaults=faults,
                decision="APPROVED" if i == 1 else "PENDING",
                decisionNote="Verified directly against NPTEL portal ID." if i == 1 else "",
                decidedBy="Dr. S. Padmaja (Faculty Coordinator)" if i == 1 else None,
                decidedAt="2026-12-22T14:18:00Z" if i == 1 else None,
            )
        )
    return records


def build_initial_sheet_rows() -> list[SheetSyncRow]:
    return [
        SheetSyncRow(
            id="ROW-901",
            certId="CERT-2026-002",
            rollNo="SYN-202",
            issuer="Coursera",
            certType="mooc",
            verdict="PASS_CANDIDATE",
            facultyDecision="APPROVED",
            note="Verified directly against portal ID.",
            syncedAt="2026-12-22T14:18:12Z",
            status="SYNCED",
        )
    ]


def build_initial_llm_logs() -> list[LlmCallLog]:
    return [
        LlmCallLog(
            id="CALL-8821", timestamp="2026-12-23T11:42:08Z", certId="CERT-2026-001",
            model="gemini-2.5-flash", promptVersion="v2_vision_json", latencyMs=1480,
            inputTokens=1320, outputTokens=214, costUsd=0.00058, status="OK", retries=0,
            note="Structured JSON valid; signature_present=false flagged",
        ),
        LlmCallLog(
            id="CALL-8822", timestamp="2026-12-23T11:42:14Z", certId="CERT-2026-006",
            model="gemini-2.5-flash", promptVersion="v2_vision_json", latencyMs=2840,
            inputTokens=1590, outputTokens=228, costUsd=0.00068, status="RETRY_OK", retries=1,
            note="Retry #1 after transient 429; low-res JPEG marked blurry",
        ),
        LlmCallLog(
            id="CALL-8826", timestamp="2026-12-23T11:42:38Z", certId="CERT-2026-051",
            model="gemini-2.5-flash", promptVersion="v2_vision_json", latencyMs=2190,
            inputTokens=1480, outputTokens=189, costUsd=0.00061, status="SCHEMA_ERROR", retries=2,
            note="Malformed date string fallback triggered; routed to manual review",
        ),
    ]
