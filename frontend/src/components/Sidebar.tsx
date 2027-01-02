import {
  FlaskConical,
  Home,
  LayoutGrid,
  LogOut,
  Mail,
  RotateCcw,
  SlidersHorizontal,
  Table2,
} from 'lucide-react';
import type { RouteKey } from '../types';

interface SidebarProps {
  route: RouteKey;
  onNavigate: (r: RouteKey) => void;
  pendingCount: number;
  flaggedCount: number;
  draftCount: number;
  evalCount: number;
  policyVersion: string;
  onResetDemo: () => void;
  onSignOut: () => void;
}

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#2563eb" />
      <path
        d="M9.5 16.3L13.8 20.6L22.5 11.4"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Clean slim icon-rail sidebar with crisp left active indicator bar.
 */
export function Sidebar({
  route,
  onNavigate,
  pendingCount,
  draftCount,
  onResetDemo,
  onSignOut,
}: SidebarProps) {
  const items: { key: RouteKey; label: string; Icon: typeof Home; dot?: number }[] = [
    { key: 'overview', label: 'Overview', Icon: Home },
    { key: 'review', label: 'Approval Workbench', Icon: LayoutGrid, dot: pendingCount > 0 ? pendingCount : undefined },
    { key: 'queue', label: 'Review Queue', Icon: Table2 },
    { key: 'evals', label: 'Evaluation Suite', Icon: FlaskConical },
    { key: 'rules', label: 'Policy Rules', Icon: SlidersHorizontal },
    { key: 'logs', label: 'Mail & Logs', Icon: Mail, dot: draftCount > 0 ? draftCount : undefined },
  ];

  return (
    <aside className="flex h-full w-[70px] shrink-0 flex-col items-center justify-between border-r border-[#e8ecf2] bg-white py-4">
      <div className="flex w-full flex-col items-center gap-6">
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          title="CertiVerify — Dashboard"
          className="transition-transform hover:scale-105"
        >
          <BrandMark size={34} />
        </button>

        <nav className="flex w-full flex-col items-center gap-1.5" aria-label="Primary navigation">
          {items.map(({ key, label, Icon, dot }) => {
            const active = route === key;
            return (
              <div key={key} className="relative flex w-full justify-center">
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2563eb]"
                  />
                )}
                <button
                  type="button"
                  onClick={() => onNavigate(key)}
                  title={label}
                  aria-label={label}
                  className={`relative flex h-11 w-11 items-center justify-center rounded-[11px] transition-all ${
                    active
                      ? 'bg-[#eff6ff] text-[#2563eb]'
                      : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                  }`}
                >
                  <Icon size={19} strokeWidth={active ? 2.2 : 1.75} />
                  {dot !== undefined && (
                    <span
                      className={`absolute right-2 top-2 h-2 w-2 rounded-full ring-2 ring-white ${
                        key === 'review' ? 'bg-[#f59e0b]' : 'bg-[#2563eb]'
                      }`}
                    />
                  )}
                </button>
              </div>
            );
          })}
        </nav>
      </div>

      <div className="flex w-full flex-col items-center gap-1.5">
        <div className="mb-1.5 h-[1px] w-8 bg-[#e8ecf2]" />
        <button
          type="button"
          onClick={onResetDemo}
          title="Reset demo data"
          aria-label="Reset demo data"
          className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
        >
          <RotateCcw size={17} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          onClick={onSignOut}
          title="Sign out"
          aria-label="Sign out"
          className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[#64748b] transition-colors hover:bg-[#fef2f2] hover:text-[#ef4444]"
        >
          <LogOut size={17} strokeWidth={1.8} />
        </button>
      </div>
    </aside>
  );
}
