import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, FileText, Search } from 'lucide-react';
import type { CertificateRecord, RouteKey } from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  records: CertificateRecord[];
  onSelectCert: (id: string) => void;
  onNavigate: (r: RouteKey) => void;
}

const PAGES: { key: RouteKey; label: string; section: string }[] = [
  { key: 'overview', label: 'Overview & Build Gates', section: 'Workspace' },
  { key: 'evals', label: 'Batches & Evaluation Suite', section: 'Phase 1' },
  { key: 'queue', label: 'Verification Review Queue', section: 'Phase 2' },
  { key: 'rules', label: 'Department Policy Rules', section: 'Phase 2' },
  { key: 'logs', label: 'Integrations, Drafts & LLM Logs', section: 'Phase 2' },
];

export function CommandPalette({
  open,
  onClose,
  records,
  onSelectCert,
  onNavigate,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const filteredPages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PAGES;
    return PAGES.filter(
      (p) => p.label.toLowerCase().includes(q) || p.section.toLowerCase().includes(q)
    );
  }, [query]);

  const filteredCerts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q
      ? records.slice(0, 6)
      : records.filter(
          (r) =>
            r.id.toLowerCase().includes(q) ||
            r.extracted.student_name.toLowerCase().includes(q) ||
            r.extracted.roll_no.toLowerCase().includes(q) ||
            r.extracted.issuer.toLowerCase().includes(q) ||
            r.fileName.toLowerCase().includes(q)
        );
    return list.slice(0, 8);
  }, [query, records]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#111827]/35 pt-[12vh] backdrop-blur-[1px]"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-[540px] overflow-hidden rounded-[8px] border border-[#cdd2da] bg-white shadow-[0_20px_50px_rgba(17,24,39,0.2)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[#e2e5ea] px-3.5 py-2.5">
          <Search size={15} className="text-[#6b7280]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to certificate ID, student name, issuer, or page..."
            className="w-full bg-transparent text-[13.5px] text-[#111827] placeholder-[#9ca3af] focus:outline-none"
          />
          <kbd className="rounded-[3px] border border-[#e2e5ea] bg-[#f8f9fa] px-1.5 py-0.5 font-mono text-[10px] text-[#6b7280]">
            Esc
          </kbd>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-2">
          {filteredPages.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#6b7280]">
                Pages
              </div>
              {filteredPages.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    onNavigate(p.key);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-[5px] px-2.5 py-1.5 text-left text-[13px] text-[#111827] hover:bg-[#f3f4f6]"
                >
                  <span className="flex items-center gap-2">
                    <ArrowRight size={13} className="text-[#6b7280]" />
                    <span>{p.label}</span>
                  </span>
                  <span className="text-[11px] text-[#6b7280]">{p.section}</span>
                </button>
              ))}
            </div>
          )}

          <div>
            <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#6b7280]">
              Certificates ({filteredCerts.length})
            </div>
            {filteredCerts.length === 0 ? (
              <div className="px-2.5 py-4 text-center text-[12.5px] text-[#6b7280]">
                No matching synthetic certificates.
              </div>
            ) : (
              filteredCerts.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onSelectCert(c.id);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-[5px] px-2.5 py-1.5 text-left hover:bg-[#f3f4f6]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FileText size={13} className="shrink-0 text-[#6b7280]" />
                    <span className="font-mono text-[11.5px] font-medium text-[#1b365d]">{c.id}</span>
                    <span className="truncate text-[12.5px] text-[#111827]">
                      {c.extracted.student_name}
                    </span>
                  </span>
                  <span className="ml-2 shrink-0 truncate text-[11px] text-[#6b7280]">
                    {c.extracted.issuer}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
