import { Bell, LogIn, Search, Upload } from 'lucide-react';
import type { RouteKey } from '../types';

interface TopBarProps {
  route: RouteKey;
  activeCertId?: string;
  pendingCount: number;
  onOpenSearch: () => void;
  onOpenNotifications: () => void;
  onImportBatch: () => void;
  onOpenAuth: () => void;
}

const ROUTE_TITLES: Record<RouteKey, string> = {
  overview: 'Dashboard',
  review: 'Approval Workbench',
  queue: 'Review Queue',
  evals: 'Evaluation Suite',
  rules: 'Policy Rules',
  logs: 'Mail & Logs',
};

export function TopBar({
  route,
  activeCertId,
  pendingCount,
  onOpenSearch,
  onOpenNotifications,
  onImportBatch,
  onOpenAuth,
}: TopBarProps) {
  return (
    <header className="flex h-[64px] shrink-0 items-center justify-between border-b border-[#e8ecf2] bg-white/95 px-6 backdrop-blur-sm">
      {/* Left: Minimal crisp page title */}
      <div className="flex min-w-0 items-center gap-3">
        <h1 className="font-display truncate text-[17px] font-bold tracking-[-0.02em] text-[#0f172a]">
          {ROUTE_TITLES[route]}
        </h1>
        {route === 'review' && activeCertId && (
          <span className="rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#2563eb]">
            {activeCertId}
          </span>
        )}
      </div>

      {/* Right: Clean, balanced action bar */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenSearch}
          className="hidden h-[38px] w-[220px] items-center justify-between rounded-[10px] border border-[#e5e9f0] bg-[#f8fafc] px-3 text-[12.5px] text-[#64748b] transition-all hover:border-[#cbd5e1] hover:bg-white md:flex"
        >
          <span className="flex items-center gap-2">
            <Search size={14} className="text-[#94a3b8]" />
            <span>Search certificates...</span>
          </span>
          <kbd className="rounded-[5px] border border-[#e2e8f0] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#64748b]">
            Ctrl K
          </kbd>
        </button>

        <button
          type="button"
          onClick={onOpenNotifications}
          title={`${pendingCount} pending review`}
          aria-label="Pending notifications"
          className="relative flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-[#e5e9f0] bg-white text-[#475569] transition-colors hover:border-[#cbd5e1] hover:bg-[#f8fafc] hover:text-[#0f172a]"
        >
          <Bell size={16} strokeWidth={1.9} />
          {pendingCount > 0 && (
            <span className="tabular-nums absolute -right-1 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#ef4444] px-1 text-[9.5px] font-bold text-white ring-2 ring-white">
              {pendingCount > 99 ? '99+' : pendingCount}
            </span>
          )}
        </button>

        <div className="mx-0.5 hidden h-5 w-[1px] bg-[#e5e9f0] sm:block" />

        <button
          type="button"
          onClick={onImportBatch}
          className="inline-flex h-[38px] items-center gap-1.5 rounded-[10px] bg-[#2563eb] px-4 text-[12.5px] font-semibold text-white shadow-[0_1px_2px_rgba(37,99,235,0.28)] transition-all hover:bg-[#1d4ed8]"
        >
          <Upload size={14} strokeWidth={2.2} />
          <span>Upload</span>
        </button>

        <button
          type="button"
          onClick={onOpenAuth}
          title="Login / Sign up / Switch account"
          className="inline-flex h-[38px] items-center gap-1.5 rounded-[10px] border border-[#e2e8f0] bg-white px-3.5 text-[12.5px] font-semibold text-[#334155] transition-all hover:border-[#2563eb]/40 hover:bg-[#eff6ff] hover:text-[#2563eb]"
        >
          <LogIn size={14} strokeWidth={2} />
          <span className="hidden sm:inline">Login / Sign up</span>
        </button>
      </div>
    </header>
  );
}
