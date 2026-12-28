export type CertType = 'internship' | 'mooc' | 'workshop' | 'hackathon' | 'certification';

export type ImageQuality = 'clean' | 'tilted' | 'blurry' | 'compressed' | 'cropped';

export type RuleCode =
  | 'ROSTER_EXACT'
  | 'ROSTER_FUZZY_REVIEW'
  | 'ROSTER_NOT_FOUND'
  | 'EXTERNAL_VENDOR_NAME_CHECK'
  | 'DURATION_PASS'
  | 'SHORT_DURATION'
  | 'ISSUE_DATE_VALID'
  | 'DATE_INVALID'
  | 'OUTSIDE_AY_WINDOW'
  | 'UNIQUE_RECORD'
  | 'DUPLICATE_CERT'
  | 'APPROVED_ISSUER'
  | 'UNAPPROVED_ISSUER'
  | 'SIGNATURE_PRESENT'
  | 'MISSING_SIGNATURE'
  | 'LOW_IMAGE_QUALITY'
  | 'LOW_CONFIDENCE';

export type Verdict = 'PASS_CANDIDATE' | 'NEEDS_REVIEW' | 'DEFICIENCY_FLAGGED';

export type FacultyDecision = 'PENDING' | 'APPROVED' | 'REUPLOAD_REQUESTED' | 'REJECTED';

export type UserRole = 'faculty_coordinator' | 'student';

export interface AiSuggestion {
  severity: 'pass' | 'tip' | 'warning';
  title: string;
  message: string;
  fixStep: string;
  policyRef?: string;
}

export interface StudentNotification {
  id: string;
  certId: string;
  recipientEmail: string;
  actionType: 'APPROVED' | 'REUPLOAD_REQUESTED' | 'REJECTED' | 'INFO';
  subject: string;
  body: string;
  reasonCodes: RuleCode[];
  policyRef?: string;
  createdAt: string;
  read: boolean;
}

export interface RosterStudent {
  rollNo: string;
  fullName: string;
  emailMasked: string;
  section: string;
  semester: number;
}

export interface ExtractedFields {
  student_name: string;
  roll_no: string;
  issuer: string;
  cert_type: CertType;
  title: string;
  start_date: string; // YYYY-MM-DD (optional for single-date certifications)
  end_date: string;   // YYYY-MM-DD (Issue Date for single-date certifications)
  duration_weeks: number;
  duration_hours: number;
  credential_id: string;
  signature_present: boolean;
  seal_present: boolean;
  image_quality: ImageQuality;
  confidence: number; // 0.0 - 1.0
}

export interface CertificateRecord {
  id: string;
  batchId: string;
  fileName: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png';
  sha256Short: string;
  uploadedAt: string;
  source: 'google_form' | 'drive_drop' | 'manual_upload';
  isEvalCase?: boolean;
  hasUploadedFile?: boolean;
  localPreviewUrl?: string;
  visualVariant: {
    rotationDeg: number;
    blurPx: number;
    contrast: number;
    cropHint: boolean;
    accentHex: string;
  };
  rawOcrText: string;
  extracted: ExtractedFields;
  groundTruth?: ExtractedFields & { expectedVerdict: Verdict };
  injectedFaults: string[];
  decision: FacultyDecision;
  decisionNote: string;
  decidedBy?: string;
  decidedAt?: string;
  ownerEmail?: string;
  reuploadOfId?: string | null;
  aiSuggestions?: AiSuggestion[];
}

export interface RuleCheckResult {
  code: RuleCode;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  blocking: boolean;
}

export interface EvaluationResult {
  recordId: string;
  verdict: Verdict;
  checks: RuleCheckResult[];
  rosterMatch?: RosterStudent;
  rosterSimilarity: number;
  computedWeeks: number;
  duplicateOfId?: string;
}

export interface PolicyRules {
  version: string;
  academicYear: string;
  windowStart: string;
  windowEnd: string;
  minInternshipWeeks: number;
  minMoocHours: number;
  minWorkshopHours: number;
  minHackathonHours: number;
  requireSignature: boolean;
  fuzzyNamePassThreshold: number;
  fuzzyNameReviewThreshold: number;
  confidenceReviewThreshold: number;
  approvedIssuers: string[];
}

export interface SheetSyncRow {
  id: string;
  certId: string;
  rollNo: string;
  issuer: string;
  certType: CertType;
  verdict: Verdict;
  facultyDecision: FacultyDecision;
  note: string;
  syncedAt: string;
  status: 'QUEUED' | 'SYNCED';
}

export interface GmailDraftItem {
  id: string;
  certId: string;
  recipientMasked: string;
  subject: string;
  body: string;
  createdAt: string;
  reasonCodes: RuleCode[];
  lockedDraftOnly: boolean;
  deliveryStatus?: 'DRAFT' | 'SENT_SMTP' | 'SENT_GMAIL_API' | 'OPENED_GMAIL_CLIENT';
  externalDraftId?: string | null;
}

export interface LlmCallLog {
  id: string;
  timestamp: string;
  certId: string;
  model: string;
  promptVersion:
    | 'v1_regex'
    | 'v2_vision_json'
    | 'local_win_ocr'
    | 'manual_fallback'
    | 'rag_synthesis'
    | 'student_coach';
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  status: 'OK' | 'RETRY_OK' | 'SCHEMA_ERROR' | 'FALLBACK_LOCAL_OCR' | 'FALLBACK_MANUAL';
  retries: number;
  piiMasked: true;
  note: string;
}

export type RouteKey = 'overview' | 'queue' | 'review' | 'evals' | 'rules' | 'logs';

export interface PolicyDocumentInfo {
  docId: string;
  fileName: string;
  kind: 'builtin' | 'uploaded';
  pages: number;
  chunks: number;
  bytesSize: number;
}

export interface PolicyCitation {
  chunkId: string;
  docId: string;
  fileName: string;
  section: string;
  page: number;
  score: number;
  matchedTerms: string[];
  quote: string;
}

export interface RagQueryResult {
  query: string;
  answer: string;
  mode: 'gemini_rag' | 'extractive_rag';
  citations: PolicyCitation[];
}

export interface StudentStateResponse {
  studentEmail: string;
  studentName: string;
  rollNo?: string | null;
  records: CertificateRecord[];
  evaluations: Record<string, EvaluationResult>;
  notifications: StudentNotification[];
  approvedIssuerCount: number;
  extractorMode: 'gemini_vision' | 'local_ocr' | 'manual_fallback';
}
