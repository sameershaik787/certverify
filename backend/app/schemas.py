"""Strict Pydantic v2 schemas shared by extractor, rule engine, DB, and API."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

CertType = Literal["internship", "mooc", "workshop", "hackathon", "certification"]
UserRole = Literal["faculty_coordinator", "student"]
ImageQuality = Literal["clean", "tilted", "blurry", "compressed", "cropped"]
Verdict = Literal["PASS_CANDIDATE", "NEEDS_REVIEW", "DEFICIENCY_FLAGGED"]
FacultyDecision = Literal["PENDING", "APPROVED", "REUPLOAD_REQUESTED", "REJECTED"]
RuleCode = Literal[
    "ROSTER_EXACT",
    "ROSTER_FUZZY_REVIEW",
    "ROSTER_NOT_FOUND",
    "EXTERNAL_VENDOR_NAME_CHECK",
    "DURATION_PASS",
    "SHORT_DURATION",
    "ISSUE_DATE_VALID",
    "DATE_INVALID",
    "OUTSIDE_AY_WINDOW",
    "UNIQUE_RECORD",
    "DUPLICATE_CERT",
    "APPROVED_ISSUER",
    "UNAPPROVED_ISSUER",
    "SIGNATURE_PRESENT",
    "MISSING_SIGNATURE",
    "LOW_IMAGE_QUALITY",
    "LOW_CONFIDENCE",
]


class RosterStudent(BaseModel):
    rollNo: str
    fullName: str
    emailMasked: str
    section: str
    semester: int


class ExtractedFields(BaseModel):
    model_config = ConfigDict(extra="ignore")

    student_name: str = ""
    roll_no: str = ""
    issuer: str = ""
    cert_type: CertType = "internship"
    title: str = ""
    start_date: str = ""  # YYYY-MM-DD (optional for single-date certifications!)
    end_date: str = ""    # YYYY-MM-DD (acts as Issue Date for certifications)
    duration_weeks: float = Field(default=0.0, ge=0.0)
    duration_hours: float = Field(default=0.0, ge=0.0)
    credential_id: str = ""
    signature_present: bool = False
    seal_present: bool = False
    image_quality: ImageQuality = "clean"
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)


class GroundTruthFields(ExtractedFields):
    expectedVerdict: Verdict


class VisualVariant(BaseModel):
    rotationDeg: float = 0.0
    blurPx: float = 0.0
    contrast: float = 1.0
    cropHint: bool = False
    accentHex: str = "#2563eb"


class AiSuggestion(BaseModel):
    severity: Literal["pass", "tip", "warning"] = "tip"
    title: str
    message: str
    fixStep: str
    policyRef: str = ""


class StudentNotification(BaseModel):
    id: str
    certId: str
    recipientEmail: str
    actionType: Literal["APPROVED", "REUPLOAD_REQUESTED", "REJECTED", "INFO"]
    subject: str
    body: str
    reasonCodes: list[RuleCode] = Field(default_factory=list)
    policyRef: str = ""
    createdAt: str
    read: bool = False


class CertificateRecord(BaseModel):
    id: str
    batchId: str
    fileName: str
    mimeType: Literal["application/pdf", "image/jpeg", "image/png"]
    sha256Short: str
    uploadedAt: str
    source: Literal["google_form", "drive_drop", "manual_upload"]
    isEvalCase: bool = True
    hasUploadedFile: bool = False
    visualVariant: VisualVariant = Field(default_factory=VisualVariant)
    rawOcrText: str = ""
    extracted: ExtractedFields
    groundTruth: GroundTruthFields | None = None
    injectedFaults: list[str] = Field(default_factory=list)
    decision: FacultyDecision = "PENDING"
    decisionNote: str = ""
    decidedBy: str | None = None
    decidedAt: str | None = None
    # Student portal linkage (never printed in masked logs!)
    ownerEmail: str = ""
    reuploadOfId: str | None = None
    aiSuggestions: list[AiSuggestion] = Field(default_factory=list)


class RuleCheckResult(BaseModel):
    code: RuleCode
    label: str
    status: Literal["pass", "warn", "fail"]
    detail: str
    blocking: bool


class EvaluationResult(BaseModel):
    recordId: str
    verdict: Verdict
    checks: list[RuleCheckResult]
    rosterMatch: RosterStudent | None = None
    rosterSimilarity: float
    computedWeeks: float
    duplicateOfId: str | None = None


class PolicyRules(BaseModel):
    version: str = "2.2"
    academicYear: str = "2026-27"
    windowStart: str = "2026-01-01"
    windowEnd: str = "2026-12-31"
    minInternshipWeeks: float = Field(default=4, ge=0.5, le=52)
    minMoocHours: float = Field(default=30, ge=1, le=200)
    minWorkshopHours: float = Field(default=8, ge=1, le=100)
    minHackathonHours: float = Field(default=16, ge=1, le=120)
    requireSignature: bool = True
    fuzzyNamePassThreshold: float = Field(default=0.92, ge=0.5, le=1.0)
    fuzzyNameReviewThreshold: float = Field(default=0.72, ge=0.4, le=1.0)
    confidenceReviewThreshold: float = Field(default=0.75, ge=0.1, le=1.0)
    approvedIssuers: list[str] = Field(default_factory=list)


class SheetSyncRow(BaseModel):
    id: str
    certId: str
    rollNo: str
    issuer: str
    certType: CertType
    verdict: Verdict
    facultyDecision: FacultyDecision
    note: str
    syncedAt: str
    status: Literal["QUEUED", "SYNCED"]


class GmailDraftItem(BaseModel):
    id: str
    certId: str
    recipientMasked: str
    subject: str
    body: str
    createdAt: str
    reasonCodes: list[RuleCode]
    lockedDraftOnly: bool = True
    deliveryStatus: Literal["DRAFT", "SENT_SMTP", "SENT_GMAIL_API", "OPENED_GMAIL_CLIENT"] = "DRAFT"
    externalDraftId: str | None = None


class LlmCallLog(BaseModel):
    id: str
    timestamp: str
    certId: str
    model: str
    promptVersion: Literal[
        "v1_regex",
        "v2_vision_json",
        "local_win_ocr",
        "manual_fallback",
        "rag_synthesis",
        "student_coach",
    ]
    latencyMs: int
    inputTokens: int
    outputTokens: int
    costUsd: float
    status: Literal["OK", "RETRY_OK", "SCHEMA_ERROR", "FALLBACK_LOCAL_OCR", "FALLBACK_MANUAL"]
    retries: int
    piiMasked: Literal[True] = True
    note: str


class EvalCaseOutcome(BaseModel):
    certId: str
    fileName: str
    certType: str
    faults: list[str]
    expectedVerdict: Verdict
    v1Verdict: Verdict
    v2Verdict: Verdict
    v1FieldHits: int
    v2FieldHits: int
    totalFields: int
    v1Exact: bool
    v2Exact: bool
    v2MismatchReason: str | None = None


class EvalSummary(BaseModel):
    ranAt: str
    datasetSize: int
    policyVersion: str
    v1FieldAccuracy: float
    v2FieldAccuracy: float
    v1VerdictAccuracy: float
    v2VerdictAccuracy: float
    v1FalsePassCount: int
    v2FalsePassCount: int
    v1DeficiencyRecall: float
    v2DeficiencyRecall: float
    outcomes: list[EvalCaseOutcome]


class LoginRequest(BaseModel):
    email: str
    password: str
    role: UserRole = "faculty_coordinator"
    name: str | None = None
    rollNo: str | None = None


class GoogleLoginRequest(BaseModel):
    credential: str  # Google ID token JWT from Google Identity Services
    preferredRole: UserRole | None = None


class LoginResponse(BaseModel):
    token: str
    email: str
    name: str
    role: UserRole
    rollNo: str | None = None
    picture: str | None = None
    roleNotice: str | None = None


class RagQueryRequest(BaseModel):
    query: str = Field(min_length=1, max_length=600)
    topK: int = Field(default=4, ge=1, le=8)


class DecisionRequest(BaseModel):
    decision: FacultyDecision
    note: str = ""
    fields: ExtractedFields | None = None


class SendMailRequest(BaseModel):
    certId: str
    to: str
    subject: str
    body: str
    reasonCodes: list[RuleCode] = Field(default_factory=list)


class SendMailResponse(BaseModel):
    sent: bool
    mode: Literal["smtp", "gmail_api", "gmail_compose_fallback"]
    draft: GmailDraftItem
    message: str


class UploadResponse(BaseModel):
    record: CertificateRecord
    evaluation: EvaluationResult
    llmLog: LlmCallLog
    extractorMode: Literal["gemini_vision", "local_ocr", "manual_fallback"]
    suggestions: list[AiSuggestion] = Field(default_factory=list)
    message: str


class StudentStateResponse(BaseModel):
    studentEmail: str
    studentName: str
    rollNo: str | None = None
    records: list[CertificateRecord]
    evaluations: dict[str, EvaluationResult]
    notifications: list[StudentNotification]
    approvedIssuerCount: int
    extractorMode: Literal["gemini_vision", "local_ocr", "manual_fallback"]


class AppStateResponse(BaseModel):
    records: list[CertificateRecord]
    roster: list[RosterStudent]
    rules: PolicyRules
    sheetRows: list[SheetSyncRow]
    drafts: list[GmailDraftItem]
    llmLogs: list[LlmCallLog]
    evalSummary: EvalSummary
    extractorMode: Literal["gemini_vision", "local_ocr", "manual_fallback"]
    mailSendMode: Literal["smtp", "gmail_api", "gmail_compose_fallback"]
    sheetsMode: Literal["google_api", "local_queue"]
    gmailMode: Literal["google_drafts_api", "local_draft_outbox"]
