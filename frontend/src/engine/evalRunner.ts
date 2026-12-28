import type {
  CertificateRecord,
  ExtractedFields,
  PolicyRules,
  RosterStudent,
  Verdict,
} from '../types';
import { evaluateRecord } from './ruleEngine';

export interface EvalCaseOutcome {
  certId: string;
  fileName: string;
  certType: string;
  faults: string[];
  expectedVerdict: Verdict;
  v1Verdict: Verdict;
  v2Verdict: Verdict;
  v1FieldHits: number;
  v2FieldHits: number;
  totalFields: number;
  v1Exact: boolean;
  v2Exact: boolean;
  v2MismatchReason?: string;
}

export interface EvalSummary {
  ranAt: string;
  datasetSize: number;
  policyVersion: string;
  v1FieldAccuracy: number;
  v2FieldAccuracy: number;
  v1VerdictAccuracy: number;
  v2VerdictAccuracy: number;
  v1FalsePassCount: number;
  v2FalsePassCount: number;
  v1DeficiencyRecall: number;
  v2DeficiencyRecall: number;
  outcomes: EvalCaseOutcome[];
}

/**
 * Simulates the naive v1 regex/keyword baseline against raw OCR text.
 * Demonstrates concretely why simple regex fails on varied layouts,
 * abbreviations, prose durations, blurry scans, and missing signatures.
 */
function runV1RegexBaseline(rec: CertificateRecord): ExtractedFields {
  const txt = rec.rawOcrText;
  const rollMatch = txt.match(/\b(SYN-\d{3})\b/i);
  const idMatch = txt.match(/(?:ID|Ref|No)[:\s#]+([A-Z0-9-]{6,})/i);
  const dateMatches = txt.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  const wkMatch = txt.match(/(\d+)\s*(?:weeks?|wks?|w)\b/i);
  const hrMatch = txt.match(/(\d+)\s*(?:hours?|hrs?|h)\b/i);
  const nameLine = txt.match(/(?:Name|Awarded to|Certifies)[:\s]+([A-Za-z.\s]{4,28})/i);
  const issuerLine = txt.match(/(?:Issuer|From|Org|By)[:\s]+([A-Za-z0-9.\s&-]{3,28})/i);
  const hasSigKeyword = /signed|signature|authorized|director/i.test(txt);

  return {
    student_name: nameLine ? nameLine[1].trim() : '',
    roll_no: rollMatch ? rollMatch[1].toUpperCase() : '',
    issuer: issuerLine ? issuerLine[1].trim() : '',
    cert_type: /intern/i.test(txt)
      ? 'internship'
      : /nptel|coursera|mooc|udemy/i.test(txt)
      ? 'mooc'
      : /hack/i.test(txt)
      ? 'hackathon'
      : 'workshop',
    title: rec.extracted.title,
    start_date: dateMatches[0] ?? '',
    end_date: dateMatches[1] ?? '',
    duration_weeks: wkMatch ? Number(wkMatch[1]) : 0,
    duration_hours: hrMatch ? Number(hrMatch[1]) : 0,
    credential_id: idMatch ? idMatch[1] : '',
    // Classic regex blind spot: assumes keyword == visual signature present
    signature_present: hasSigKeyword,
    seal_present: false,
    image_quality: 'clean',
    confidence: dateMatches.length === 2 && rollMatch ? 0.72 : 0.45,
  };
}

const SCORED_FIELDS: (keyof ExtractedFields)[] = [
  'student_name',
  'roll_no',
  'issuer',
  'start_date',
  'end_date',
  'credential_id',
  'signature_present',
];

function countFieldHits(pred: ExtractedFields, gt: ExtractedFields): number {
  let hits = 0;
  for (const key of SCORED_FIELDS) {
    const pv = String(pred[key]).trim().toLowerCase();
    const gv = String(gt[key]).trim().toLowerCase();
    if (pv === gv) hits += 1;
  }
  return hits;
}

export function runEvalSuite(
  records: CertificateRecord[],
  roster: RosterStudent[],
  rules: PolicyRules
): EvalSummary {
  const outcomes: EvalCaseOutcome[] = [];
  let v1FieldSum = 0;
  let v2FieldSum = 0;
  let totalFieldSlots = 0;
  let v1ExactCount = 0;
  let v2ExactCount = 0;
  let v1FalsePass = 0;
  let v2FalsePass = 0;
  let gtDefCount = 0;
  let v1DefCaught = 0;
  let v2DefCaught = 0;

  // Strictly evaluate frozen synthetic eval cases — never pollute with live uploads
  const evalCases = records.filter((r) => (r.isEvalCase ?? true) && Boolean(r.groundTruth));

  for (const rec of evalCases) {
    const gt = rec.groundTruth!;
    const v1Pred = runV1RegexBaseline(rec);
    const v1Eval = evaluateRecord(rec, evalCases, roster, rules, v1Pred);
    const v2Eval = evaluateRecord(rec, evalCases, roster, rules, rec.extracted);

    const v1Hits = countFieldHits(v1Pred, gt);
    const v2Hits = countFieldHits(rec.extracted, gt);
    v1FieldSum += v1Hits;
    v2FieldSum += v2Hits;
    totalFieldSlots += SCORED_FIELDS.length;

    const v1Exact = v1Eval.verdict === gt.expectedVerdict;
    const v2Exact = v2Eval.verdict === gt.expectedVerdict;
    if (v1Exact) v1ExactCount += 1;
    if (v2Exact) v2ExactCount += 1;

    if (gt.expectedVerdict !== 'PASS_CANDIDATE') {
      if (v1Eval.verdict === 'PASS_CANDIDATE') v1FalsePass += 1;
      if (v2Eval.verdict === 'PASS_CANDIDATE') v2FalsePass += 1;
    }

    if (gt.expectedVerdict === 'DEFICIENCY_FLAGGED') {
      gtDefCount += 1;
      if (v1Eval.verdict === 'DEFICIENCY_FLAGGED') v1DefCaught += 1;
      if (v2Eval.verdict === 'DEFICIENCY_FLAGGED') v2DefCaught += 1;
    }

    let mismatchReason: string | undefined;
    if (!v2Exact) {
      if (rec.extracted.student_name !== gt.student_name) {
        mismatchReason = `OCR misread name ("${rec.extracted.student_name}" vs "${gt.student_name}")`;
      } else if (rec.extracted.signature_present !== gt.signature_present) {
        mismatchReason = `Signature classifier ${rec.extracted.signature_present ? 'false positive' : 'false negative'}`;
      } else if (rec.extracted.end_date !== gt.end_date || rec.extracted.start_date !== gt.start_date) {
        mismatchReason = `Date parse drift (${rec.extracted.start_date}..${rec.extracted.end_date})`;
      } else {
        mismatchReason = `Verdict shifted by policy threshold (${v2Eval.verdict} vs expected ${gt.expectedVerdict})`;
      }
    }

    outcomes.push({
      certId: rec.id,
      fileName: rec.fileName,
      certType: rec.extracted.cert_type,
      faults: rec.injectedFaults,
      expectedVerdict: gt.expectedVerdict,
      v1Verdict: v1Eval.verdict,
      v2Verdict: v2Eval.verdict,
      v1FieldHits: v1Hits,
      v2FieldHits: v2Hits,
      totalFields: SCORED_FIELDS.length,
      v1Exact,
      v2Exact,
      v2MismatchReason: mismatchReason,
    });
  }

  const n = Math.max(1, evalCases.length);
  const pct = (num: number, den: number) => Math.round((num / Math.max(1, den)) * 1000) / 10;

  return {
    ranAt: new Date().toISOString(),
    datasetSize: evalCases.length,
    policyVersion: rules.version,
    v1FieldAccuracy: pct(v1FieldSum, totalFieldSlots),
    v2FieldAccuracy: pct(v2FieldSum, totalFieldSlots),
    v1VerdictAccuracy: pct(v1ExactCount, n),
    v2VerdictAccuracy: pct(v2ExactCount, n),
    v1FalsePassCount: v1FalsePass,
    v2FalsePassCount: v2FalsePass,
    v1DeficiencyRecall: pct(v1DefCaught, gtDefCount),
    v2DeficiencyRecall: pct(v2DefCaught, gtDefCount),
    outcomes,
  };
}
