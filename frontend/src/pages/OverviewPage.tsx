import { ArrowRight, CheckCircle2, Clock, FileCheck2, MailWarning } from 'lucide-react';
import type {
  CertificateRecord,
  EvaluationResult,
  GmailDraftItem,
  PolicyRules,
  RouteKey,
  SheetSyncRow,
} from '../types';
import type { EvalSummary } from '../engine/evalRunner';
import { VerdictBadge } from '../components/StatusBadge';

interface OverviewPageProps {
  records: CertificateRecord[];
  evaluations: Map<string, EvaluationResult>;
  evalSummary: EvalSummary;
  rules: PolicyRules;
  sheetRows: SheetSyncRow[];
  drafts: GmailDraftItem[];
  onNavigate: (r: RouteKey) => void;
  onInspectCert: (id: string) => void;
}

/**
 * Clean, modern Overview Dashboard (Week 1 / Week 2 gate checklists removed per user request).
 */
export function OverviewPage({
  records,
  evaluations,
  evalSummary,
  rules,
  sheetRows,
  drafts,
  onNavigate,
  onInspectCert,
}: OverviewPageProps) {
  const total = records.length;
  const passCount = records.filter((r) => evaluations.get(r.id)?.verdict === 'PASS_CANDIDATE').length;
  const pendingFlagged = records.filter(
    (r) => r.decision === 'PENDING' && evaluations.get(r.id)?.verdict !== 'PASS_CANDIDATE'
  );
  const decidedCount = records.filter((r) => r.decision !== 'PENDING').length;

  const byType = (['internship', 'mooc', 'certification', 'workshop', 'hackathon'] as const)
    .map((t) => {
      const subset = records.filter((r) => r.extracted.cert_type === t);
      const flagged = subset.filter((r) => evaluations.get(r.id)?.verdict !== 'PASS_CANDIDATE').length;
      return { type: t, count: subset.length, flagged };
    })
    .filter((row) => row.count > 0);

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0f172a]">
            Verification Overview
          </h1>
          <p className="mt-0.5 text-[13px] text-[#64748b]">
            {total} total records · policy <span className="font-mono text-[#2563eb]">v{rules.version}</span> · {evalSummary.datasetSize} frozen eval cases
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('review')}
          className="inline-flex h-[38px] items-center gap-1.5 rounded-[9px] bg-[#2563eb] px-4 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(37,99,235,0.28)] hover:bg-[#1d4ed8]"
        >
          Open Approval Workbench
          <ArrowRight size={14} />
        </button>
      </div>

      {/* Modern Interactive KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Total Certificates',
            value: total,
            sub: `${decidedCount} reviewed · ${total - decidedCount} pending`,
            icon: FileCheck2,
            tint: 'bg-[#eff6ff] text-[#2563eb]',
            target: 'queue' as RouteKey,
          },
          {
            label: 'Needs Attention',
            value: pendingFlagged.length,
            sub: `${passCount} compliant candidates`,
            icon: Clock,
            tint: 'bg-[#fffbeb] text-[#d97706]',
            target: 'queue' as RouteKey,
          },
          {
            label: 'Model Verdict Match',
            value: `${evalSummary.v2VerdictAccuracy}%`,
            sub: `vs ${evalSummary.v1VerdictAccuracy}% regex baseline`,
            icon: CheckCircle2,
            tint: 'bg-[#f0fdf4] text-[#16a34a]',
            target: 'evals' as RouteKey,
          },
          {
            label: 'Emails & Sheet Rows',
            value: drafts.length + sheetRows.length,
            sub: `${drafts.length} mails · ${sheetRows.length} sheet ${sheetRows.length === 1 ? 'row' : 'rows'}`,
            icon: MailWarning,
            tint: 'bg-[#fef2f2] text-[#ef4444]',
            target: 'logs' as RouteKey,
          },
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => onNavigate(kpi.target)}
            className="soft-card cursor-pointer p-4 text-left transition-all hover:-translate-y-[1px] hover:border-[#bfdbfe] hover:shadow-[0_6px_18px_rgba(37,99,235,0.08)]"
          >
            <div className="flex items-start justify-between">
              <div className="text-[12px] font-medium text-[#64748b]">{kpi.label}</div>
              <div className={`flex h-9 w-9 items-center justify-center rounded-[9px] ${kpi.tint}`}>
                <kpi.icon size={17} />
              </div>
            </div>
            <div className="tabular-nums mt-2 text-[28px] font-bold leading-none tracking-[-0.025em] text-[#0f172a]">
              {kpi.value}
            </div>
            <div className="mt-2 text-[11.5px] text-[#64748b]">{kpi.sub}</div>
          </button>
        ))}
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="soft-card overflow-hidden lg:col-span-2">
          <div className="flex items-center justify-between border-b border-[#e5e9f0] px-5 py-3.5">
            <h2 className="text-[14px] font-semibold text-[#0f172a]">
              Priority Verification Queue
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('queue')}
              className="text-[12.5px] font-medium text-[#2563eb] hover:underline"
            >
              View full queue
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#e5e9f0] bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748b]">
                <tr>
                  <th className="px-5 py-2.5">Certificate</th>
                  <th className="px-3 py-2.5">Student</th>
                  <th className="px-3 py-2.5">Issuer</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {pendingFlagged.slice(0, 7).map((rec) => {
                  const ev = evaluations.get(rec.id)!;
                  return (
                    <tr key={rec.id} className="hover:bg-[#f8fafc]">
                      <td className="whitespace-nowrap px-5 py-3 font-mono text-[12px] font-medium text-[#2563eb]">
                        {rec.id}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-[#0f172a]">
                          {rec.extracted.student_name || '—'}
                        </div>
                        <div className="font-mono text-[11px] text-[#94a3b8]">
                          {rec.extracted.roll_no || 'external'}
                        </div>
                      </td>
                      <td className="max-w-[180px] truncate px-3 py-3 text-[#475569]">
                        {rec.extracted.issuer || '—'}
                      </td>
                      <td className="px-3 py-3">
                        <VerdictBadge verdict={ev.verdict} />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectCert(rec.id)}
                          className="rounded-lg border border-[#e2e8f0] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#2563eb] hover:bg-[#eff6ff]"
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="soft-card p-5">
          <h2 className="text-[14px] font-semibold text-[#0f172a]">By Certificate Type</h2>
          <p className="mt-0.5 text-[12px] text-[#64748b]">Volume &amp; flagged share</p>
          <div className="mt-5 space-y-4">
            {byType.map((row) => {
              const pct = Math.round((row.count / Math.max(1, total)) * 100);
              return (
                <div key={row.type}>
                  <div className="flex items-center justify-between text-[12.5px]">
                    <span className="font-medium capitalize text-[#0f172a]">{row.type}</span>
                    <span className="tabular-nums font-mono text-[11.5px] text-[#64748b]">
                      {row.count} · {row.flagged} flagged
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#f1f5f9]">
                    <div
                      className="h-full rounded-full bg-[#2563eb]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
