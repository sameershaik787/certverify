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
  backendConnected: boolean;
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
 * Slim modern icon-rail navigation inspired by crisp enterprise approval consoles.
 */
export function Sidebar({
  route,
  onNavigate,
  pendingCount,
  draftCount,
  backendConnected,
  onResetDemo,
  onSignOut,
}: SidebarProps) {
  const items: { key: RouteKey; label: string; Icon: typeof Home; dot?: number }[] = [
    { key: 'overview', label: 'Overview', Icon: Home },
    { key: 'review', label: 'Approval Inspector', Icon: LayoutGrid, dot: pendingCount > 0 ? pendingCount : undefined },
    { key: 'queue', label: 'Review Queue', Icon: Table2 },
    { key: 'evals', label: 'Evaluation Suite', Icon: FlaskConical },
    { key: 'rules', label: 'Policy Rules', Icon: SlidersHorizontal },
    { key: 'logs', label: 'Mail & Logs', Icon: Mail, dot: draftCount > 0 ? draftCount : undefined },
  ];

  return (
    <aside className="flex h-full w-[68px] shrink-0 flex-col items-center justify-between border-r border-[#e5e9f0] bg-white py-3.5">
      <div className="flex flex-col items-center gap-5">
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          title="CertiVerify — Overview"
          className="transition-transform hover:scale-105"
        >
          <BrandMark size={32} />
        </button>

        <nav className="flex flex-col items-center gap-1.5" aria-label="Primary navigation">
          {items.map(({ key, label, Icon, dot }) => {
            const active = route === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(key)}
                title={label}
                aria-label={label}
                className={`relative flex h-11 w-11 items-center justify-center rounded-[10px] transition-all ${
                  active
                    ? 'bg-[#eff6ff] text-[#2563eb] shadow-[inset_0_0_0_1px_#bfdbfe]'
                    : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                }`}
              >
                <Icon size={19} strokeWidth={active ? 2.2 : 1.8} />
                {dot !== undefined && (
                  <span
                    className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-white ${
                      key === 'review' ? 'bg-[#f59e0b]' : 'bg-[#2563eb]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-col items-center gap-2">
        <div
          title={backendConnected ? 'FastAPI Backend Connected' : 'Local Browser Sandbox'}
          className={`h-2.5 w-2.5 rounded-full ring-4 ${
            backendConnected
              ? 'bg-[#22c55e] ring-[#dcfce7]'
              : 'bg-[#f59e0b] ring-[#fef3c7]'
          }`}
        />
        <button
          type="button"
          onClick={onResetDemo}
          title="Reset demo data"
          aria-label="Reset demo data"
          className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
        >
          <RotateCcw size={16} />
        </button>
        <button
          type="button"
          onClick={onSignOut}
          title="Sign out"
          aria-label="Sign out"
          className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[#64748b] hover:bg-[#fef2f2] hover:text-[#ef4444]"
        >
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  );
}
