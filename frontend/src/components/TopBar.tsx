import { Bell, Search, Upload } from 'lucide-react';
import type { RouteKey } from '../types';

interface TopBarProps {
  route: RouteKey;
  activeCertId?: string;
  pendingCount: number;
  backendConnected: boolean;
  onOpenSearch: () => void;
  onOpenNotifications: () => void;
  onImportBatch: () => void;
}

const ROUTE_TITLES: Record<RouteKey, string> = {
  overview: 'CERTIVERIFY DASHBOARD',
  review: 'HUMAN-IN-THE-LOOP APPROVAL UI',
  queue: 'CERTIFICATE REVIEW QUEUE',
  evals: 'PHASE 1 EVALUATION SUITE',
  rules: 'POLICY RULES & GUARDRAILS',
  logs: 'MAIL OUTBOX, SHEETS & LOGS',
};

export function TopBar({
  route,
  activeCertId,
  pendingCount,
  backendConnected,
  onOpenSearch,
  onOpenNotifications,
  onImportBatch,
}: TopBarProps) {
  return (
    <header className="flex h-[60px] shrink-0 items-center justify-between border-b border-[#e5e9f0] bg-white px-6">
      <div className="flex min-w-0 items-center gap-3">
        <h2 className="truncate text-[14px] font-semibold tracking-[0.04em] text-[#0f172a]">
          {ROUTE_TITLES[route]}
        </h2>
        {route === 'review' && activeCertId && (
          <span className="rounded-md border border-[#e5e9f0] bg-[#f8fafc] px-2 py-0.5 font-mono text-[11.5px] font-medium text-[#2563eb]">
            {activeCertId}
          </span>
        )}
        <span
          className={`hidden items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium sm:inline-flex ${
            backendConnected
              ? 'border border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]'
              : 'border border-[#fde68a] bg-[#fffbeb] text-[#b45309]'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              backendConnected ? 'bg-[#22c55e]' : 'bg-[#f59e0b]'
            }`}
          />
          {backendConnected ? 'Live API' : 'Local Mode'}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onOpenSearch}
          className="hidden h-[36px] w-[210px] items-center justify-between rounded-[9px] border border-[#e5e9f0] bg-[#f8fafc] px-3 text-[12.5px] text-[#64748b] transition-colors hover:border-[#cbd5e1] hover:bg-white md:flex"
        >
          <span className="flex items-center gap-2">
            <Search size={14} />
            <span>Search...</span>
          </span>
          <kbd className="rounded border border-[#e2e8f0] bg-white px-1.5 py-0.2 font-mono text-[10px] text-[#64748b]">
            Ctrl K
          </kbd>
        </button>

        <button
          type="button"
          onClick={onImportBatch}
          className="inline-flex h-[36px] items-center gap-1.5 rounded-[9px] bg-[#2563eb] px-3.5 text-[12.5px] font-semibold text-white shadow-[0_1px_2px_rgba(37,99,235,0.28)] transition-colors hover:bg-[#1d4ed8]"
        >
          <Upload size={14} strokeWidth={2.2} />
          <span>Upload Certificate</span>
        </button>

        <button
          type="button"
          onClick={onOpenNotifications}
          title={`${pendingCount} pending review`}
          className="relative flex h-[36px] w-[36px] items-center justify-center rounded-[9px] border border-[#e5e9f0] bg-white text-[#475569] hover:bg-[#f8fafc]"
        >
          <Bell size={16} />
          {pendingCount > 0 && (
            <span className="tabular-nums absolute -right-1 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#ef4444] px-1 text-[9.5px] font-bold text-white ring-2 ring-white">
              {pendingCount > 99 ? '99+' : pendingCount}
            </span>
          )}
        </button>

        <div
          title="Dr. S. Padmaja · Faculty Coordinator"
          className="flex h-[36px] w-[36px] items-center justify-center rounded-full border border-[#bfdbfe] bg-[#eff6ff] text-[12px] font-bold text-[#2563eb]"
        >
          SP
        </div>
      </div>
    </header>
  );
}
