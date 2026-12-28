import type { FacultyDecision, Verdict } from '../types';

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  if (verdict === 'PASS_CANDIDATE') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#bbf7d0] bg-[#f0fdf4] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803d]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
        Compliant
      </span>
    );
  }
  if (verdict === 'NEEDS_REVIEW') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fde68a] bg-[#fffbeb] px-2.5 py-0.5 text-[11px] font-semibold text-[#b45309]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#f59e0b]" />
        Needs Review
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fecaca] bg-[#fef2f2] px-2.5 py-0.5 text-[11px] font-semibold text-[#b91c1c]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#ef4444]" />
      Action Needed
    </span>
  );
}

export function DecisionBadge({ decision }: { decision: FacultyDecision }) {
  switch (decision) {
    case 'APPROVED':
      return (
        <span className="inline-flex items-center rounded-full border border-[#bbf7d0] bg-[#f0fdf4] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803d]">
          Approved
        </span>
      );
    case 'REUPLOAD_REQUESTED':
      return (
        <span className="inline-flex items-center rounded-full border border-[#fde68a] bg-[#fffbeb] px-2.5 py-0.5 text-[11px] font-semibold text-[#b45309]">
          Re-upload Sent
        </span>
      );
    case 'REJECTED':
      return (
        <span className="inline-flex items-center rounded-full border border-[#fecaca] bg-[#fef2f2] px-2.5 py-0.5 text-[11px] font-semibold text-[#b91c1c]">
          Rejected
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-0.5 text-[11px] font-medium text-[#64748b]">
          Pending
        </span>
      );
  }
}

export function CertTypeLabel({ type }: { type: string }) {
  const labels: Record<string, string> = {
    internship: 'Internship',
    mooc: 'MOOC / NPTEL',
    workshop: 'Workshop',
    hackathon: 'Hackathon',
    certification: 'Certification',
  };
  return (
    <span className="inline-flex items-center rounded-md border border-[#e5e9f0] bg-[#f8fafc] px-2 py-0.5 text-[11px] font-medium text-[#334155]">
      {labels[type] ?? type}
    </span>
  );
}
