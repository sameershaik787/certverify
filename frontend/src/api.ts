import type {
  AiSuggestion,
  CertificateRecord,
  EvaluationResult,
  ExtractedFields,
  FacultyDecision,
  GmailDraftItem,
  LlmCallLog,
  PolicyCitation,
  PolicyDocumentInfo,
  PolicyRules,
  RagQueryResult,
  RosterStudent,
  RuleCode,
  SheetSyncRow,
  StudentNotification,
  StudentStateResponse,
  UserRole,
} from './types';
import type { EvalSummary } from './engine/evalRunner';

export interface BackendState {
  records: CertificateRecord[];
  roster: RosterStudent[];
  rules: PolicyRules;
  sheetRows: SheetSyncRow[];
  drafts: GmailDraftItem[];
  llmLogs: LlmCallLog[];
  evalSummary: EvalSummary;
  extractorMode: 'gemini_vision' | 'local_ocr' | 'manual_fallback';
  mailSendMode: 'smtp' | 'gmail_api' | 'gmail_compose_fallback';
  sheetsMode: 'google_api' | 'local_queue';
  gmailMode: 'google_drafts_api' | 'local_draft_outbox';
}

export interface HealthInfo {
  status: string;
  version: string;
  extractorMode: 'gemini_vision' | 'local_ocr' | 'manual_fallback';
  mailSendMode: 'smtp' | 'gmail_api' | 'gmail_compose_fallback';
  googleClientId?: string | null;
  sheetsMode: 'google_api' | 'local_queue';
  gmailMode: 'google_drafts_api' | 'local_draft_outbox';
}

export interface LoginResult {
  token: string;
  email: string;
  name: string;
  role: UserRole;
  rollNo?: string | null;
  picture?: string | null;
  roleNotice?: string | null;
}

export interface UploadApiResult {
  record: CertificateRecord;
  evaluation: EvaluationResult;
  llmLog: LlmCallLog;
  extractorMode: 'gemini_vision' | 'local_ocr' | 'manual_fallback';
  suggestions: AiSuggestion[];
  message: string;
}

export interface SendMailResult {
  sent: boolean;
  mode: 'smtp' | 'gmail_api' | 'gmail_compose_fallback';
  draft: GmailDraftItem;
  message: string;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function req<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { detail?: string };
      if (data.detail) detail = data.detail;
    } catch {
      // keep status text
    }
    throw new ApiError(detail, res.status);
  }
  return (await res.json()) as T;
}

export const api = {
  health: () => req<HealthInfo>('/api/health'),
  login: (
    email: string,
    password: string,
    role: UserRole = 'faculty_coordinator',
    name?: string,
    rollNo?: string
  ) =>
    req<LoginResult>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, role, name, rollNo }),
    }),
  loginWithGoogle: (credential: string, preferredRole?: UserRole) =>
    req<LoginResult>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential, preferredRole }),
    }),
  getState: (token: string) => req<BackendState>('/api/state', {}, token),
  getStudentState: (token: string) =>
    req<StudentStateResponse>('/api/student/state', {}, token),
  markNotificationRead: (notifId: string, token: string) =>
    req<StudentNotification>(
      `/api/student/notifications/${encodeURIComponent(notifId)}/read`,
      { method: 'POST' },
      token
    ),
  uploadCertificate: (
    file: File,
    source: 'google_form' | 'drive_drop' | 'manual_upload',
    token: string,
    reuploadOfId?: string | null
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    const qs = new URLSearchParams({ source });
    if (reuploadOfId) qs.set('reuploadOfId', reuploadOfId);
    return req<UploadApiResult>(
      `/api/certificates/upload?${qs.toString()}`,
      { method: 'POST', body: fd },
      token
    );
  },
  updateFields: (certId: string, fields: ExtractedFields, token: string) =>
    req<{ record: CertificateRecord; evaluation: EvaluationResult }>(
      `/api/certificates/${encodeURIComponent(certId)}/fields`,
      { method: 'PATCH', body: JSON.stringify(fields) },
      token
    ),
  submitDecision: (
    certId: string,
    decision: FacultyDecision,
    note: string,
    fields: ExtractedFields,
    token: string
  ) =>
    req<{
      record: CertificateRecord;
      evaluation: EvaluationResult;
      sheetRow: SheetSyncRow;
      recipientEmail?: string;
    }>(
      `/api/certificates/${encodeURIComponent(certId)}/decision`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, note, fields }),
      },
      token
    ),
  sendMail: (
    payload: { certId: string; to: string; subject: string; body: string; reasonCodes: RuleCode[] },
    token: string
  ) =>
    req<SendMailResult>(
      '/api/mail/send',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),
  savePolicy: (rules: PolicyRules, token: string) =>
    req<PolicyRules>(
      '/api/policy',
      { method: 'PUT', body: JSON.stringify(rules) },
      token
    ),
  runEvals: (token: string) =>
    req<EvalSummary>('/api/evals/run', { method: 'POST' }, token),
  flushSheets: (token: string) =>
    req<{ syncedCount: number; remoteApiUsed: boolean; message: string }>(
      '/api/sheets/flush',
      { method: 'POST' },
      token
    ),
  resetDemo: (token: string) =>
    req<{ status: string; message: string }>('/api/demo/reset', { method: 'POST' }, token),
  ragListDocuments: (token: string) =>
    req<{ engine: string; totalChunks: number; documents: PolicyDocumentInfo[] }>(
      '/api/rag/documents',
      {},
      token
    ),
  ragUploadPolicy: (file: File, token: string) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<{ document: PolicyDocumentInfo; totalChunks: number; message: string }>(
      '/api/rag/upload',
      { method: 'POST', body: fd },
      token
    );
  },
  ragDeletePolicy: (docId: string, token: string) =>
    req<{ deleted: string; totalChunks: number }>(
      `/api/rag/documents/${encodeURIComponent(docId)}`,
      { method: 'DELETE' },
      token
    ),
  ragQuery: (query: string, token: string, topK = 4) =>
    req<RagQueryResult>(
      '/api/rag/query',
      { method: 'POST', body: JSON.stringify({ query, topK }) },
      token
    ),
  ragCitationsForCert: (certId: string, token: string) =>
    req<{
      certId: string;
      queryUsed: string;
      answer: string;
      mode: 'gemini_rag' | 'extractive_rag';
      citations: PolicyCitation[];
    }>(`/api/rag/citations/${encodeURIComponent(certId)}`, {}, token),
  fileUrl: (certId: string, token: string) =>
    `/api/files/${encodeURIComponent(certId)}?token=${encodeURIComponent(token)}`,
};
