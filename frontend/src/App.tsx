import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  INITIAL_CERTIFICATES,
  INITIAL_GMAIL_DRAFTS,
  INITIAL_LLM_LOGS,
  INITIAL_POLICY_RULES,
  INITIAL_SHEET_ROWS,
  SYNTHETIC_ROSTER,
} from './data/syntheticDataset';
import { evaluateRecord, maskEmail } from './engine/ruleEngine';
import { runEvalSuite } from './engine/evalRunner';
import { ApiError, api } from './api';
import type {
  CertificateRecord,
  EvaluationResult,
  ExtractedFields,
  FacultyDecision,
  GmailDraftItem,
  LlmCallLog,
  PolicyRules,
  RosterStudent,
  RouteKey,
  RuleCode,
  SheetSyncRow,
  UserRole,
} from './types';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { CommandPalette } from './components/CommandPalette';
import { UploadModal } from './components/UploadModal';
import { EmailComposerModal, type EmailComposerSeed } from './components/EmailComposerModal';
import { LoginView } from './pages/LoginView';
import { OverviewPage } from './pages/OverviewPage';
import { QueuePage } from './pages/QueuePage';
import { ReviewPage } from './pages/ReviewPage';
import { BatchesEvalPage } from './pages/BatchesEvalPage';
import { RulesPage } from './pages/RulesPage';
import { LogsIntegrationsPage } from './pages/LogsIntegrationsPage';
import { StudentPortalPage } from './pages/StudentPortalPage';

const STORAGE_KEY = 'certiverify_state_v3';
const TOKEN_KEY = 'certiverify_token_v1';
const USER_META_KEY = 'certiverify_user_meta_v1';

interface StoredUserMeta {
  email: string;
  name: string;
  role: UserRole;
  rollNo?: string | null;
}

function loadUserMeta(): StoredUserMeta | null {
  try {
    const raw = localStorage.getItem(USER_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredUserMeta>;
    if (parsed.email && (parsed.role === 'student' || parsed.role === 'faculty_coordinator')) {
      return {
        email: parsed.email,
        name: parsed.name || parsed.email.split('@')[0],
        role: parsed.role,
        rollNo: parsed.rollNo ?? null,
      };
    }
  } catch {
    // ignore corrupt metadata
  }
  return null;
}

interface PersistedState {
  records: CertificateRecord[];
  rules: PolicyRules;
  sheetRows: SheetSyncRow[];
  drafts: GmailDraftItem[];
  llmLogs: LlmCallLog[];
}

function loadLocalSeed(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (Array.isArray(parsed.records) && parsed.records.length > 0 && parsed.rules) {
        return {
          records: parsed.records,
          rules: parsed.rules,
          sheetRows: parsed.sheetRows ?? INITIAL_SHEET_ROWS,
          drafts: parsed.drafts ?? INITIAL_GMAIL_DRAFTS,
          llmLogs: parsed.llmLogs ?? INITIAL_LLM_LOGS,
        };
      }
    }
  } catch {
    // ignore corrupt localStorage
  }
  return {
    records: INITIAL_CERTIFICATES.map((r) => ({ ...r, isEvalCase: true })),
    rules: INITIAL_POLICY_RULES,
    sheetRows: INITIAL_SHEET_ROWS,
    drafts: INITIAL_GMAIL_DRAFTS,
    llmLogs: INITIAL_LLM_LOGS,
  };
}

const PLAIN_REASON: Record<RuleCode, string> = {
  ROSTER_EXACT: 'Name matched',
  ROSTER_FUZZY_REVIEW: 'Student name spelling / initial differs from the department roster',
  ROSTER_NOT_FOUND: 'Student roll number / name could not be confirmed on the department roster',
  EXTERNAL_VENDOR_NAME_CHECK: 'Roll number is not printed on this external certificate — please include your roll number when re-submitting',
  DURATION_PASS: 'Duration compliant',
  SHORT_DURATION: 'Certificate duration / hours are below the minimum department requirement',
  ISSUE_DATE_VALID: 'Issue date valid',
  DATE_INVALID: 'No valid issue date or date range is visible on the certificate',
  OUTSIDE_AY_WINDOW: 'Certificate date falls outside the current Academic Year window',
  UNIQUE_RECORD: 'Unique certificate',
  DUPLICATE_CERT: 'Duplicate submission — this certificate or credential ID was already submitted',
  APPROVED_ISSUER: 'Issuer approved',
  UNAPPROVED_ISSUER: 'Issuing organization is not currently on the pre-approved department list',
  SIGNATURE_PRESENT: 'Signature detected',
  MISSING_SIGNATURE: 'Authorized signature is missing or not clearly visible',
  LOW_IMAGE_QUALITY: 'Scan / photo is blurry, tilted, or cropped — please upload a sharp full-page copy',
  LOW_CONFIDENCE: 'Text readability was low — please upload the original PDF or a clearer photo',
};

function buildEmailDraftBody(
  rec: CertificateRecord,
  fields: ExtractedFields,
  action: 'REJECTED' | 'REUPLOAD_REQUESTED',
  reasonCodes: RuleCode[],
  note: string
): { subject: string; body: string } {
  const certLabel = fields.title || `${fields.issuer || ''} ${fields.cert_type} certificate`.trim();
  const isReject = action === 'REJECTED';
  const subject = isReject
    ? `Verification Update: Certificate Rejected — Action Required (${rec.id})`
    : `Action Required: Please Re-upload Your Certificate (${rec.id})`;

  const reasonsText =
    reasonCodes.length > 0
      ? reasonCodes.map((c) => `• ${PLAIN_REASON[c] ?? c}`).join('\n')
      : '• Additional verification detail required by the coordinator.';

  const body = `Dear ${fields.student_name || 'Student'},

Your submitted certificate has been reviewed by the CSE Department Verification Cell.

Certificate Summary:
- Reference ID: ${rec.id}
- Certificate: ${certLabel}
- Issuer: ${fields.issuer || 'Not detected'}
- Credential ID: ${fields.credential_id || 'Not detected'}
- Status: ${isReject ? 'Rejected (Resubmission / Reappearance Required)' : 'Re-upload Requested'}

Reason(s) for this update:
${reasonsText}${note ? `\n\nCoordinator Note:\n${note}` : ''}

How to re-upload / reappear:
1. Obtain the original PDF or a clear, uncropped photo showing your full name, issue date, credential ID, and authorized signature/seal.
2. Submit the updated copy through the department Google Form using reference ID ${rec.id}.
3. If your roll number is not printed on the certificate, mention it in the form's Roll Number field.
4. For any questions or to schedule a verification slot, reply directly to this email.

Regards,
Dr. S. Padmaja
Faculty Coordinator — CSE Department`;

  return { subject, body };
}

export default function App() {
  const initial = useMemo(() => loadLocalSeed(), []);
  const initialMeta = useMemo(() => loadUserMeta(), []);
  const [signedInUser, setSignedInUser] = useState<string | null>(
    initialMeta?.email ?? 'coordinator.cse@demo-college.edu'
  );
  const [userRole, setUserRole] = useState<UserRole>(
    initialMeta?.role ?? 'faculty_coordinator'
  );
  const [userName, setUserName] = useState<string>(
    initialMeta?.name ?? 'Dr. S. Padmaja'
  );
  const [userRollNo, setUserRollNo] = useState<string | null>(
    initialMeta?.rollNo ?? null
  );
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [backendConnected, setBackendConnected] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [extractorMode, setExtractorMode] = useState<'gemini_vision' | 'local_ocr' | 'manual_fallback'>('manual_fallback');
  const [mailSendMode, setMailSendMode] = useState<'smtp' | 'gmail_api' | 'gmail_compose_fallback'>('gmail_compose_fallback');
  const [sheetsMode, setSheetsMode] = useState<'google_api' | 'local_queue'>('local_queue');
  const [serverEvalSummary, setServerEvalSummary] = useState<ReturnType<typeof runEvalSuite> | null>(null);

  const [route, setRoute] = useState<RouteKey>('review');
  const [records, setRecords] = useState<CertificateRecord[]>(initial.records);
  const [roster, setRoster] = useState<RosterStudent[]>(SYNTHETIC_ROSTER);
  const [rules, setRules] = useState<PolicyRules>(initial.rules);
  const [sheetRows, setSheetRows] = useState<SheetSyncRow[]>(initial.sheetRows);
  const [drafts, setDrafts] = useState<GmailDraftItem[]>(initial.drafts);
  const [llmLogs, setLlmLogs] = useState<LlmCallLog[]>(initial.llmLogs);
  const [activeCertId, setActiveCertId] = useState<string>(initial.records[0]?.id ?? '');
  const [searchOpen, setSearchOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [composerSeed, setComposerSeed] = useState<EmailComposerSeed | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [evalTick, setEvalTick] = useState(0);

  const showToast = useCallback((msg: string) => setToast(msg), []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const hydrateFromBackend = useCallback(async (authToken: string, preferNewestLive = false) => {
    const state = await api.getState(authToken);
    setRecords(state.records);
    setRoster(state.roster);
    setRules(state.rules);
    setSheetRows(state.sheetRows);
    setDrafts(state.drafts);
    setLlmLogs(state.llmLogs);
    setExtractorMode(state.extractorMode);
    setMailSendMode(state.mailSendMode);
    setSheetsMode(state.sheetsMode);
    setServerEvalSummary(state.evalSummary);
    setBackendConnected(true);
    setActiveCertId((curr) => {
      if (preferNewestLive) {
        const newestLive = state.records.find((r) => r.isEvalCase === false && r.decision === 'PENDING');
        if (newestLive) return newestLive.id;
      }
      return state.records.some((r) => r.id === curr) ? curr : state.records[0]?.id ?? '';
    });
  }, []);

  const handleAuthExpired = useCallback(
    (msg = 'Session expired — please sign in again.') => {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_META_KEY);
      setToken(null);
      setSignedInUser(null);
      showToast(msg);
    },
    [showToast]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const health = await api.health();
        if (cancelled) return;
        setExtractorMode(health.extractorMode);
        setMailSendMode(health.mailSendMode);
        setGoogleClientId(health.googleClientId ?? null);
        setBackendConnected(true);
        if (token) {
          if (userRole === 'student') {
            try {
              await api.getStudentState(token);
              return;
            } catch (err) {
              if (cancelled) return;
              if (err instanceof ApiError && err.status === 401) {
                handleAuthExpired('Your student session expired — please sign in again.');
                return;
              }
              return;
            }
          }
          try {
            await hydrateFromBackend(token);
            return;
          } catch {
            // token expired or wrong role — re-login as default faculty demo
          }
        }
        const login = await api.login('coordinator.cse@demo-college.edu', 'demo-phase2-local', 'faculty_coordinator');
        if (cancelled) return;
        localStorage.setItem(TOKEN_KEY, login.token);
        localStorage.setItem(
          USER_META_KEY,
          JSON.stringify({ email: login.email, name: login.name, role: login.role, rollNo: login.rollNo ?? null })
        );
        setToken(login.token);
        setSignedInUser(login.email);
        setUserRole(login.role);
        setUserName(login.name);
        setUserRollNo(login.rollNo ?? null);
        await hydrateFromBackend(login.token);
      } catch {
        if (!cancelled) setBackendConnected(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (backendConnected) return;
    try {
      const serializable = records.map(({ localPreviewUrl: _omit, ...rest }) => rest);
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ records: serializable, rules, sheetRows, drafts, llmLogs })
      );
    } catch {
      // ignore quota errors
    }
  }, [backendConnected, records, rules, sheetRows, drafts, llmLogs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setUploadOpen(false);
        setComposerSeed(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const evaluations = useMemo(() => {
    const map = new Map<string, EvaluationResult>();
    for (const r of records) {
      map.set(r.id, evaluateRecord(r, records, roster, rules));
    }
    return map;
  }, [records, roster, rules]);

  const localEvalSummary = useMemo(
    () => runEvalSuite(records, roster, rules),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [records, roster, rules, evalTick]
  );
  const evalSummary = backendConnected && serverEvalSummary ? serverEvalSummary : localEvalSummary;

  const activeIndex = records.findIndex((r) => r.id === activeCertId);
  const activeRecord = records[activeIndex >= 0 ? activeIndex : 0];

  const handleInspectCert = (id: string) => {
    setActiveCertId(id);
    setRoute('review');
  };

  const handleUpdateFields = async (id: string, fields: ExtractedFields) => {
    if (backendConnected && token) {
      try {
        const res = await api.updateFields(id, fields, token);
        setRecords((prev) => prev.map((r) => (r.id === id ? res.record : r)));
        showToast(`Saved edits for ${id}.`);
        return;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to save edits.');
        return;
      }
    }
    setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, extracted: fields } : r)));
    showToast(`Saved edits for ${id}.`);
  };

  const recordDecision = async (
    id: string,
    decision: FacultyDecision,
    note: string,
    fields: ExtractedFields
  ): Promise<string> => {
    if (backendConnected && token) {
      const res = await api.submitDecision(id, decision, note, fields, token);
      setRecords((prev) => prev.map((r) => (r.id === id ? res.record : r)));
      setSheetRows((prev) => [res.sheetRow, ...prev.filter((row) => row.certId !== id)]);
      return res.recipientEmail || res.record.ownerEmail || '';
    }
    const rec = records.find((r) => r.id === id);
    if (!rec) return '';
    const ev = evaluateRecord(rec, records, roster, rules, fields);
    const now = new Date().toISOString();
    setRecords((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              extracted: fields,
              decision,
              decisionNote: note,
              decidedBy: 'Dr. S. Padmaja (Faculty Coordinator)',
              decidedAt: now,
            }
          : r
      )
    );
    setSheetRows((prev) => [
      {
        id: `ROW-${Math.floor(1000 + Math.random() * 9000)}`,
        certId: id,
        rollNo: fields.roll_no || 'UNSET',
        issuer: fields.issuer || 'UNSET',
        certType: fields.cert_type,
        verdict: ev.verdict,
        facultyDecision: decision,
        note,
        syncedAt: now,
        status: 'QUEUED',
      },
      ...prev.filter((row) => row.certId !== id),
    ]);
    return rec.ownerEmail || '';
  };

  const handleApprove = async (id: string, note: string, fields: ExtractedFields) => {
    await recordDecision(id, 'APPROVED', note, fields);
    showToast(`${id} approved and queued for Google Sheets.`);
  };

  // Clicking Reject or Request Re-upload saves the decision AND immediately opens ready-to-send Mail Composer!
  const handleOpenEmailAction = async (
    id: string,
    action: 'REJECTED' | 'REUPLOAD_REQUESTED',
    fields: ExtractedFields,
    note: string,
    reasonCodes: RuleCode[],
    suggestedEmail: string
  ) => {
    const rec = records.find((r) => r.id === id);
    if (!rec) return;
    const recipientEmail = await recordDecision(id, action, note, fields);
    const { subject, body } = buildEmailDraftBody(rec, fields, action, reasonCodes, note);
    setComposerSeed({
      certId: id,
      actionType: action,
      to: recipientEmail || suggestedEmail,
      subject,
      body,
      reasonCodes,
    });
  };

  const handleSendMail = async (payload: {
    certId: string;
    to: string;
    subject: string;
    body: string;
    reasonCodes: RuleCode[];
  }): Promise<{ sent: boolean; message: string }> => {
    if (backendConnected && token) {
      const res = await api.sendMail(payload, token);
      setDrafts((prev) => [res.draft, ...prev.filter((d) => d.certId !== payload.certId)]);
      showToast(res.message);
      return { sent: res.sent, message: res.message };
    }
    const now = new Date().toISOString();
    setDrafts((prev) => [
      {
        id: `MAIL-${Math.floor(1000 + Math.random() * 9000)}`,
        certId: payload.certId,
        recipientMasked: maskEmail(payload.to),
        subject: payload.subject,
        body: payload.body,
        createdAt: now,
        reasonCodes: payload.reasonCodes,
        lockedDraftOnly: true,
        deliveryStatus: 'DRAFT',
      },
      ...prev.filter((d) => d.certId !== payload.certId),
    ]);
    return {
      sent: false,
      message: 'Backend mail server is offline — click "Open in Gmail" below to send immediately from your Gmail account.',
    };
  };

  const handleOpenGmailClient = (to: string, _subject: string, _body: string) => {
    if (!composerSeed) return;
    const now = new Date().toISOString();
    setDrafts((prev) => [
      {
        id: `MAIL-${Math.floor(1000 + Math.random() * 9000)}`,
        certId: composerSeed.certId,
        recipientMasked: to ? maskEmail(to) : 'gmail-compose',
        subject: composerSeed.subject,
        body: composerSeed.body,
        createdAt: now,
        reasonCodes: composerSeed.reasonCodes,
        lockedDraftOnly: false,
        deliveryStatus: 'OPENED_GMAIL_CLIENT',
      },
      ...prev.filter((d) => d.certId !== composerSeed.certId),
    ]);
    showToast('Opened pre-filled email in Gmail. Click Send there to deliver.');
  };

  const handleRealUpload = async (
    file: File,
    source: 'google_form' | 'drive_drop' | 'manual_upload'
  ) => {
    if (backendConnected && token) {
      const res = await api.uploadCertificate(file, source, token);
      setRecords((prev) => [res.record, ...prev]);
      setLlmLogs((prev) => [res.llmLog, ...prev]);
      setExtractorMode(res.extractorMode);
      setActiveCertId(res.record.id);
      setRoute('review');
      showToast(res.message);
      return;
    }

    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    const mimeType: CertificateRecord['mimeType'] =
      ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : 'image/jpeg';
    const previewUrl = URL.createObjectURL(file);
    const certId = `LIVE-${Math.floor(1000 + Math.random() * 9000)}`;
    const now = new Date().toISOString();

    const newRec: CertificateRecord = {
      id: certId,
      batchId: 'BATCH-LIVE',
      fileName: file.name,
      mimeType,
      sha256Short: Math.random().toString(16).slice(2, 12),
      uploadedAt: now,
      source,
      isEvalCase: false,
      hasUploadedFile: true,
      localPreviewUrl: previewUrl,
      visualVariant: { rotationDeg: 0, blurPx: 0, contrast: 1, cropHint: false, accentHex: '#2563eb' },
      rawOcrText: '',
      extracted: {
        student_name: '',
        roll_no: '',
        issuer: '',
        cert_type: file.name.toLowerCase().includes('oracle') || file.name.toLowerCase().includes('aws') ? 'certification' : file.name.toLowerCase().includes('nptel') ? 'mooc' : 'internship',
        title: '',
        start_date: '',
        end_date: '',
        duration_weeks: 0,
        duration_hours: 0,
        credential_id: '',
        signature_present: false,
        seal_present: false,
        image_quality: 'clean',
        confidence: 0,
      },
      injectedFaults: [],
      decision: 'PENDING',
      decisionNote: '',
    };
    setRecords((prev) => [newRec, ...prev]);
    setActiveCertId(certId);
    setRoute('review');
    showToast(`Loaded ${file.name}. Start FastAPI backend for automatic local OCR / Gemini Vision.`);
  };

  const handleResetDemo = async () => {
    if (backendConnected && token) {
      await api.resetDemo(token);
      await hydrateFromBackend(token);
      setRoute('review');
      showToast('Database reset to clean 56-case synthetic seed.');
      return;
    }
    localStorage.removeItem(STORAGE_KEY);
    const clean = INITIAL_CERTIFICATES.map((r) => ({ ...r, isEvalCase: true }));
    setRecords(clean);
    setRules(INITIAL_POLICY_RULES);
    setSheetRows(INITIAL_SHEET_ROWS);
    setDrafts(INITIAL_GMAIL_DRAFTS);
    setLlmLogs(INITIAL_LLM_LOGS);
    setActiveCertId(clean[0]?.id ?? '');
    setRoute('review');
    showToast('Local workspace reset.');
  };

  const handleLogin = async (payload: {
    email: string;
    password: string;
    role: UserRole;
    name?: string;
    rollNo?: string;
  }) => {
    if (backendConnected) {
      const res = await api.login(
        payload.email,
        payload.password,
        payload.role,
        payload.name,
        payload.rollNo
      );
      localStorage.setItem(TOKEN_KEY, res.token);
      localStorage.setItem(
        USER_META_KEY,
        JSON.stringify({
          email: res.email,
          name: res.name,
          role: res.role,
          rollNo: res.rollNo ?? null,
        })
      );
      setToken(res.token);
      setSignedInUser(res.email);
      setUserRole(res.role);
      setUserName(res.name);
      setUserRollNo(res.rollNo ?? null);
      if (res.role === 'faculty_coordinator') {
        await hydrateFromBackend(res.token, true);
        setRoute('review');
      }
      showToast(
        res.role === 'student'
          ? `Welcome ${res.name} — uploads auto-link to ${res.email}.`
          : `Signed in as ${res.name}.`
      );
      return;
    }
    const meta: StoredUserMeta = {
      email: payload.email,
      name: payload.name || payload.email.split('@')[0],
      role: payload.role,
      rollNo: payload.rollNo ?? null,
    };
    localStorage.setItem(USER_META_KEY, JSON.stringify(meta));
    setSignedInUser(meta.email);
    setUserRole(meta.role);
    setUserName(meta.name);
    setUserRollNo(meta.rollNo ?? null);
  };

  const handleGoogleLogin = async (credential: string, preferredRole: UserRole) => {
    const res = await api.loginWithGoogle(credential, preferredRole);
    localStorage.setItem(TOKEN_KEY, res.token);
    localStorage.setItem(
      USER_META_KEY,
      JSON.stringify({
        email: res.email,
        name: res.name,
        role: res.role,
        rollNo: res.rollNo ?? null,
      })
    );
    setToken(res.token);
    setSignedInUser(res.email);
    setUserRole(res.role);
    setUserName(res.name);
    setUserRollNo(res.rollNo ?? null);
    if (res.role === 'faculty_coordinator') {
      await hydrateFromBackend(res.token, true);
      setRoute('review');
    }
    showToast(
      res.roleNotice ??
        `Signed in as ${res.name} (${res.role === 'student' ? 'Student' : 'Faculty'}).`
    );
  };

  const handleSignOut = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_META_KEY);
    setToken(null);
    setSignedInUser(null);
  };

  if (!signedInUser) {
    return (
      <LoginView
        googleClientId={googleClientId}
        onLogin={handleLogin}
        onGoogleLogin={handleGoogleLogin}
      />
    );
  }

  if (userRole === 'student') {
    return (
      <>
        <StudentPortalPage
          token={token ?? ''}
          studentEmail={signedInUser}
          studentName={userName}
          rollNo={userRollNo}
          backendConnected={backendConnected}
          onSignOut={handleSignOut}
          onAuthExpired={() =>
            handleAuthExpired('Your student session expired — please sign in again.')
          }
          onToast={showToast}
        />
        {toast && (
          <div className="pointer-events-none fixed bottom-5 right-5 z-50 rounded-[10px] border border-[#2563eb]/30 bg-[#0f172a] px-4 py-2.5 text-[12.5px] font-medium text-white shadow-[0_12px_30px_rgba(15,23,42,0.28)]">
            {toast}
          </div>
        )}
      </>
    );
  }

  const pendingCount = records.filter((r) => r.decision === 'PENDING').length;
  const flaggedCount = records.filter(
    (r) => r.decision === 'PENDING' && evaluations.get(r.id)?.verdict !== 'PASS_CANDIDATE'
  ).length;
  const activeFileUrl =
    activeRecord?.localPreviewUrl ??
    (backendConnected && token && activeRecord?.hasUploadedFile
      ? api.fileUrl(activeRecord.id, token)
      : null);

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#f5f7fa] text-[#0f172a]">
      <Sidebar
        route={route}
        onNavigate={setRoute}
        pendingCount={pendingCount}
        flaggedCount={flaggedCount}
        draftCount={drafts.length}
        evalCount={evalSummary.datasetSize}
        policyVersion={rules.version}
        backendConnected={backendConnected}
        onResetDemo={handleResetDemo}
        onSignOut={handleSignOut}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          route={route}
          activeCertId={activeRecord?.id}
          pendingCount={pendingCount}
          backendConnected={backendConnected}
          userName={userName}
          userEmail={signedInUser}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenNotifications={() => setRoute('queue')}
          onImportBatch={() => setUploadOpen(true)}
          onOpenAuth={handleSignOut}
        />

        <main className="flex-1 overflow-y-auto px-6 py-5">
          {route === 'overview' && (
            <OverviewPage
              records={records}
              evaluations={evaluations}
              evalSummary={evalSummary}
              rules={rules}
              sheetRows={sheetRows}
              drafts={drafts}
              onNavigate={setRoute}
              onInspectCert={handleInspectCert}
            />
          )}

          {route === 'evals' && (
            <BatchesEvalPage
              records={records.filter((r) => r.isEvalCase !== false)}
              rules={rules}
              evalSummary={evalSummary}
              backendConnected={backendConnected}
              onRerunEval={async () => {
                if (backendConnected && token) {
                  const fresh = await api.runEvals(token);
                  setServerEvalSummary(fresh);
                  showToast(`Re-scored ${fresh.datasetSize} frozen eval cases on FastAPI backend.`);
                  return;
                }
                setEvalTick((t) => t + 1);
                showToast(`Re-scored ${evalSummary.datasetSize} frozen eval cases locally.`);
              }}
              onInspectCert={handleInspectCert}
            />
          )}

          {route === 'queue' && (
            <QueuePage
              records={records}
              evaluations={evaluations}
              onInspectCert={handleInspectCert}
            />
          )}

          {route === 'review' && activeRecord && (
            <ReviewPage
              record={activeRecord}
              allRecords={records}
              roster={roster}
              rules={rules}
              hasPrev={activeIndex > 0}
              hasNext={activeIndex < records.length - 1}
              uploadedFileUrl={activeFileUrl}
              authToken={token}
              backendConnected={backendConnected}
              onPrev={() => setActiveCertId(records[Math.max(0, activeIndex - 1)].id)}
              onNext={() =>
                setActiveCertId(records[Math.min(records.length - 1, activeIndex + 1)].id)
              }
              onUpdateFields={handleUpdateFields}
              onApprove={handleApprove}
              onOpenEmailAction={handleOpenEmailAction}
            />
          )}

          {route === 'rules' && (
            <RulesPage
              rules={rules}
              authToken={token}
              backendConnected={backendConnected}
              onSaveRules={async (next) => {
                if (backendConnected && token) await api.savePolicy(next, token);
                setRules(next);
                showToast(`Policy updated to v${next.version}.`);
              }}
              onResetRules={async () => {
                if (backendConnected && token) await api.savePolicy(INITIAL_POLICY_RULES, token);
                setRules(INITIAL_POLICY_RULES);
                showToast('Policy reset to v2.3.');
              }}
            />
          )}

          {route === 'logs' && (
            <LogsIntegrationsPage
              records={records}
              evaluations={evaluations}
              sheetRows={sheetRows}
              drafts={drafts}
              llmLogs={llmLogs}
              mailSendMode={mailSendMode}
              sheetsMode={sheetsMode}
              onFlushSheetQueue={async () => {
                if (backendConnected && token) {
                  const res = await api.flushSheets(token);
                  setSheetRows((prev) => prev.map((r) => ({ ...r, status: 'SYNCED' })));
                  showToast(res.message);
                  return;
                }
                setSheetRows((prev) => prev.map((r) => ({ ...r, status: 'SYNCED' })));
                showToast('Synced queued Sheet rows.');
              }}
              onCopyDraft={(d) => {
                navigator.clipboard?.writeText(`${d.subject}\n\n${d.body}`).catch(() => {});
                showToast(`Copied ${d.id}.`);
              }}
              onExportToast={showToast}
            />
          )}
        </main>
      </div>

      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        records={records}
        onSelectCert={handleInspectCert}
        onNavigate={setRoute}
      />

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        backendConnected={backendConnected}
        extractorMode={extractorMode}
        onUpload={handleRealUpload}
      />

      <EmailComposerModal
        seed={composerSeed}
        mailSendMode={mailSendMode}
        backendConnected={backendConnected}
        onClose={() => setComposerSeed(null)}
        onSendMail={handleSendMail}
        onOpenGmailClient={handleOpenGmailClient}
      />

      {toast && (
        <div className="pointer-events-none fixed bottom-5 right-5 z-50 rounded-[10px] border border-[#2563eb]/30 bg-[#0f172a] px-4 py-2.5 text-[12.5px] font-medium text-white shadow-[0_12px_30px_rgba(15,23,42,0.28)]">
          {toast}
        </div>
      )}
    </div>
  );
}
