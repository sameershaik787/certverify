import type {
  CertificateRecord,
  EvaluationResult,
  ExtractedFields,
  PolicyRules,
  RosterStudent,
  RuleCheckResult,
  Verdict,
} from '../types';

/**
 * Pure deterministic rule engine mirrored identically with backend/app/rule_engine.py.
 * Supports BOTH date-range internships AND single-issue-date vendor certifications
 * (Oracle, AWS, Google Cloud, Microsoft Learn, Coursera, NPTEL).
 */

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function nameSimilarity(extractedName: string, rosterName: string): number {
  const a = normalizeText(extractedName);
  const b = normalizeText(rosterName);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const partsA = a.split(' ');
  const partsB = b.split(' ');
  if (partsA.length >= 2 && partsB.length >= 2) {
    const lastA = partsA[partsA.length - 1];
    const lastB = partsB[partsB.length - 1];
    if (lastA === lastB && partsA[0].length <= 2 && partsB[0].startsWith(partsA[0][0])) return 0.84;
    if (lastA === lastB && partsB[0].length <= 2 && partsA[0].startsWith(partsB[0][0])) return 0.84;
  }

  const dist = levenshtein(a, b);
  return Math.max(0, 1 - dist / Math.max(a.length, b.length));
}

export function computeWeeksBetween(startDate: string, endDate: string): number {
  const s = Date.parse(startDate);
  const e = Date.parse(endDate);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return -1;
  const days = Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
  return Math.round((days / 7) * 10) / 10;
}

export function isIssuerApproved(issuer: string, approvedList: string[]): boolean {
  const norm = normalizeText(issuer);
  if (!norm) return false;
  return approvedList.some((entry) => {
    const a = normalizeText(entry);
    return a.length > 0 && (norm === a || norm.includes(a) || a.includes(norm));
  });
}

export function evaluateRecord(
  record: CertificateRecord,
  allRecords: CertificateRecord[],
  roster: RosterStudent[],
  rules: PolicyRules,
  overrideFields?: ExtractedFields
): EvaluationResult {
  const f = overrideFields ?? record.extracted;
  const checks: RuleCheckResult[] = [];

  // 1. Roster lookup (roll_no first, fallback to name search on external certs)
  const rollNorm = f.roll_no.trim().toUpperCase();
  let rosterStudent = roster.find((s) => rollNorm && s.rollNo.toUpperCase() === rollNorm);
  let sim = 0;

  if (rosterStudent) {
    sim = nameSimilarity(f.student_name, rosterStudent.fullName);
    if (sim >= rules.fuzzyNamePassThreshold) {
      checks.push({
        code: 'ROSTER_EXACT',
        label: 'Name Match',
        status: 'pass',
        detail: `"${f.student_name}" matches "${rosterStudent.fullName}" (${Math.round(sim * 100)}%).`,
        blocking: false,
      });
    } else if (sim >= rules.fuzzyNameReviewThreshold) {
      checks.push({
        code: 'ROSTER_FUZZY_REVIEW',
        label: 'Name Match',
        status: 'warn',
        detail: `"${f.student_name}" vs roster "${rosterStudent.fullName}" (${Math.round(sim * 100)}%).`,
        blocking: false,
      });
    } else {
      checks.push({
        code: 'ROSTER_NOT_FOUND',
        label: 'Name Match',
        status: 'fail',
        detail: `Name mismatch: "${f.student_name}" vs roster "${rosterStudent.fullName}" (${Math.round(sim * 100)}%).`,
        blocking: true,
      });
    }
  } else if (!rollNorm && f.student_name.trim()) {
    let bestStudent: RosterStudent | undefined;
    let bestSim = 0;
    for (const s of roster) {
      const sc = nameSimilarity(f.student_name, s.fullName);
      if (sc > bestSim) {
        bestSim = sc;
        bestStudent = s;
      }
    }
    if (bestStudent && bestSim >= rules.fuzzyNameReviewThreshold) {
      rosterStudent = bestStudent;
      sim = bestSim;
      checks.push({
        code: bestSim >= rules.fuzzyNamePassThreshold ? 'ROSTER_EXACT' : 'ROSTER_FUZZY_REVIEW',
        label: 'Name Match',
        status: bestSim >= rules.fuzzyNamePassThreshold ? 'pass' : 'warn',
        detail: `Matched by name to ${bestStudent.fullName} (${bestStudent.rollNo}, ${Math.round(bestSim * 100)}%).`,
        blocking: false,
      });
    } else {
      checks.push({
        code: 'EXTERNAL_VENDOR_NAME_CHECK',
        label: 'Name Match',
        status: 'warn',
        detail: `"${f.student_name}" read from certificate (roll no omitted; confirm against class list).`,
        blocking: false,
      });
    }
  } else {
    checks.push({
      code: 'ROSTER_NOT_FOUND',
      label: 'Name Match',
      status: 'fail',
      detail: `Roll no ${f.roll_no || '(empty)'} not present in department roster.`,
      blocking: true,
    });
  }

  // 2. Dates & Duration (supports both range and single-issue-date vendor certs)
  const hasStart = Boolean(f.start_date.trim() && !Number.isNaN(Date.parse(f.start_date)));
  const hasEnd = Boolean(f.end_date.trim() && !Number.isNaN(Date.parse(f.end_date)));
  const winS = Date.parse(rules.windowStart);
  const winE = Date.parse(rules.windowEnd);

  let computedWeeks = 0;
  if (hasStart && hasEnd) {
    computedWeeks = computeWeeksBetween(f.start_date, f.end_date);
    if (computedWeeks < 0) {
      checks.push({
        code: 'DATE_INVALID',
        label: 'Duration',
        status: 'fail',
        detail: `Reversed date range (${f.start_date} to ${f.end_date}).`,
        blocking: true,
      });
    } else {
      const sTs = Date.parse(f.start_date);
      const eTs = Date.parse(f.end_date);
      if (sTs < winS || eTs > winE) {
        checks.push({
          code: 'OUTSIDE_AY_WINDOW',
          label: 'Academic Year',
          status: 'fail',
          detail: `${f.start_date} – ${f.end_date} outside AY ${rules.academicYear}.`,
          blocking: true,
        });
      }
      if (f.cert_type === 'internship') {
        if (computedWeeks >= rules.minInternshipWeeks) {
          checks.push({
            code: 'DURATION_PASS',
            label: 'Duration',
            status: 'pass',
            detail: `${computedWeeks} weeks computed (policy ≥ ${rules.minInternshipWeeks}w).`,
            blocking: false,
          });
        } else {
          checks.push({
            code: 'SHORT_DURATION',
            label: 'Duration',
            status: 'fail',
            detail: `Only ${computedWeeks}w computed (policy requires ≥ ${rules.minInternshipWeeks}w).`,
            blocking: true,
          });
        }
      } else if (f.cert_type === 'certification' && f.duration_hours === 0) {
        checks.push({
          code: 'ISSUE_DATE_VALID',
          label: 'Duration',
          status: 'pass',
          detail: `Issued ${f.end_date} (vendor certification credential).`,
          blocking: false,
        });
      } else {
        const minHours =
          f.cert_type === 'mooc'
            ? rules.minMoocHours
            : f.cert_type === 'workshop'
            ? rules.minWorkshopHours
            : rules.minHackathonHours;
        if (f.duration_hours >= minHours) {
          checks.push({
            code: 'DURATION_PASS',
            label: 'Duration',
            status: 'pass',
            detail: `${f.duration_hours} hours verified (policy ≥ ${minHours}h).`,
            blocking: false,
          });
        } else {
          checks.push({
            code: 'SHORT_DURATION',
            label: 'Duration',
            status: 'fail',
            detail: `Only ${f.duration_hours}h (policy requires ≥ ${minHours}h).`,
            blocking: true,
          });
        }
      }
    }
  } else if (hasEnd && !hasStart) {
    const eTs = Date.parse(f.end_date);
    if (eTs < winS || eTs > winE) {
      checks.push({
        code: 'OUTSIDE_AY_WINDOW',
        label: 'Issue Date',
        status: 'fail',
        detail: `Issued ${f.end_date}, outside AY ${rules.academicYear}.`,
        blocking: true,
      });
    } else {
      checks.push({
        code: 'ISSUE_DATE_VALID',
        label: 'Issue Date',
        status: 'pass',
        detail: `Valid issue date ${f.end_date} within AY ${rules.academicYear}.`,
        blocking: false,
      });
    }
  } else {
    checks.push({
      code: 'DATE_INVALID',
      label: 'Date Check',
      status: 'fail',
      detail: 'No valid issue date or date range detected.',
      blocking: true,
    });
  }

  // 3. Duplicate check (strictly eval vs eval, live vs live)
  const dupMatch = allRecords.find((other) => {
    if (other.id === record.id) return false;
    if ((other.isEvalCase ?? true) !== (record.isEvalCase ?? true)) return false;
    const sameHash = other.sha256Short === record.sha256Short;
    const sameCred =
      f.credential_id.trim().length > 3 &&
      other.extracted.credential_id.trim().toLowerCase() === f.credential_id.trim().toLowerCase() &&
      normalizeText(other.extracted.issuer) === normalizeText(f.issuer);
    return (sameHash || sameCred) && other.uploadedAt <= record.uploadedAt;
  });
  if (dupMatch) {
    checks.push({
      code: 'DUPLICATE_CERT',
      label: 'Duplicate',
      status: 'fail',
      detail: `Matches earlier submission ${dupMatch.id}.`,
      blocking: true,
    });
  } else {
    checks.push({
      code: 'UNIQUE_RECORD',
      label: 'Duplicate',
      status: 'pass',
      detail: `Unique SHA-256 (${record.sha256Short}) and credential ID.`,
      blocking: false,
    });
  }

  // 4. Approved issuer whitelist
  if (isIssuerApproved(f.issuer, rules.approvedIssuers)) {
    checks.push({
      code: 'APPROVED_ISSUER',
      label: 'Issuer',
      status: 'pass',
      detail: `"${f.issuer}" approved (policy v${rules.version}).`,
      blocking: false,
    });
  } else {
    checks.push({
      code: 'UNAPPROVED_ISSUER',
      label: 'Issuer',
      status: 'warn',
      detail: `"${f.issuer || '(blank)'}" not on pre-approved whitelist.`,
      blocking: false,
    });
  }

  // 5. Signature & scan quality
  if (rules.requireSignature) {
    if (f.signature_present) {
      checks.push({
        code: 'SIGNATURE_PRESENT',
        label: 'Signature',
        status: 'pass',
        detail: f.seal_present
          ? 'Signature & badge/seal detected.'
          : 'Authorized signature detected.',
        blocking: false,
      });
    } else {
      checks.push({
        code: 'MISSING_SIGNATURE',
        label: 'Signature',
        status: 'warn',
        detail: 'No signature mark detected — confirm visually.',
        blocking: false,
      });
    }
  }

  if (f.image_quality === 'blurry' || f.image_quality === 'cropped') {
    checks.push({
      code: 'LOW_IMAGE_QUALITY',
      label: 'Quality',
      status: 'warn',
      detail: `Scan quality flagged as "${f.image_quality}".`,
      blocking: false,
    });
  }

  if (f.confidence < rules.confidenceReviewThreshold) {
    checks.push({
      code: 'LOW_CONFIDENCE',
      label: 'Confidence',
      status: 'warn',
      detail: `Extraction confidence ${Math.round(f.confidence * 100)}% below ${Math.round(rules.confidenceReviewThreshold * 100)}%.`,
      blocking: false,
    });
  }

  const hasFail = checks.some((c) => c.status === 'fail');
  const hasWarn = checks.some((c) => c.status === 'warn');
  const verdict: Verdict = hasFail
    ? 'DEFICIENCY_FLAGGED'
    : hasWarn
    ? 'NEEDS_REVIEW'
    : 'PASS_CANDIDATE';

  return {
    recordId: record.id,
    verdict,
    checks,
    rosterMatch: rosterStudent,
    rosterSimilarity: sim,
    computedWeeks: Math.max(0, computedWeeks),
    duplicateOfId: dupMatch?.id,
  };
}

export function maskEmail(email: string): string {
  const [user, dom] = email.split('@');
  if (!user || !dom) return '***@masked';
  return `${user.slice(0, 2)}***@${dom}`;
}

export function maskRollNo(rollNo: string): string {
  if (rollNo.length <= 4) return '****';
  return `${rollNo.slice(0, 3)}-***`;
}
