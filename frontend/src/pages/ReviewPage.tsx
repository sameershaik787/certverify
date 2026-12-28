import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  RotateCw,
  ScanSearch,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CertificateRecord,
  ExtractedFields,
  FacultyDecision,
  PolicyCitation,
  PolicyRules,
  RosterStudent,
  RuleCode,
} from '../types';
import { api } from '../api';
import { evaluateRecord } from '../engine/ruleEngine';
import { CertificateCanvas } from '../components/CertificateCanvas';
import { DecisionBadge } from '../components/StatusBadge';

interface ReviewPageProps {
  record: CertificateRecord;
  allRecords: CertificateRecord[];
  roster: RosterStudent[];
  rules: PolicyRules;
  hasPrev: boolean;
  hasNext: boolean;
  uploadedFileUrl?: string | null;
  authToken?: string | null;
  backendConnected?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onUpdateFields: (id: string, fields: ExtractedFields) => void;
  onApprove: (id: string, note: string, fields: ExtractedFields) => void;
  onOpenEmailAction: (
    id: string,
    action: 'REJECTED' | 'REUPLOAD_REQUESTED',
    fields: ExtractedFields,
    note: string,
    reasonCodes: RuleCode[],
    suggestedEmail: string
  ) => void;
}

function StatusIcon({ status }: { status: 'pass' | 'warn' | 'fail' }) {
  if (status === 'pass') {
    return <CheckCircle2 size={16} className="shrink-0 text-[#16a34a]" />;
  }
  if (status === 'warn') {
    return <AlertCircle size={16} className="shrink-0 text-[#f59e0b]" />;
  }
  return <XCircle size={16} className="shrink-0 text-[#ef4444]" />;
}

/**
 * Modern Human-in-the-Loop Approval UI modeled directly after the user's target design:
 * Left: Clean Preview canvas with Reset View.
 * Right: Extracted Fields key-value rows with inline status checks,
 *        3-column Rule Check Flags, and Approve / Reject / Request Re-upload actions.
 */
export function ReviewPage({
  record,
  allRecords,
  roster,
  rules,
  hasPrev,
  hasNext,
  uploadedFileUrl,
  authToken,
  backendConnected,
  onPrev,
  onNext,
  onUpdateFields,
  onApprove,
  onOpenEmailAction,
}: ReviewPageProps) {
  const [draftFields, setDraftFields] = useState<ExtractedFields>(record.extracted);
  const [note, setNote] = useState(record.decisionNote || '');
  const [zoom, setZoom] = useState(1);
  const [rotateDeg, setRotateDeg] = useState(0);
  const [showBoxes, setShowBoxes] = useState(false);
  const [tab, setTab] = useState<'fields' | 'rules' | 'rag' | 'ocr'>('fields');
  const [ragAnswer, setRagAnswer] = useState<string>('');
  const [ragCitations, setRagCitations] = useState<PolicyCitation[]>([]);
  const [ragLoading, setRagLoading] = useState(false);
  const [ragMode, setRagMode] = useState<'gemini_rag' | 'extractive_rag'>('extractive_rag');

  useEffect(() => {
    setDraftFields(record.extracted);
    setNote(record.decisionNote || '');
    setZoom(1);
    setRotateDeg(0);
    setRagAnswer('');
    setRagCitations([]);
  }, [record.id]);

  // Fetch grounded Policy Handbook RAG citations for the active certificate
  useEffect(() => {
    if (tab !== 'rag' || !backendConnected || !authToken) return;
    let cancelled = false;
    setRagLoading(true);
    api
      .ragCitationsForCert(record.id, authToken)
      .then((res) => {
        if (cancelled) return;
        setRagAnswer(res.answer);
        setRagCitations(res.citations);
        setRagMode(res.mode);
      })
      .catch(() => {
        if (!cancelled) {
          setRagAnswer('Could not load policy citations. Confirm FastAPI backend is running.');
          setRagCitations([]);
        }
      })
      .finally(() => {
        if (!cancelled) setRagLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, record.id, backendConnected, authToken]);

  const liveEval = useMemo(
    () => evaluateRecord(record, allRecords, roster, rules, draftFields),
    [record, allRecords, roster, rules, draftFields]
  );

  const isDirty = JSON.stringify(draftFields) !== JSON.stringify(record.extracted);
  const issueCodes = liveEval.checks.filter((c) => c.status !== 'pass').map((c) => c.code);

  const updateField = <K extends keyof ExtractedFields>(key: K, val: ExtractedFields[K]) => {
    setDraftFields((prev) => ({ ...prev, [key]: val }));
  };

  // Lookup per-field check status for inline green/amber/red indicators
  const nameCheck = liveEval.checks.find((c) => c.label === 'Name Match');
  const dateCheck = liveEval.checks.find(
    (c) => c.label === 'Duration' || c.label === 'Issue Date' || c.label === 'Date Check'
  );
  const issuerCheck = liveEval.checks.find((c) => c.label === 'Issuer');
  const sigCheck = liveEval.checks.find((c) => c.label === 'Signature');
  const dupCheck = liveEval.checks.find((c) => c.label === 'Duplicate');

  const isSingleDateCert = !draftFields.start_date && Boolean(draftFields.end_date);

  const triggerMailAction = (action: 'REJECTED' | 'REUPLOAD_REQUESTED') => {
    const fallbackRosterEmail = liveEval.rosterMatch?.emailMasked.includes('***')
      ? ''
      : liveEval.rosterMatch?.emailMasked ?? '';
    const suggestedEmail = record.ownerEmail?.trim() || fallbackRosterEmail;
    onOpenEmailAction(record.id, action, draftFields, note, issueCodes, suggestedEmail);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const elTag = (e.target as HTMLElement)?.tagName;
      if (elTag === 'INPUT' || elTag === 'TEXTAREA' || elTag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'j' || e.key === 'J') hasNext && onNext();
      else if (e.key === 'k' || e.key === 'K') hasPrev && onPrev();
      else if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        onApprove(record.id, note || 'Approved by faculty coordinator.', draftFields);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        triggerMailAction('REUPLOAD_REQUESTED');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const idxInAll = allRecords.findIndex((r) => r.id === record.id) + 1;

  const flagCards = [
    {
      title: 'Name Match',
      status: nameCheck?.status ?? 'warn',
      value:
        nameCheck?.status === 'pass'
          ? `${Math.max(92, Math.round(liveEval.rosterSimilarity * 100))}% Match`
          : nameCheck?.code === 'EXTERNAL_VENDOR_NAME_CHECK'
          ? 'Verify Roster'
          : nameCheck?.status === 'warn'
          ? `${Math.round(liveEval.rosterSimilarity * 100)}% Fuzzy`
          : 'Mismatch',
    },
    {
      title: isSingleDateCert ? 'Issue Date' : 'Duration',
      status: dateCheck?.status ?? 'warn',
      value:
        dateCheck?.status === 'pass'
          ? isSingleDateCert
            ? 'Valid Date'
            : 'Compliant'
          : dateCheck?.code === 'OUTSIDE_AY_WINDOW'
          ? 'Out of AY'
          : dateCheck?.code === 'SHORT_DURATION'
          ? 'Too Short'
          : 'Missing',
    },
    {
      title: 'Issuer',
      status: issuerCheck?.status ?? 'warn',
      value: issuerCheck?.status === 'pass' ? 'Approved' : 'Unlisted',
    },
  ];

  const decisionBadge: FacultyDecision = record.decision;

  return (
    <div className="mx-auto max-w-[1380px] space-y-3">
      {/* Sub-header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[13px] font-medium text-[#64748b]">
            {record.fileName}
          </span>
          <DecisionBadge decision={decisionBadge} />
          {record.reuploadOfId && (
            <span
              title={`Resubmission replacing ${record.reuploadOfId}`}
              className="rounded-full bg-[#eff6ff] px-2 py-0.5 text-[11px] font-semibold text-[#2563eb] ring-1 ring-[#bfdbfe]"
            >
              Resubmitted
            </span>
          )}
          {record.ownerEmail && (
            <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#334155] ring-1 ring-[#e2e8f0]">
              Submitted by: <span className="text-[#2563eb]">{record.ownerEmail}</span>
            </span>
          )}
          <span className="font-mono text-[11px] text-[#94a3b8]">
            conf {Math.round(draftFields.confidence * 100)}% · sha256:{record.sha256Short}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="tabular-nums font-mono text-[12px] text-[#64748b]">
            {idxInAll} / {allRecords.length}
          </span>
          <button
            type="button"
            disabled={!hasPrev}
            onClick={onPrev}
            title="Previous (K)"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e5e9f0] bg-white text-[#475569] hover:bg-[#f8fafc] disabled:opacity-35"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            disabled={!hasNext}
            onClick={onNext}
            title="Next (J)"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e5e9f0] bg-white text-[#475569] hover:bg-[#f8fafc] disabled:opacity-35"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Main 2-column Approval Workbench matching Image 1 */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* LEFT: Preview Panel */}
        <div className="soft-card flex flex-col overflow-hidden xl:col-span-6">
          <div className="flex items-center justify-between border-b border-[#e5e9f0] px-5 py-3">
            <h3 className="text-[14px] font-semibold text-[#0f172a]">Preview</h3>
            <div className="flex items-center gap-1.5">
              {!uploadedFileUrl && (
                <button
                  type="button"
                  onClick={() => setShowBoxes((v) => !v)}
                  className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-medium ${
                    showBoxes
                      ? 'border-[#bfdbfe] bg-[#eff6ff] text-[#2563eb]'
                      : 'border-[#e5e9f0] bg-white text-[#64748b] hover:bg-[#f8fafc]'
                  }`}
                >
                  <ScanSearch size={12} />
                  Boxes
                </button>
              )}
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.1).toFixed(2))))}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-[#e5e9f0] text-[#475569] hover:bg-[#f8fafc]"
                title="Zoom out"
              >
                <ZoomOut size={13} />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-[#e5e9f0] text-[#475569] hover:bg-[#f8fafc]"
                title="Zoom in"
              >
                <ZoomIn size={13} />
              </button>
              <button
                type="button"
                onClick={() => setRotateDeg((d) => (d + 90) % 360)}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-[#e5e9f0] text-[#475569] hover:bg-[#f8fafc]"
                title="Rotate 90°"
              >
                <RotateCw size={13} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setRotateDeg(0);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#e5e9f0] bg-white px-2.5 text-[11.5px] font-medium text-[#2563eb] hover:bg-[#eff6ff]"
              >
                <RotateCcw size={12} />
                Reset View
              </button>
            </div>
          </div>

          <div className="flex-1 bg-[#f1f5f9] p-4">
            <CertificateCanvas
              record={record}
              fields={draftFields}
              zoom={zoom}
              rotateDeg={rotateDeg}
              showBoxes={showBoxes}
              uploadedFileUrl={uploadedFileUrl}
            />
          </div>
        </div>

        {/* RIGHT: Extracted Fields + Rule Check Flags + Bold Action Buttons */}
        <div className="soft-card flex flex-col self-start overflow-hidden xl:col-span-6">
          {/* Underline Tabs */}
          <div className="flex items-center justify-between border-b border-[#e5e9f0] px-5 pt-2.5">
            <div className="flex items-center gap-5">
              {(
                [
                  { id: 'fields', label: 'Extracted Fields' },
                  { id: 'rules', label: `Rules (${liveEval.checks.length})` },
                  { id: 'rag', label: 'Policy RAG' },
                  { id: 'ocr', label: 'Raw OCR' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`border-b-2 pb-2.5 text-[13.5px] font-semibold transition-colors ${
                    tab === t.id
                      ? 'border-[#2563eb] text-[#0f172a]'
                      : 'border-transparent text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {isDirty && (
              <button
                type="button"
                onClick={() => onUpdateFields(record.id, draftFields)}
                className="mb-2 rounded-md bg-[#eff6ff] px-2.5 py-1 text-[11.5px] font-semibold text-[#2563eb] hover:bg-[#dbeafe]"
              >
                Save edits
              </button>
            )}
          </div>

          <div className="p-5">
            {tab === 'fields' && (
              <div className="space-y-2.5">
                {/* Key-Value Horizontal Rows with inline check icon (matches Image 1) */}
                <div className="grid grid-cols-[155px_1fr] items-center gap-3">
                  <label className="font-mono text-[12px] text-[#475569]">student_name:</label>
                  <div className="relative flex items-center">
                    <input
                      value={draftFields.student_name}
                      onChange={(e) => updateField('student_name', e.target.value)}
                      placeholder="Full name on certificate"
                      className="h-[36px] w-full rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] pl-3 pr-9 text-[13px] font-medium text-[#0f172a] focus:bg-white"
                    />
                    <span className="absolute right-2.5">
                      <StatusIcon status={nameCheck?.status ?? 'warn'} />
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[155px_1fr] items-center gap-3">
                  <label className="font-mono text-[12px] text-[#475569]">roll_no:</label>
                  <div className="relative flex items-center">
                    <input
                      value={draftFields.roll_no}
                      onChange={(e) => updateField('roll_no', e.target.value)}
                      placeholder="Optional on external vendor certs"
                      className="h-[36px] w-full rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] pl-3 pr-9 font-mono text-[12.5px] text-[#0f172a] focus:bg-white"
                    />
                    <span className="absolute right-2.5">
                      <StatusIcon
                        status={draftFields.roll_no ? nameCheck?.status ?? 'pass' : 'pass'}
                      />
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[155px_1fr] items-center gap-3">
                  <label className="font-mono text-[12px] text-[#475569]">issuer:</label>
                  <div className="relative flex items-center">
                    <input
                      value={draftFields.issuer}
                      onChange={(e) => updateField('issuer', e.target.value)}
                      placeholder="e.g. Oracle University, NPTEL, Coursera"
                      className="h-[36px] w-full rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] pl-3 pr-9 text-[13px] font-medium text-[#0f172a] focus:bg-white"
                    />
                    <span className="absolute right-2.5">
                      <StatusIcon status={issuerCheck?.status ?? 'warn'} />
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[155px_1fr] items-center gap-3">
                  <label className="font-mono text-[12px] text-[#475569]">cert_type:</label>
                  <div className="relative flex items-center">
                    <select
                      value={draftFields.cert_type}
                      onChange={(e) =>
                        updateField('cert_type', e.target.value as ExtractedFields['cert_type'])
                      }
                      className="h-[36px] w-full rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] pl-3 pr-9 text-[13px] font-medium text-[#0f172a] focus:bg-white"
                    >
                      <option value="certification">Vendor Certification (Oracle / AWS / Google)</option>
                      <option value="internship">Internship</option>
                      <option value="mooc">MOOC / NPTEL</option>
                      <option value="workshop">Workshop</option>
                      <option value="hackathon">Hackathon</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-[155px_1fr] items-center gap-3">
                  <label className="font-mono text-[12px] text-[#475569]">
                    {draftFields.cert_type === 'certification' ? 'issue_date:' : 'start / end:'}
                  </label>
                  <div className="flex items-center gap-2">
                    {draftFields.cert_type !== 'certification' && (
                      <input
                        type="date"
                        value={draftFields.start_date}
                        onChange={(e) => updateField('start_date', e.target.value)}
                        className="h-[36px] flex-1 rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-2.5 font-mono text-[12px] text-[#0f172a] focus:bg-white"
                      />
                    )}
                    <input
                      type="date"
                      value={draftFields.end_date}
                      onChange={(e) => updateField('end_date', e.target.value)}
                      className="h-[36px] flex-1 rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-2.5 font-mono text-[12px] text-[#0f172a] focus:bg-white"
                    />
                    <StatusIcon status={dateCheck?.status ?? 'warn'} />
                  </div>
                </div>

                <div className="grid grid-cols-[155px_1fr] items-center gap-3">
                  <label className="font-mono text-[12px] text-[#475569]">credential_id:</label>
                  <div className="relative flex items-center">
                    <input
                      value={draftFields.credential_id}
                      onChange={(e) => updateField('credential_id', e.target.value)}
                      placeholder="Unique certificate / badge ID"
                      className="h-[36px] w-full rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] pl-3 pr-9 font-mono text-[12.5px] text-[#0f172a] focus:bg-white"
                    />
                    <span className="absolute right-2.5">
                      <StatusIcon status={dupCheck?.status ?? 'pass'} />
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[155px_1fr] items-center gap-3">
                  <label className="font-mono text-[12px] text-[#475569]">signature_present:</label>
                  <div className="flex h-[36px] items-center justify-between rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-3">
                    <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-[#0f172a]">
                      <input
                        type="checkbox"
                        checked={draftFields.signature_present}
                        onChange={(e) => updateField('signature_present', e.target.checked)}
                        className="h-4 w-4 accent-[#2563eb]"
                      />
                      <span>{draftFields.signature_present ? 'true' : 'false'}</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-[#64748b]">
                      <input
                        type="checkbox"
                        checked={draftFields.seal_present}
                        onChange={(e) => updateField('seal_present', e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#2563eb]"
                      />
                      <span>Seal / Badge</span>
                    </label>
                    <StatusIcon status={sigCheck?.status ?? 'warn'} />
                  </div>
                </div>
              </div>
            )}

            {tab === 'rules' && (
              <div className="max-h-[296px] space-y-2 overflow-y-auto pr-1">
                {liveEval.checks.map((c) => (
                  <div
                    key={c.code + c.label}
                    className={`flex items-start justify-between gap-3 rounded-[9px] border px-3 py-2 text-[12.5px] ${
                      c.status === 'pass'
                        ? 'border-[#bbf7d0] bg-[#f0fdf4]'
                        : c.status === 'warn'
                        ? 'border-[#fde68a] bg-[#fffbeb]'
                        : 'border-[#fecaca] bg-[#fef2f2]'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <StatusIcon status={c.status} />
                      <div>
                        <div className="font-semibold text-[#0f172a]">{c.label}</div>
                        <div className="text-[11.5px] text-[#475569]">{c.detail}</div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] font-medium text-[#64748b]">
                      {c.code}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {tab === 'rag' && (
              <div className="max-h-[296px] space-y-3 overflow-y-auto pr-1">
                {!backendConnected ? (
                  <div className="rounded-[9px] border border-[#fde68a] bg-[#fffbeb] p-3 text-[12px] text-[#b45309]">
                    Start the FastAPI backend to retrieve cited clauses from indexed Policy PDFs.
                  </div>
                ) : ragLoading ? (
                  <div className="py-10 text-center text-[12.5px] text-[#64748b]">
                    Searching indexed policy PDFs...
                  </div>
                ) : (
                  <>
                    {ragAnswer && (
                      <div className="rounded-[9px] border border-[#dbeafe] bg-[#eff6ff] p-3">
                        <div className="mb-1 flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#1d4ed8]">
                            <BookOpen size={13} />
                            Grounded Policy Guidance
                          </span>
                          <span className="font-mono text-[10px] text-[#2563eb]">
                            {ragMode === 'gemini_rag' ? 'Gemini RAG' : 'Hybrid BM25+TF-IDF'}
                          </span>
                        </div>
                        <p className="text-[12px] leading-[1.5] text-[#1e293b]">{ragAnswer}</p>
                      </div>
                    )}

                    {ragCitations.map((c) => (
                      <div
                        key={c.chunkId}
                        className="rounded-[9px] border border-[#e5e9f0] bg-[#f8fafc] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#2563eb] ring-1 ring-[#e2e8f0]">
                              {c.section}
                            </span>
                            <span className="truncate font-mono text-[10.5px] text-[#64748b]">
                              {c.fileName} · p.{c.page}
                            </span>
                          </div>
                          <span className="tabular-nums shrink-0 font-mono text-[10.5px] font-semibold text-[#15803d]">
                            {Math.round(c.score * 100)}%
                          </span>
                        </div>
                        <p className="mt-1.5 text-[12px] leading-[1.48] text-[#334155]">
                          “{c.quote}”
                        </p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-1">
                            {c.matchedTerms.map((t) => (
                              <span
                                key={t}
                                className="rounded bg-[#e2e8f0]/70 px-1.5 py-0.2 font-mono text-[9.5px] text-[#475569]"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setNote(
                                `Per ${c.section} (${c.fileName}, p.${c.page}): ${c.quote.slice(0, 140)}${c.quote.length > 140 ? '...' : ''}`
                              )
                            }
                            className="shrink-0 rounded-md border border-[#cbd5e1] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#2563eb] hover:bg-[#eff6ff]"
                          >
                            Cite in note
                          </button>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}

            {tab === 'ocr' && (
              <pre className="max-h-[296px] overflow-auto whitespace-pre-wrap rounded-[8px] border border-[#e5e9f0] bg-[#f8fafc] p-3 font-mono text-[11.5px] leading-[1.55] text-[#334155]">
                {record.rawOcrText || 'No raw OCR text captured for this record.'}
              </pre>
            )}

            {/* Rule Check Flags (3-column modern horizontal strip matching Image 1!) */}
            <div className="mt-5 border-t border-[#e5e9f0] pt-4">
              <div className="mb-2.5 text-[13px] font-semibold text-[#0f172a]">
                Rule Check Flags
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {flagCards.map((fc) => (
                  <div key={fc.title}>
                    <div className="mb-1 text-[11.5px] font-medium text-[#64748b]">{fc.title}:</div>
                    <div
                      className={`flex items-center gap-1.5 rounded-[8px] border px-2.5 py-2 text-[12px] font-semibold ${
                        fc.status === 'pass'
                          ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]'
                          : fc.status === 'warn'
                          ? 'border-[#fde68a] bg-[#fffbeb] text-[#b45309]'
                          : 'border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]'
                      }`}
                    >
                      <StatusIcon status={fc.status} />
                      <span className="truncate">{fc.value}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Optional quick audit note */}
            <div className="mt-4">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note (auto-included in rejection / re-upload email)..."
                className="h-[36px] w-full rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-3 text-[12.5px] text-[#0f172a] placeholder-[#94a3b8] focus:bg-white"
              />
            </div>

            {/* Bold 3-button Action Row matching Image 1 */}
            <div className="mt-3.5 grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  onApprove(record.id, note || 'Approved by faculty coordinator.', draftFields)
                }
                className="h-[42px] rounded-[9px] bg-[#16a34a] px-3 text-[13.5px] font-semibold text-white shadow-[0_1px_2px_rgba(22,163,74,0.3)] transition-colors hover:bg-[#15803d]"
              >
                Approve
              </button>

              <button
                type="button"
                onClick={() => triggerMailAction('REJECTED')}
                className="h-[42px] rounded-[9px] bg-[#ef4444] px-3 text-[13.5px] font-semibold text-white shadow-[0_1px_2px_rgba(239,68,68,0.3)] transition-colors hover:bg-[#dc2626]"
              >
                Reject
              </button>

              <button
                type="button"
                onClick={() => triggerMailAction('REUPLOAD_REQUESTED')}
                className="h-[42px] rounded-[9px] bg-[#f59e0b] px-3 text-[13.5px] font-semibold text-white shadow-[0_1px_2px_rgba(245,158,11,0.3)] transition-colors hover:bg-[#d97706]"
              >
                Request Re-upload
              </button>
            </div>
            <p className="mt-2 text-center text-[11px] text-[#94a3b8]">
              Clicking <strong>Reject</strong> or <strong>Request Re-upload</strong> immediately opens a pre-filled email ready to send.
              <span className="ml-2 hidden sm:inline">
                Shortcuts: <kbd className="rounded border border-[#e2e8f0] bg-[#f8fafc] px-1 font-mono text-[10px] text-[#475569]">A</kbd> Approve ·{' '}
                <kbd className="rounded border border-[#e2e8f0] bg-[#f8fafc] px-1 font-mono text-[10px] text-[#475569]">R</kbd> Re-upload ·{' '}
                <kbd className="rounded border border-[#e2e8f0] bg-[#f8fafc] px-1 font-mono text-[10px] text-[#475569]">J</kbd>/<kbd className="rounded border border-[#e2e8f0] bg-[#f8fafc] px-1 font-mono text-[10px] text-[#475569]">K</kbd> Next/Prev
              </span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
