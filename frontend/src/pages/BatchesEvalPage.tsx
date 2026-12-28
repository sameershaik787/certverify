import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, RotateCcw } from 'lucide-react';
import type { CertificateRecord, PolicyRules } from '../types';
import type { EvalSummary } from '../engine/evalRunner';
import { CLEANING_RULES_LOG } from '../data/syntheticDataset';
import { VerdictBadge } from '../components/StatusBadge';

interface BatchesEvalPageProps {
  records: CertificateRecord[];
  rules: PolicyRules;
  evalSummary: EvalSummary;
  backendConnected?: boolean;
  onRerunEval: () => void;
  onInspectCert: (id: string) => void;
}

export function BatchesEvalPage({
  records,
  rules,
  evalSummary,
  backendConnected,
  onRerunEval,
  onInspectCert,
}: BatchesEvalPageProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'v2_miss' | 'v1_miss'>('v2_miss');
  const [running, setRunning] = useState(false);

  const handleRun = () => {
    setRunning(true);
    window.setTimeout(() => {
      onRerunEval();
      setRunning(false);
    }, 320);
  };

  const batchSummary = useMemo(() => {
    const map = new Map<string, { id: string; count: number; pdf: number; img: number; faults: number }>();
    for (const r of records) {
      const existing = map.get(r.batchId) ?? { id: r.batchId, count: 0, pdf: 0, img: 0, faults: 0 };
      existing.count += 1;
      if (r.mimeType === 'application/pdf') existing.pdf += 1;
      else existing.img += 1;
      if (r.injectedFaults.length > 0) existing.faults += 1;
      map.set(r.batchId, existing);
    }
    return Array.from(map.values());
  }, [records]);

  const displayedOutcomes = useMemo(() => {
    if (filterMode === 'v2_miss') return evalSummary.outcomes.filter((o) => !o.v2Exact);
    if (filterMode === 'v1_miss') return evalSummary.outcomes.filter((o) => !o.v1Exact);
    return evalSummary.outcomes;
  }, [evalSummary, filterMode]);

  const v2MissCount = evalSummary.outcomes.filter((o) => !o.v2Exact).length;
  const v1MissCount = evalSummary.outcomes.filter((o) => !o.v1Exact).length;

  const metricRows = [
    {
      label: 'Structured field accuracy (7 core fields)',
      v1: `${evalSummary.v1FieldAccuracy}%`,
      v2: `${evalSummary.v2FieldAccuracy}%`,
      v1Num: evalSummary.v1FieldAccuracy,
      v2Num: evalSummary.v2FieldAccuracy,
      note: 'name, roll_no, issuer, start/end date, credential_id, signature_present',
    },
    {
      label: 'End-to-end verdict exact match',
      v1: `${evalSummary.v1VerdictAccuracy}%`,
      v2: `${evalSummary.v2VerdictAccuracy}%`,
      v1Num: evalSummary.v1VerdictAccuracy,
      v2Num: evalSummary.v2VerdictAccuracy,
      note: 'Exact match against ground-truth PASS / NEEDS_REVIEW / DEFICIENCY',
    },
    {
      label: 'Deficiency recall (bad certs caught)',
      v1: `${evalSummary.v1DeficiencyRecall}%`,
      v2: `${evalSummary.v2DeficiencyRecall}%`,
      v1Num: evalSummary.v1DeficiencyRecall,
      v2Num: evalSummary.v2DeficiencyRecall,
      note: 'Short duration, outside AY, duplicate ID, and roster mismatch',
    },
  ];

  return (
    <div className="mx-auto max-w-[1260px] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[#111827]">
            Batches &amp; Evaluation Suite
          </h1>
          <p className="mt-0.5 text-[13px] text-[#6b7280]">
            Phase 1 live scorer comparing a naive regex baseline (<span className="font-mono">v1_regex</span>) against structured Vision extraction + deterministic rules (<span className="font-mono">v2_vision_json</span>) on {evalSummary.datasetSize} synthetic certificates.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRun}
          disabled={running}
          className="inline-flex h-[36px] items-center gap-1.5 rounded-[9px] bg-[#2563eb] px-4 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
        >
          {running ? <RotateCcw size={13} className="animate-spin" /> : <Play size={13} />}
          <span>{running ? 'Scoring...' : 'Run Eval Now'}</span>
        </button>
      </div>

      {/* Measured v1 vs v2 Comparison */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-[8px] border border-[#e2e5ea] bg-white p-4 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-[#e2e5ea] pb-2.5">
            <h2 className="text-[13.5px] font-semibold text-[#111827]">
              Measured Version Comparison (Policy v{evalSummary.policyVersion})
            </h2>
            <span className="font-mono text-[11px] text-[#6b7280]">
              n={evalSummary.datasetSize} · {backendConnected ? 'computed by FastAPI backend' : 'computed client-side'}
            </span>
          </div>

          <div className="mt-4 space-y-4">
            {metricRows.map((m) => (
              <div key={m.label} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-[12.5px] font-medium text-[#111827]">{m.label}</div>
                    <div className="text-[11px] text-[#6b7280]">{m.note}</div>
                  </div>
                  <div className="tabular-nums shrink-0 font-mono text-[12px]">
                    <span className="text-[#6b7280]">{m.v1}</span>
                    <span className="mx-1.5 text-[#9ca3af]">→</span>
                    <span className="font-semibold text-[#065f46]">{m.v2}</span>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="w-[24px] font-mono text-[10px] text-[#6b7280]">v1</span>
                    <div className="h-[6px] flex-1 overflow-hidden rounded-[2px] bg-[#f0f2f5]">
                      <div className="h-full bg-[#9ca3af]" style={{ width: `${m.v1Num}%` }} />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-[24px] font-mono text-[10px] font-semibold text-[#2563eb]">v2</span>
                    <div className="h-[6px] flex-1 overflow-hidden rounded-full bg-[#f1f5f9]">
                      <div className="h-full rounded-full bg-[#2563eb]" style={{ width: `${m.v2Num}%` }} />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Critical Safety Metric: False Passes */}
        <div className="flex flex-col justify-between rounded-[8px] border border-[#e2e5ea] bg-white p-4">
          <div>
            <h2 className="text-[13.5px] font-semibold text-[#111827]">
              Critical Error: False Passes
            </h2>
            <p className="mt-1 text-[12px] leading-[1.45] text-[#6b7280]">
              Deficient or incomplete certificates erroneously marked <span className="font-mono text-[#374151]">PASS_CANDIDATE</span>.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-[6px] border border-[#fecdd3] bg-[#fff1f2] p-3">
                <div className="font-mono text-[10.5px] font-medium text-[#9f1239]">v1_regex</div>
                <div className="tabular-nums mt-1 text-[28px] font-semibold leading-none text-[#9f1239]">
                  {evalSummary.v1FalsePassCount}
                </div>
                <div className="mt-1 text-[10.5px] text-[#9f1239]/80">fails safe on bad parse</div>
              </div>
              <div className="rounded-[6px] border border-[#fde68a] bg-[#fffbeb] p-3">
                <div className="font-mono text-[10.5px] font-medium text-[#92400e]">v2_vision</div>
                <div className="tabular-nums mt-1 text-[28px] font-semibold leading-none text-[#92400e]">
                  {evalSummary.v2FalsePassCount}
                </div>
                <div className="mt-1 text-[10.5px] text-[#92400e]/80">stamp FP cases</div>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-[6px] border border-[#e2e5ea] bg-[#f8f9fa] p-2.5 text-[11.5px] leading-[1.45] text-[#4b5563]">
            <strong className="text-[#111827]">Why v1 misses:</strong> regex checks for the word{' '}
            <code className="rounded bg-[#e5e7eb] px-1 text-[10.5px]">signature</code> in footer text instead of detecting real ink, fails on prose dates, and breaks on blurry scans.
          </div>
        </div>
      </div>

      {/* Honest Failure Cases / Case-by-Case Scorer Table */}
      <div className="overflow-hidden rounded-[8px] border border-[#e2e5ea] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e5ea] px-4 py-3">
          <div className="flex items-center gap-2">
            <AlertTriangle size={14} className="text-[#92400e]" />
            <h2 className="text-[13.5px] font-semibold text-[#111827]">
              Eval Case Outcomes &amp; Honest Failure Cases
            </h2>
          </div>

          <div className="flex items-center gap-1 rounded-[6px] border border-[#e2e5ea] bg-[#f8f9fa] p-0.5 text-[12px]">
            {[
              { id: 'v2_miss' as const, label: `v2 Mismatches (${v2MissCount})` },
              { id: 'v1_miss' as const, label: `v1 Failures (${v1MissCount})` },
              { id: 'all' as const, label: `All Cases (${evalSummary.datasetSize})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`rounded-[4px] px-2.5 py-1 font-medium transition-colors ${
                  filterMode === tab.id
                    ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-[#6b7280] hover:text-[#111827]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[340px] overflow-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="sticky top-0 z-10 border-b border-[#e2e5ea] bg-[#f8f9fa] text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#6b7280]">
              <tr>
                <th className="px-4 py-2">Cert ID</th>
                <th className="px-3 py-2">Faults Injected</th>
                <th className="px-3 py-2">Ground Truth</th>
                <th className="px-3 py-2">v1 Baseline</th>
                <th className="px-3 py-2">v2 Vision+Rules</th>
                <th className="px-3 py-2">Fields (v2)</th>
                <th className="px-4 py-2">Diagnostic Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0f3]">
              {displayedOutcomes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#6b7280]">
                    <CheckCircle2 size={16} className="mx-auto mb-1 text-[#059669]" />
                    Zero mismatches under current filter.
                  </td>
                </tr>
              ) : (
                displayedOutcomes.map((o) => (
                  <tr
                    key={o.certId}
                    onClick={() => onInspectCert(o.certId)}
                    className="cursor-pointer hover:bg-[#f8f9fa]"
                  >
                    <td className="whitespace-nowrap px-4 py-2 font-mono text-[11.5px] font-medium text-[#1b365d]">
                      {o.certId}
                    </td>
                    <td className="px-3 py-2">
                      {o.faults.length === 0 ? (
                        <span className="text-[#9ca3af]">clean</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {o.faults.map((f) => (
                            <span
                              key={f}
                              className="rounded-[3px] border border-[#e2e5ea] bg-[#f3f4f6] px-1.5 py-0.2 font-mono text-[10px] text-[#374151]"
                            >
                              {f}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <VerdictBadge verdict={o.expectedVerdict} />
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      <span className={o.v1Exact ? 'text-[#065f46]' : 'text-[#9f1239]'}>
                        {o.v1Verdict}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      <span className={o.v2Exact ? 'font-medium text-[#065f46]' : 'font-semibold text-[#9f1239]'}>
                        {o.v2Verdict}
                      </span>
                    </td>
                    <td className="tabular-nums px-3 py-2 font-mono text-[11px] text-[#374151]">
                      {o.v2FieldHits}/{o.totalFields}
                    </td>
                    <td className="px-4 py-2 text-[11.5px] text-[#4b5563]">
                      {o.v2MismatchReason ?? (o.v1Exact ? 'Both versions agree' : 'Fixed by v2 + Python rule layer')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dataset Batches + Cleaning Steps */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-[8px] border border-[#e2e5ea] bg-white">
          <div className="border-b border-[#e2e5ea] px-4 py-3">
            <h2 className="text-[13.5px] font-semibold text-[#111827]">Synthetic Ingestion Batches</h2>
          </div>
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[#e2e5ea] bg-[#f8f9fa] text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#6b7280]">
              <tr>
                <th className="px-4 py-2">Batch ID</th>
                <th className="px-3 py-2 text-right">Files</th>
                <th className="px-3 py-2 text-right">PDF / Img</th>
                <th className="px-4 py-2 text-right">Messy Cases</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0f3]">
              {batchSummary.map((b) => (
                <tr key={b.id} className="hover:bg-[#f8f9fa]">
                  <td className="px-4 py-2.5 font-mono text-[12px] font-medium text-[#1b365d]">{b.id}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right font-mono">{b.count}</td>
                  <td className="tabular-nums px-3 py-2.5 text-right font-mono text-[#6b7280]">
                    {b.pdf} / {b.img}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right font-mono text-[#92400e]">
                    {b.faults}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-[8px] border border-[#e2e5ea] bg-white p-4">
          <h2 className="text-[13.5px] font-semibold text-[#111827]">
            Documented Cleaning &amp; Preprocessing Steps
          </h2>
          <ul className="mt-3 space-y-2">
            {CLEANING_RULES_LOG.map((c) => (
              <li
                key={c.id}
                className="flex items-start gap-2.5 rounded-[5px] border border-[#eef0f3] bg-[#f8f9fa] px-2.5 py-2"
              >
                <span className="mt-0.5 shrink-0 font-mono text-[10.5px] font-semibold text-[#1b365d]">
                  {c.id}
                </span>
                <div>
                  <div className="text-[12px] font-medium text-[#111827]">{c.rule}</div>
                  <div className="text-[11.5px] text-[#6b7280]">{c.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
