import { useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import type { CertificateRecord, EvaluationResult, Verdict } from '../types';
import { CertTypeLabel, DecisionBadge, VerdictBadge } from '../components/StatusBadge';

interface QueuePageProps {
  records: CertificateRecord[];
  evaluations: Map<string, EvaluationResult>;
  onInspectCert: (id: string) => void;
}

type FilterTab = 'ALL' | 'PENDING' | 'NEEDS_REVIEW' | 'DEFICIENCY_FLAGGED' | 'PASS_CANDIDATE' | 'DECIDED';

export function QueuePage({ records, evaluations, onInspectCert }: QueuePageProps) {
  const [tab, setTab] = useState<FilterTab>('ALL');
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  const counts = useMemo(() => {
    const c = { ALL: records.length, PENDING: 0, NEEDS_REVIEW: 0, DEFICIENCY_FLAGGED: 0, PASS_CANDIDATE: 0, DECIDED: 0 };
    for (const r of records) {
      if (r.decision === 'PENDING') c.PENDING += 1;
      else c.DECIDED += 1;
      const v = evaluations.get(r.id)?.verdict;
      if (v) c[v] += 1;
    }
    return c;
  }, [records, evaluations]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((r) => {
      const ev = evaluations.get(r.id);
      if (tab === 'PENDING' && r.decision !== 'PENDING') return false;
      if (tab === 'DECIDED' && r.decision === 'PENDING') return false;
      if (
        (tab === 'NEEDS_REVIEW' || tab === 'DEFICIENCY_FLAGGED' || tab === 'PASS_CANDIDATE') &&
        ev?.verdict !== (tab as Verdict)
      ) {
        return false;
      }
      if (typeFilter !== 'ALL' && r.extracted.cert_type !== typeFilter) return false;
      if (q) {
        const hay = `${r.id} ${r.extracted.student_name} ${r.extracted.roll_no} ${r.extracted.issuer} ${r.fileName} ${ev?.checks.map((x) => x.code).join(' ') ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, evaluations, tab, typeFilter, query]);

  const tabs: { id: FilterTab; label: string; count: number }[] = [
    { id: 'ALL', label: 'All', count: counts.ALL },
    { id: 'PENDING', label: 'Pending', count: counts.PENDING },
    { id: 'DEFICIENCY_FLAGGED', label: 'Deficiency', count: counts.DEFICIENCY_FLAGGED },
    { id: 'NEEDS_REVIEW', label: 'Needs review', count: counts.NEEDS_REVIEW },
    { id: 'PASS_CANDIDATE', label: 'Pass candidate', count: counts.PASS_CANDIDATE },
    { id: 'DECIDED', label: 'Reviewed', count: counts.DECIDED },
  ];

  return (
    <div className="mx-auto max-w-[1260px] space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[#111827]">
            Verification Review Queue
          </h1>
          <p className="mt-0.5 text-[13px] text-[#6b7280]">
            Click any row to open the side-by-side inspector. Use{' '}
            <kbd className="rounded-[3px] border border-[#d1d5db] bg-white px-1 font-mono text-[10.5px]">J</kbd> /{' '}
            <kbd className="rounded-[3px] border border-[#d1d5db] bg-white px-1 font-mono text-[10.5px]">K</kbd> inside the inspector to move between submissions.
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-[8px] border border-[#e2e5ea] bg-white">
        {/* Filter tabs & controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e5ea] px-3 pt-2">
          <div className="flex flex-wrap items-center gap-1">
            {tabs.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-1.5 border-b-2 px-2.5 pb-2.5 pt-1.5 text-[12.5px] font-medium transition-colors ${
                    active
                      ? 'border-[#2563eb] text-[#2563eb]'
                      : 'border-transparent text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  <span>{t.label}</span>
                  <span
                    className={`tabular-nums rounded-[3px] px-1.5 py-0.2 font-mono text-[10.5px] ${
                      active ? 'bg-[#eef2f7] text-[#1b365d]' : 'bg-[#f0f2f5] text-[#6b7280]'
                    }`}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mb-2 flex items-center gap-2">
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6b7280]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by ID, name, flag..."
                className="h-[30px] w-[205px] rounded-[5px] border border-[#cdd2da] bg-white pl-7 pr-2.5 text-[12px] text-[#111827] placeholder-[#9ca3af]"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="h-[30px] rounded-[5px] border border-[#cdd2da] bg-white px-2 text-[12px] text-[#374151]"
            >
              <option value="ALL">All types</option>
              <option value="certification">Certification</option>
              <option value="internship">Internship</option>
              <option value="mooc">MOOC / NPTEL</option>
              <option value="workshop">Workshop</option>
              <option value="hackathon">Hackathon</option>
            </select>
          </div>
        </div>

        {/* Operational table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[#e2e5ea] bg-[#f8f9fa] text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#6b7280]">
              <tr>
                <th className="px-4 py-2.5">Cert ID</th>
                <th className="px-3 py-2.5">Student &amp; Roll</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Issuer</th>
                <th className="px-3 py-2.5">Rule Verdict</th>
                <th className="px-3 py-2.5">Conf.</th>
                <th className="px-3 py-2.5">Faculty Status</th>
                <th className="px-4 py-2.5 text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0f3]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[#6b7280]">
                    No certificates match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => {
                  const ev = evaluations.get(rec.id)!;
                  const confPct = Math.round(rec.extracted.confidence * 100);
                  const confColor = confPct >= 85 ? 'bg-[#059669]' : confPct >= 75 ? 'bg-[#d97706]' : 'bg-[#e11d48]';
                  const issueCount = ev.checks.filter((c) => c.status !== 'pass').length;

                  return (
                    <tr
                      key={rec.id}
                      onClick={() => onInspectCert(rec.id)}
                      className="cursor-pointer transition-colors hover:bg-[#f8f9fa]"
                    >
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11.5px] font-medium text-[#1b365d]">{rec.id}</span>
                          {rec.reuploadOfId && (
                            <span className="rounded bg-[#eff6ff] px-1.5 py-0.2 text-[9.5px] font-semibold text-[#2563eb]">
                              Resubmitted
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-[#9ca3af]">{rec.batchId}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-[#111827]">{rec.extracted.student_name}</div>
                        <div className="font-mono text-[11px] text-[#6b7280]">
                          {rec.extracted.roll_no || 'external'}
                          {rec.ownerEmail ? ` · ${rec.ownerEmail}` : ''}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <CertTypeLabel type={rec.extracted.cert_type} />
                      </td>
                      <td className="max-w-[190px] truncate px-3 py-2.5 text-[#374151]">
                        {rec.extracted.issuer}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <VerdictBadge verdict={ev.verdict} />
                          {issueCount > 0 && (
                            <span className="font-mono text-[10.5px] text-[#6b7280]">
                              ({issueCount})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <div className="h-[5px] w-[42px] overflow-hidden rounded-[2px] bg-[#f0f2f5]">
                            <div className={`h-full ${confColor}`} style={{ width: `${confPct}%` }} />
                          </div>
                          <span className="tabular-nums font-mono text-[11px] text-[#4b5563]">
                            {confPct}%
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <DecisionBadge decision={rec.decision} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <ArrowRight size={14} className="inline text-[#9ca3af]" />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
