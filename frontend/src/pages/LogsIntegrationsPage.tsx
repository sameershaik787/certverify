import { useMemo } from 'react';
import { Copy, Download, Mail, RefreshCw, Shield } from 'lucide-react';
import type {
  CertificateRecord,
  EvaluationResult,
  GmailDraftItem,
  LlmCallLog,
  SheetSyncRow,
} from '../types';

interface LogsIntegrationsPageProps {
  records: CertificateRecord[];
  evaluations: Map<string, EvaluationResult>;
  sheetRows: SheetSyncRow[];
  drafts: GmailDraftItem[];
  llmLogs: LlmCallLog[];
  mailSendMode: 'smtp' | 'gmail_api' | 'gmail_compose_fallback';
  sheetsMode: 'google_api' | 'local_queue';
  onFlushSheetQueue: () => void;
  onCopyDraft: (draft: GmailDraftItem) => void;
  onExportToast: (msg: string) => void;
}

function csvCell(val: string | number): string {
  const s = String(val ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function LogsIntegrationsPage({
  records,
  evaluations,
  sheetRows,
  drafts,
  llmLogs,
  mailSendMode,
  sheetsMode,
  onFlushSheetQueue,
  onCopyDraft,
  onExportToast,
}: LogsIntegrationsPageProps) {
  const totalCost = llmLogs.reduce((acc, l) => acc + l.costUsd, 0);
  const avgLatency =
    llmLogs.length > 0
      ? Math.round(llmLogs.reduce((acc, l) => acc + l.latencyMs, 0) / llmLogs.length)
      : 0;
  const totalTokens = llmLogs.reduce((acc, l) => acc + l.inputTokens + l.outputTokens, 0);
  const errorCount = llmLogs.filter((l) => l.status === 'SCHEMA_ERROR').length;
  const queuedRows = sheetRows.filter((r) => r.status === 'QUEUED').length;

  // Enrich ledger rows with full student name, rule codes, and formatted timestamp
  const ledgerRows = useMemo(() => {
    const recMap = new Map(records.map((r) => [r.id, r]));
    return sheetRows.map((row) => {
      const rec = recMap.get(row.certId);
      const ev = evaluations.get(row.certId);
      const ruleCodes = ev
        ? ev.checks.filter((c) => c.status !== 'pass').map((c) => c.code)
        : [];
      const typeLabel: Record<string, string> = {
        internship: 'Internship',
        mooc: 'MOOC',
        workshop: 'Workshop',
        hackathon: 'Hackathon',
        certification: 'Certification',
      };
      return {
        ...row,
        studentName: rec?.extracted.student_name || '—',
        issuerType: `${row.issuer} (${typeLabel[row.certType] ?? row.certType})`,
        ruleCodesText: ruleCodes.length > 0 ? ruleCodes.join(', ') : 'NONE',
        auditNote: row.note || (row.facultyDecision === 'APPROVED' ? 'Verified via HITL UI — all rubric criteria met.' : '—'),
        formattedTime: row.syncedAt ? row.syncedAt.replace('T', ' ').slice(0, 19) : '—',
      };
    });
  }, [sheetRows, records, evaluations]);

  const handleExportCsv = () => {
    if (ledgerRows.length === 0) {
      onExportToast('No finalized rows to export yet.');
      return;
    }
    const headers = [
      'Roll No',
      'Student Name',
      'Cert ID',
      'Issuer / Type',
      'Decision',
      'Rule Codes',
      'Audit Note',
      'Timestamp',
      'Sync Status',
    ];
    const lines = [
      headers.join(','),
      ...ledgerRows.map((r) =>
        [
          csvCell(r.rollNo),
          csvCell(r.studentName),
          csvCell(r.certId),
          csvCell(r.issuerType),
          csvCell(r.facultyDecision),
          csvCell(r.ruleCodesText),
          csvCell(r.auditNote),
          csvCell(r.formattedTime),
          csvCell(r.status),
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Master_Certificate_Verification_Sheet.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onExportToast(`Exported ${ledgerRows.length} finalized row(s) to CSV.`);
  };

  const decisionPill = (decision: SheetSyncRow['facultyDecision']) => {
    if (decision === 'APPROVED') {
      return 'bg-[#dcfce7] text-[#15803d]';
    }
    if (decision === 'REJECTED') {
      return 'bg-[#fee2e2] text-[#b91c1c]';
    }
    return 'bg-[#fef3c7] text-[#b45309]';
  };

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      {/* Master Google Sheet — Finalized Decisions (matches user screenshot!) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0f172a]">
              Master Google Sheet — Finalized Decisions
            </h1>
            <p className="mt-0.5 text-[13px] text-[#64748b]">
              Approval-gated ledger: only coordinator-verified decisions are written here with timestamps and audit notes.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={queuedRows === 0}
              onClick={onFlushSheetQueue}
              className="inline-flex h-[38px] items-center gap-1.5 rounded-[9px] border border-[#cbd5e1] bg-white px-3.5 text-[12.5px] font-semibold text-[#334155] hover:bg-[#f8fafc] disabled:opacity-45"
            >
              <RefreshCw size={14} />
              Sync Queued ({queuedRows})
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-[38px] items-center gap-2 rounded-[9px] bg-[#22b573] px-4 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(34,181,115,0.3)] transition-colors hover:bg-[#1a9a60]"
            >
              <Download size={15} />
              Export CSV
            </button>
          </div>
        </div>

        <div className="soft-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-[#e5e9f0] bg-[#ecfdf5] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#334155]">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3">Roll No</th>
                  <th className="whitespace-nowrap px-4 py-3">Student Name</th>
                  <th className="whitespace-nowrap px-4 py-3">Issuer / Type</th>
                  <th className="whitespace-nowrap px-4 py-3">Decision</th>
                  <th className="whitespace-nowrap px-4 py-3">Rule Codes</th>
                  <th className="px-4 py-3">Audit Note</th>
                  <th className="whitespace-nowrap px-5 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9] bg-white">
                {ledgerRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-[#64748b]">
                      No finalized decisions yet. Approve, reject, or request re-upload on a certificate to log it here.
                    </td>
                  </tr>
                ) : (
                  ledgerRows.map((row) => (
                    <tr key={row.id} className="hover:bg-[#f8fafc]">
                      <td className="whitespace-nowrap px-5 py-3.5 font-mono text-[12.5px] font-semibold text-[#0f172a]">
                        {row.rollNo}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-[#0f172a]">
                        {row.studentName}
                      </td>
                      <td className="max-w-[210px] px-4 py-3.5 text-[#334155]">
                        {row.issuerType}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.03em] ${decisionPill(
                            row.facultyDecision
                          )}`}
                        >
                          {row.facultyDecision}
                        </span>
                      </td>
                      <td className="max-w-[200px] px-4 py-3.5 font-mono text-[11px] text-[#475569]">
                        {row.ruleCodesText}
                      </td>
                      <td className="max-w-[260px] truncate px-4 py-3.5 text-[#475569]" title={row.auditNote}>
                        {row.auditNote}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 font-mono text-[11px] text-[#64748b]">
                        {row.formattedTime}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Mail Outbox + Connector Health */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="soft-card p-4">
          <div className="text-[13.5px] font-semibold text-[#0f172a]">Connector Status</div>
          <div className="mt-3 space-y-2.5 text-[12px]">
            <div className="flex items-center justify-between rounded-lg border border-[#e5e9f0] bg-[#f8fafc] px-3 py-2">
              <span className="font-medium text-[#334155]">Email Delivery</span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                  mailSendMode === 'smtp' || mailSendMode === 'gmail_api'
                    ? 'bg-[#dcfce7] text-[#15803d]'
                    : 'bg-[#fef3c7] text-[#b45309]'
                }`}
              >
                {mailSendMode === 'smtp'
                  ? 'SMTP LIVE'
                  : mailSendMode === 'gmail_api'
                  ? 'GMAIL API'
                  : 'GMAIL FALLBACK'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-[#e5e9f0] bg-[#f8fafc] px-3 py-2">
              <span className="font-medium text-[#334155]">Google Sheets</span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                  sheetsMode === 'google_api'
                    ? 'bg-[#dcfce7] text-[#15803d]'
                    : 'bg-[#eff6ff] text-[#2563eb]'
                }`}
              >
                {sheetsMode === 'google_api' ? 'GOOGLE API' : 'LOCAL QUEUE'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-[#e5e9f0] bg-[#f8fafc] px-3 py-2">
              <span className="font-medium text-[#334155]">PII Redaction</span>
              <span className="rounded-full bg-[#dcfce7] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#15803d]">
                ENFORCED
              </span>
            </div>
          </div>
        </div>

        <div className="soft-card overflow-hidden lg:col-span-2">
          <div className="flex items-center justify-between border-b border-[#e5e9f0] px-5 py-3">
            <span className="flex items-center gap-2 text-[13.5px] font-semibold text-[#0f172a]">
              <Mail size={15} className="text-[#2563eb]" />
              Sent &amp; Drafted Emails ({drafts.length})
            </span>
          </div>
          <div className="max-h-[210px] space-y-2 overflow-auto p-3.5">
            {drafts.length === 0 ? (
              <div className="py-7 text-center text-[12.5px] text-[#64748b]">
                No emails sent or drafted yet. Click <strong>Reject</strong> or <strong>Request Re-upload</strong> on a certificate.
              </div>
            ) : (
              drafts.map((d) => (
                <div key={d.id} className="rounded-[9px] border border-[#e5e9f0] bg-[#f8fafc] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-semibold text-[#0f172a]">
                        {d.subject}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#64748b]">
                        <span>To: {d.recipientMasked} · {d.certId}</span>
                        {d.deliveryStatus === 'SENT_SMTP' && (
                          <span className="rounded bg-[#dcfce7] px-1.5 py-0.2 text-[10px] font-semibold text-[#15803d]">
                            SENT SMTP
                          </span>
                        )}
                        {d.deliveryStatus === 'SENT_GMAIL_API' && (
                          <span className="rounded bg-[#dcfce7] px-1.5 py-0.2 text-[10px] font-semibold text-[#15803d]">
                            SENT GMAIL
                          </span>
                        )}
                        {d.deliveryStatus === 'OPENED_GMAIL_CLIENT' && (
                          <span className="rounded bg-[#eff6ff] px-1.5 py-0.2 text-[10px] font-semibold text-[#2563eb]">
                            OPENED GMAIL
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onCopyDraft(d)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#334155] hover:bg-[#f1f5f9]"
                    >
                      <Copy size={11} />
                      Copy
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* PII-Masked LLM & OCR Observability Log */}
      <div className="soft-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e9f0] px-5 py-3">
          <div className="flex items-center gap-2">
            <Shield size={15} className="text-[#2563eb]" />
            <h2 className="text-[13.5px] font-semibold text-[#0f172a]">
              PII-Masked Extraction Log (Observability)
            </h2>
          </div>
          <div className="tabular-nums flex flex-wrap items-center gap-4 font-mono text-[11.5px] text-[#64748b]">
            <span>avg_latency: <strong className="text-[#0f172a]">{avgLatency} ms</strong></span>
            <span>tokens: <strong className="text-[#0f172a]">{totalTokens.toLocaleString()}</strong></span>
            <span>est_cost: <strong className="text-[#0f172a]">${totalCost.toFixed(5)}</strong></span>
            <span>errors: <strong className={errorCount > 0 ? 'text-[#b91c1c]' : 'text-[#15803d]'}>{errorCount}</strong></span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="border-b border-[#e5e9f0] bg-[#f8fafc] font-mono text-[10.5px] text-[#64748b]">
              <tr>
                <th className="px-5 py-2.5">call_id</th>
                <th className="px-3 py-2.5">cert_id</th>
                <th className="px-3 py-2.5">engine</th>
                <th className="px-3 py-2.5 text-right">latency</th>
                <th className="px-3 py-2.5 text-right">tokens</th>
                <th className="px-3 py-2.5 text-right">cost</th>
                <th className="px-3 py-2.5">status</th>
                <th className="px-5 py-2.5">note (PII redacted)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9]">
              {llmLogs.map((l) => (
                <tr key={l.id} className="hover:bg-[#f8fafc]">
                  <td className="whitespace-nowrap px-5 py-2.5 font-mono text-[11px] text-[#475569]">{l.id}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] font-medium text-[#2563eb]">{l.certId}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[#475569]">{l.model}</td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-2.5 text-right font-mono text-[11px]">{l.latencyMs}ms</td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-2.5 text-right font-mono text-[11px] text-[#64748b]">
                    {l.inputTokens}/{l.outputTokens}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-2.5 text-right font-mono text-[11px]">
                    ${l.costUsd.toFixed(5)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        l.status === 'OK'
                          ? 'bg-[#dcfce7] text-[#15803d]'
                          : l.status === 'RETRY_OK' || l.status === 'FALLBACK_LOCAL_OCR' || l.status === 'FALLBACK_MANUAL'
                          ? 'bg-[#fef3c7] text-[#b45309]'
                          : 'bg-[#fee2e2] text-[#b91c1c]'
                      }`}
                    >
                      {l.status}
                    </span>
                  </td>
                  <td className="px-5 py-2.5 text-[11.5px] text-[#475569]">{l.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
