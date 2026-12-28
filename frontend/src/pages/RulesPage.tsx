import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FileUp, Plus, RotateCcw, Save, Search, Trash2, X } from 'lucide-react';
import type { PolicyDocumentInfo, PolicyRules, RagQueryResult } from '../types';
import { api } from '../api';

interface RulesPageProps {
  rules: PolicyRules;
  authToken?: string | null;
  backendConnected?: boolean;
  onSaveRules: (next: PolicyRules) => void;
  onResetRules: () => void;
}

export function RulesPage({
  rules,
  authToken,
  backendConnected,
  onSaveRules,
  onResetRules,
}: RulesPageProps) {
  const [draft, setDraft] = useState<PolicyRules>(rules);
  const [newIssuer, setNewIssuer] = useState('');
  const [issuerQuery, setIssuerQuery] = useState('');

  // Policy Handbook RAG state
  const policyFileRef = useRef<HTMLInputElement>(null);
  const [ragDocs, setRagDocs] = useState<PolicyDocumentInfo[]>([]);
  const [ragChunks, setRagChunks] = useState(0);
  const [ragEngine, setRagEngine] = useState('');
  const [ragQuestion, setRagQuestion] = useState('');
  const [ragResult, setRagResult] = useState<RagQueryResult | null>(null);
  const [ragBusy, setRagBusy] = useState(false);
  const [ragMsg, setRagMsg] = useState<string | null>(null);

  const loadRagDocs = async () => {
    if (!backendConnected || !authToken) return;
    try {
      const res = await api.ragListDocuments(authToken);
      setRagDocs(res.documents);
      setRagChunks(res.totalChunks);
      setRagEngine(res.engine);
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    loadRagDocs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendConnected, authToken]);

  const handlePolicyUpload = async (file: File | undefined) => {
    if (!file || !authToken) return;
    setRagBusy(true);
    setRagMsg(null);
    try {
      const res = await api.ragUploadPolicy(file, authToken);
      setRagMsg(res.message);
      await loadRagDocs();
    } catch (err) {
      setRagMsg(err instanceof Error ? err.message : 'Policy upload failed.');
    } finally {
      setRagBusy(false);
    }
  };

  const handlePolicyDelete = async (docId: string) => {
    if (!authToken) return;
    await api.ragDeletePolicy(docId, authToken);
    await loadRagDocs();
  };

  const handleAskPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ragQuestion.trim() || !authToken) return;
    setRagBusy(true);
    setRagMsg(null);
    try {
      const res = await api.ragQuery(ragQuestion.trim(), authToken, 4);
      setRagResult(res);
    } catch (err) {
      setRagMsg(err instanceof Error ? err.message : 'Query failed.');
    } finally {
      setRagBusy(false);
    }
  };

  const visibleIssuers = useMemo(() => {
    const q = issuerQuery.trim().toLowerCase();
    if (!q) return draft.approvedIssuers;
    return draft.approvedIssuers.filter((i) => i.toLowerCase().includes(q));
  }, [draft.approvedIssuers, issuerQuery]);

  const addIssuer = () => {
    const val = newIssuer.trim();
    if (!val || draft.approvedIssuers.some((i) => i.toLowerCase() === val.toLowerCase())) return;
    setDraft((prev) => ({ ...prev, approvedIssuers: [...prev.approvedIssuers, val] }));
    setNewIssuer('');
  };

  const removeIssuer = (issuer: string) => {
    setDraft((prev) => ({
      ...prev,
      approvedIssuers: prev.approvedIssuers.filter((i) => i !== issuer),
    }));
  };

  const handleSave = () => {
    const nextVer = (Number(draft.version) + 0.1).toFixed(1);
    onSaveRules({ ...draft, version: nextVer });
    setDraft((prev) => ({ ...prev, version: nextVer }));
  };

  return (
    <div className="mx-auto max-w-[1080px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0f172a]">
            Policy Rules &amp; Guardrails
          </h1>
          <p className="mt-0.5 text-[13px] text-[#64748b]">
            Saving immediately re-evaluates the approval queue and Phase 1 benchmark.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResetRules}
            className="inline-flex h-[36px] items-center gap-1.5 rounded-[9px] border border-[#e2e8f0] bg-white px-3 text-[12.5px] font-medium text-[#334155] hover:bg-[#f8fafc]"
          >
            <RotateCcw size={13} />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex h-[36px] items-center gap-1.5 rounded-[9px] bg-[#2563eb] px-4 text-[12.5px] font-semibold text-white shadow-[0_1px_2px_rgba(37,99,235,0.28)] hover:bg-[#1d4ed8]"
          >
            <Save size={13} />
            Save Policy (v{draft.version})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="soft-card p-5">
          <h2 className="border-b border-[#e5e9f0] pb-3 text-[14px] font-semibold text-[#0f172a]">
            Duration &amp; Academic Window
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-3.5">
            {[
              { label: 'Min Internship (weeks)', val: draft.minInternshipWeeks, key: 'minInternshipWeeks' as const },
              { label: 'Min MOOC / NPTEL (hours)', val: draft.minMoocHours, key: 'minMoocHours' as const },
              { label: 'Min Workshop (hours)', val: draft.minWorkshopHours, key: 'minWorkshopHours' as const },
              { label: 'Min Hackathon (hours)', val: draft.minHackathonHours, key: 'minHackathonHours' as const },
            ].map((item) => (
              <div key={item.key}>
                <label className="mb-1 block text-[12px] font-medium text-[#475569]">
                  {item.label}
                </label>
                <input
                  type="number"
                  min={1}
                  value={item.val}
                  onChange={(e) => setDraft({ ...draft, [item.key]: Number(e.target.value) })}
                  className="tabular-nums h-[36px] w-full rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-3 font-mono text-[13px] text-[#0f172a] focus:bg-white"
                />
              </div>
            ))}
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569]">
                AY Window Start
              </label>
              <input
                type="date"
                value={draft.windowStart}
                onChange={(e) => setDraft({ ...draft, windowStart: e.target.value })}
                className="h-[36px] w-full rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-2.5 font-mono text-[12px] text-[#0f172a] focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569]">
                AY Window End
              </label>
              <input
                type="date"
                value={draft.windowEnd}
                onChange={(e) => setDraft({ ...draft, windowEnd: e.target.value })}
                className="h-[36px] w-full rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-2.5 font-mono text-[12px] text-[#0f172a] focus:bg-white"
              />
            </div>
          </div>
        </div>

        {/* Modernized sliders & toggle switch (fixes Image 3!) */}
        <div className="soft-card p-5">
          <h2 className="border-b border-[#e5e9f0] pb-3 text-[14px] font-semibold text-[#0f172a]">
            Guardrails &amp; Matching Thresholds
          </h2>
          <div className="mt-4 space-y-5">
            <div>
              <div className="mb-2 flex items-center justify-between text-[12.5px]">
                <span className="font-medium text-[#334155]">Name exact-pass similarity</span>
                <span className="tabular-nums rounded-md bg-[#eff6ff] px-2 py-0.5 font-mono text-[11.5px] font-semibold text-[#2563eb]">
                  {Math.round(draft.fuzzyNamePassThreshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1}
                step={0.01}
                value={draft.fuzzyNamePassThreshold}
                onChange={(e) =>
                  setDraft({ ...draft, fuzzyNamePassThreshold: Number(e.target.value) })
                }
                className="modern-slider w-full"
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-[12.5px]">
                <span className="font-medium text-[#334155]">Confidence review threshold</span>
                <span className="tabular-nums rounded-md bg-[#eff6ff] px-2 py-0.5 font-mono text-[11.5px] font-semibold text-[#2563eb]">
                  {Math.round(draft.confidenceReviewThreshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={0.95}
                step={0.01}
                value={draft.confidenceReviewThreshold}
                onChange={(e) =>
                  setDraft({ ...draft, confidenceReviewThreshold: Number(e.target.value) })
                }
                className="modern-slider w-full"
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-[10px] border border-[#e5e9f0] bg-[#f8fafc] p-3.5">
              <div>
                <div className="text-[13px] font-semibold text-[#0f172a]">
                  Require authorized signature check
                </div>
                <div className="text-[11.5px] text-[#64748b]">
                  Routes unsigned certificates to Needs Review instead of Compliant.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={draft.requireSignature}
                onClick={() => setDraft({ ...draft, requireSignature: !draft.requireSignature })}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                  draft.requireSignature ? 'bg-[#2563eb]' : 'bg-[#cbd5e1]'
                }`}
              >
                <span
                  className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    draft.requireSignature ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="soft-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e9f0] pb-3">
          <h2 className="text-[14px] font-semibold text-[#0f172a]">
            Approved Issuer Whitelist ({draft.approvedIssuers.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
              <input
                value={issuerQuery}
                onChange={(e) => setIssuerQuery(e.target.value)}
                placeholder="Search whitelist..."
                className="h-[34px] w-[180px] rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] pl-7 pr-2.5 text-[12px] focus:bg-white"
              />
            </div>
            <input
              value={newIssuer}
              onChange={(e) => setNewIssuer(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addIssuer()}
              placeholder="Add issuer (e.g. ISRO IIRS)..."
              className="h-[34px] w-[200px] rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-3 text-[12.5px] focus:bg-white"
            />
            <button
              type="button"
              onClick={addIssuer}
              className="inline-flex h-[34px] items-center gap-1 rounded-[8px] bg-[#eff6ff] px-3 text-[12.5px] font-semibold text-[#2563eb] hover:bg-[#dbeafe]"
            >
              <Plus size={14} />
              Add
            </button>
          </div>
        </div>

        <div className="mt-3.5 flex max-h-[260px] flex-wrap gap-2 overflow-y-auto pr-1">
          {visibleIssuers.length === 0 ? (
            <span className="text-[12.5px] text-[#64748b]">No issuers match "{issuerQuery}".</span>
          ) : (
            visibleIssuers.map((issuer) => (
              <span
                key={issuer}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-3 py-1 text-[12px] font-medium text-[#334155]"
              >
                {issuer}
                <button
                  type="button"
                  onClick={() => removeIssuer(issuer)}
                  className="text-[#94a3b8] hover:text-[#ef4444]"
                  title={`Remove ${issuer}`}
                >
                  <X size={12} />
                </button>
              </span>
            ))
          )}
        </div>
      </div>

      {/* Policy Handbook RAG (Upload & Query PDFs) */}
      <div className="soft-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e9f0] pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-[#0f172a]">
              <BookOpen size={16} className="text-[#2563eb]" />
              Policy Handbook RAG (PDFs &amp; Markdown)
            </h2>
            <p className="mt-0.5 text-[12px] text-[#64748b]">
              Upload department policy PDFs to evaluate certificates with cited clauses ({ragChunks} indexed chunks
              {ragEngine ? ` · ${ragEngine}` : ''}).
            </p>
          </div>

          <div>
            <input
              ref={policyFileRef}
              type="file"
              accept=".pdf,.md,.txt"
              className="hidden"
              onChange={(e) => {
                handlePolicyUpload(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
            <button
              type="button"
              disabled={!backendConnected || ragBusy}
              onClick={() => policyFileRef.current?.click()}
              className="inline-flex h-[36px] items-center gap-1.5 rounded-[9px] bg-[#2563eb] px-3.5 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-45"
            >
              <FileUp size={14} />
              Upload Policy PDF
            </button>
          </div>
        </div>

        {!backendConnected ? (
          <div className="mt-3 rounded-[8px] border border-[#fde68a] bg-[#fffbeb] p-3 text-[12px] text-[#b45309]">
            Start FastAPI backend to upload policy PDFs and run RAG citation queries.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Indexed policy documents */}
            <div className="flex flex-wrap gap-2">
              {ragDocs.map((d) => (
                <div
                  key={d.docId}
                  className="inline-flex items-center gap-2 rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-3 py-1.5 text-[12px]"
                >
                  <span className="font-mono font-medium text-[#0f172a]">{d.fileName}</span>
                  <span className="rounded bg-[#eff6ff] px-1.5 py-0.2 font-mono text-[10.5px] text-[#2563eb]">
                    {d.pages}p · {d.chunks} chunks
                  </span>
                  {d.kind === 'uploaded' && (
                    <button
                      type="button"
                      onClick={() => handlePolicyDelete(d.docId)}
                      title="Delete uploaded policy"
                      className="text-[#94a3b8] hover:text-[#ef4444]"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {ragMsg && (
              <div className="rounded-[8px] border border-[#dbeafe] bg-[#eff6ff] px-3 py-2 text-[12px] text-[#1d4ed8]">
                {ragMsg}
              </div>
            )}

            {/* Ask Policy Handbook */}
            <form onSubmit={handleAskPolicy} className="flex gap-2">
              <input
                value={ragQuestion}
                onChange={(e) => setRagQuestion(e.target.value)}
                placeholder="Ask a policy question (e.g. 'Can two 2-week virtual internships count?' or 'Oracle single issue date rule')"
                className="h-[38px] flex-1 rounded-[8px] border border-[#cbd5e1] bg-[#f8fafc] px-3 text-[12.5px] text-[#0f172a] focus:bg-white"
              />
              <button
                type="submit"
                disabled={ragBusy || !ragQuestion.trim()}
                className="h-[38px] rounded-[8px] border border-[#bfdbfe] bg-[#eff6ff] px-4 text-[12.5px] font-semibold text-[#2563eb] hover:bg-[#dbeafe] disabled:opacity-45"
              >
                {ragBusy ? 'Searching...' : 'Ask Handbook'}
              </button>
            </form>

            {ragResult && (
              <div className="space-y-2.5 rounded-[10px] border border-[#e5e9f0] bg-[#f8fafc] p-3.5">
                <div className="text-[12.5px] leading-[1.55] text-[#0f172a]">
                  <strong className="text-[#1d4ed8]">Answer: </strong>
                  {ragResult.answer}
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {ragResult.citations.map((c) => (
                    <div
                      key={c.chunkId}
                      className="rounded-[8px] border border-[#e2e8f0] bg-white p-2.5 text-[11.5px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#2563eb]">
                          {c.section} · p.{c.page}
                        </span>
                        <span className="tabular-nums font-mono text-[10.5px] font-semibold text-[#15803d]">
                          {Math.round(c.score * 100)}%
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-3 text-[#475569]">{c.quote}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
