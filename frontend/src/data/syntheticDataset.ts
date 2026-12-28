import type {
  CertificateRecord,
  CertType,
  ExtractedFields,
  GmailDraftItem,
  ImageQuality,
  LlmCallLog,
  PolicyRules,
  RosterStudent,
  SheetSyncRow,
  Verdict,
} from '../types';

/**
 * 100% synthetic demonstration dataset (zero real student PII).
 * Contains 56 realistic certificates spanning clean passes and
 * deliberately injected real-world messy conditions for Phase 1 Eval
 * and Phase 2 Faculty Review.
 */

export const INITIAL_POLICY_RULES: PolicyRules = {
  version: '2.3',
  academicYear: '2026-27',
  windowStart: '2026-01-01',
  windowEnd: '2026-12-31',
  minInternshipWeeks: 4,
  minMoocHours: 30,
  minWorkshopHours: 8,
  minHackathonHours: 16,
  requireSignature: true,
  fuzzyNamePassThreshold: 0.92,
  fuzzyNameReviewThreshold: 0.72,
  confidenceReviewThreshold: 0.75,
  approvedIssuers: [
    'NPTEL', 'SWAYAM', 'Coursera', 'edX', 'Oracle', 'Oracle University', 'Oracle Corporation',
    'AICTE Internship Portal', 'TechLabs India Pvt. Ltd.', 'Infosys Springboard', 'AWS Academy',
    'Amazon Web Services', 'Google Cloud Skills', 'Google', 'Microsoft Learn', 'Microsoft',
    'Cisco Networking Academy', 'IBM SkillsBuild', 'Meta', 'NVIDIA Deep Learning Institute',
    'GitHub Education', 'IIT Madras Outreach', 'Dept. of CSE IEEE Chapter',
    'Smart India Hackathon', 'Kaveri Embedded Systems', 'Deccan Data Labs',
    // +104 verified companies, cloud/security vendors & universities
    'OpenAI Academy', 'Anthropic', 'DeepLearning.AI', 'Hugging Face', 'Databricks', 'Snowflake',
    'MongoDB University', 'HashiCorp', 'Red Hat Academy', 'VMware', 'Docker',
    'Cloud Native Computing Foundation (CNCF)', 'Linux Foundation Training', 'GitLab',
    'Atlassian University', 'Postman Academy', 'Salesforce Trailhead', 'ServiceNow University',
    'SAP Learning', 'Adobe', 'Intel Corporation', 'AMD', 'Qualcomm', 'Arm Education',
    'Apple Developer Academy', 'Cloudflare',
    'CompTIA', 'ISC2', 'EC-Council', 'ISACA', 'Palo Alto Networks', 'Fortinet Training Institute',
    'Splunk Education', 'Juniper Networks', 'CrowdStrike', 'Offensive Security', 'SANS Institute',
    'TryHackMe',
    'Tata Consultancy Services (TCS iON)', 'Infosys', 'Wipro', 'HCLTech', 'Tech Mahindra',
    'Cognizant', 'Accenture', 'Capgemini', 'Deloitte', 'PwC', 'EY (Ernst & Young)', 'KPMG',
    'LTIMindtree', 'Mphasis', 'Persistent Systems', 'Zoho Corporation', 'Freshworks', 'Razorpay',
    'Flipkart', 'Swiggy', 'Zomato', 'PhonePe', 'Paytm', 'Bosch Global Software Technologies',
    'Stripe', 'Twilio', 'HubSpot Academy', 'Tableau', 'Power BI', 'Elastic', 'Confluent',
    'Redis University', 'Neo4j GraphAcademy', 'Unity Learn', 'Unreal Engine / Epic Games',
    'MathWorks (MATLAB)', 'Siemens Digital Industries', 'Texas Instruments',
    'Udacity', 'Udemy Business', 'LinkedIn Learning', 'Pluralsight', 'DataCamp', 'Codecademy',
    'freeCodeCamp', 'Kaggle', 'HackerRank', 'LeetCode', 'Scaler Academy', 'Great Learning',
    'MIT OpenCourseWare', 'Stanford Online', 'Harvard Online', 'Carnegie Mellon University',
    'University of California, Berkeley', 'Georgia Tech', 'IIT Bombay', 'IIT Delhi', 'IIT Kanpur',
    'IIT Kharagpur', 'IIT Roorkee', 'IISc Bengaluru', 'ISRO IIRS', 'DRDO',
    'NASSCOM FutureSkills Prime', 'NIELIT',
  ],
};

const FIRST_NAMES = [
  'Aarav', 'Ananya', 'Karthik', 'Divya', 'Rahul', 'Sneha', 'Vikram', 'Meghana',
  'Siddharth', 'Pooja', 'Nikhil', 'Harini', 'Rohan', 'Keerthi', 'Pranav', 'Swathi',
  'Arjun', 'Lakshmi', 'Tarun', 'Bhavana', 'Manoj', 'Riya', 'Aditya', 'Nandini',
  'Surya', 'Ishita', 'Varun', 'Aishwarya',
];

const LAST_NAMES = [
  'Reddy', 'Nair', 'Sharma', 'Kumar', 'Iyer', 'Rao', 'Verma', 'Patel',
  'Desai', 'Menon', 'Gupta', 'Kulkarni', 'Choudhary', 'Joshi', 'Bose', 'Pillai',
];

export const SYNTHETIC_ROSTER: RosterStudent[] = Array.from({ length: 42 }, (_, idx) => {
  const fn = FIRST_NAMES[idx % FIRST_NAMES.length];
  const ln = LAST_NAMES[(idx * 3 + 1) % LAST_NAMES.length];
  const num = String(201 + idx).padStart(3, '0');
  const sections = ['A', 'B', 'C'];
  return {
    rollNo: `SYN-${num}`,
    fullName: `${fn} ${ln}`,
    emailMasked: `${fn.slice(0, 2).toLowerCase()}***@demo-college.edu`,
    section: sections[idx % sections.length],
    semester: idx % 2 === 0 ? 5 : 7,
  };
});

function fakeHash(seed: number): string {
  const chars = '0123456789abcdef';
  let out = '';
  let x = (seed * 2654435761) >>> 0;
  for (let i = 0; i < 10; i++) {
    x = (x * 1664525 + 1013904223) >>> 0;
    out += chars[(x >>> 24) & 0xf];
  }
  return out;
}

const TITLES: Record<CertType, string[]> = {
  internship: [
    'Summer Software Engineering Internship',
    'Backend & API Development Internship',
    'Embedded Systems Field Internship',
    'Data Engineering Trainee Program',
  ],
  mooc: [
    'Database Management Systems (12-Week)',
    'Deep Learning Fundamentals & Practice',
    'Cloud Architecture & Distributed Systems',
    'Introduction to Machine Learning',
  ],
  workshop: [
    'Hands-on Docker & CI/CD Workshop',
    'Applied Natural Language Processing Lab',
    'PCB Design & Rapid Prototyping Bootcamp',
    'Secure Web Application Testing Clinic',
  ],
  hackathon: [
    'National Civic-Tech Hackathon 2026',
    'University AI Systems Buildathon',
    'Smart Campus Sustainability Sprint',
    'Open Source Contribution Challenge',
  ],
  certification: [
    'Oracle Certified Foundations Associate',
    'AWS Certified Cloud Practitioner',
    'Microsoft Azure AI Fundamentals',
  ],
};

const APPROVED_BY_TYPE: Record<CertType, string[]> = {
  internship: ['TechLabs India Pvt. Ltd.', 'AICTE Internship Portal', 'Kaveri Embedded Systems', 'Deccan Data Labs'],
  mooc: ['NPTEL', 'Coursera', 'Infosys Springboard', 'AWS Academy'],
  workshop: ['Dept. of CSE IEEE Chapter', 'IIT Madras Outreach', 'Google Cloud Skills', 'Microsoft Learn'],
  hackathon: ['Smart India Hackathon', 'Dept. of CSE IEEE Chapter', 'Google Cloud Skills'],
  certification: ['Oracle University', 'AWS Academy', 'Microsoft Learn'],
};

const UNAPPROVED_ISSUERS = [
  'QuickCert Online Academy',
  'Global Skills Free Institute',
  'InstantEdu Bootcamps',
  'SkillBoost Express',
];

const ACCENTS = ['#1b365d', '#24476e', '#2c4a3e', '#4c3556', '#3d3f47'];

type ScenarioKind =
  | 'clean'
  | 'missing_sig'
  | 'initial_name'
  | 'typo_name'
  | 'short_duration'
  | 'blurry'
  | 'cropped'
  | 'duplicate'
  | 'unapproved'
  | 'expired'
  | 'mismatch_roll'
  | 'v2_ocr_miss'
  | 'v2_sig_fp';

const SCENARIO_PLAN: ScenarioKind[] = [
  // Featured top rows (rich variety visible immediately in Queue)
  'missing_sig',
  'clean',
  'initial_name',
  'short_duration',
  'duplicate',
  'blurry',
  'unapproved',
  'clean',
  'expired',
  'clean',
  'cropped',
  'clean',
  // Remainder completing 56 synthetic cases
  'clean', 'clean', 'clean', 'clean', 'clean', 'clean', 'clean', 'clean',
  'clean', 'clean', 'clean', 'clean', 'clean', 'clean', 'clean', 'clean',
  'missing_sig', 'missing_sig', 'missing_sig', 'missing_sig',
  'initial_name', 'initial_name', 'typo_name', 'typo_name',
  'short_duration', 'short_duration', 'short_duration',
  'blurry', 'blurry', 'cropped',
  'duplicate', 'duplicate',
  'unapproved', 'unapproved', 'unapproved',
  'expired', 'expired',
  'mismatch_roll',
  // Realistic v2 model imperfection cases (so eval report is honest!)
  'v2_ocr_miss', 'v2_ocr_miss', 'v2_sig_fp', 'v2_sig_fp',
  'clean', 'clean',
];

function buildDatePair(kind: ScenarioKind, certType: CertType, idx: number) {
  if (kind === 'expired') {
    return { start: '2025-05-12', end: '2025-07-04', weeks: 7.7, hours: 160 };
  }
  if (kind === 'short_duration') {
    if (certType === 'internship') {
      return { start: '2026-06-08', end: '2026-06-19', weeks: 1.7, hours: 60 };
    }
    if (certType === 'mooc') {
      return { start: '2026-02-01', end: '2026-02-20', weeks: 2.8, hours: 14 };
    }
    return { start: '2026-03-10', end: '2026-03-10', weeks: 0.1, hours: 4 };
  }
  const month = String((idx % 7) + 2).padStart(2, '0');
  if (certType === 'internship') {
    const start = `2026-${month}-04`;
    const endMonth = String(((idx % 7) + 4)).padStart(2, '0');
    return { start, end: `2026-${endMonth}-01`, weeks: 8.4, hours: 240 };
  }
  if (certType === 'mooc') {
    const start = `2026-${month}-02`;
    const endMonth = String(((idx % 7) + 4)).padStart(2, '0');
    return { start, end: `2026-${endMonth}-15`, weeks: 10.6, hours: 42 };
  }
  if (certType === 'hackathon') {
    return { start: `2026-${month}-14`, end: `2026-${month}-16`, weeks: 0.4, hours: 36 };
  }
  return { start: `2026-${month}-18`, end: `2026-${month}-19`, weeks: 0.3, hours: 12 };
}

function makeRawOcrText(
  kind: ScenarioKind,
  extracted: ExtractedFields
): string {
  // Deliberately messy OCR text formats so v1 naive regex misses fields realistically
  if (kind === 'blurry' || kind === 'cropped') {
    return `${extracted.issuer.slice(0, 6)}.. c3rtif!cate ${extracted.cert_type} awardd to ${extracted.student_name.slice(0, 7)} dur ${extracted.duration_weeks}w ${extracted.start_date.slice(0, 4)} (faded scan)`;
  }
  if (kind === 'missing_sig') {
    // Classic trap: contains word "signature" in template footer label without an actual ink signature
    return `Certificate of ${extracted.cert_type}\nAwarded to: ${extracted.student_name}\nRoll: ${extracted.roll_no}\nFrom: ${extracted.issuer}\nPeriod: ${extracted.start_date} to ${extracted.end_date}\nCredential ID: ${extracted.credential_id}\nAuthorized Signature: ____________`;
  }
  if (kind === 'initial_name' || kind === 'typo_name') {
    return `This certifies that ${extracted.student_name} completed ${extracted.title} at ${extracted.issuer} (${extracted.roll_no}) from May to July 2026. Ref #${extracted.credential_id}.`;
  }
  return `Certificate of ${extracted.cert_type}\nName: ${extracted.student_name}\nRoll: ${extracted.roll_no}\nOrg: ${extracted.issuer}\nDates: ${extracted.start_date} to ${extracted.end_date}\nDuration: ${extracted.duration_weeks} weeks / ${extracted.duration_hours} hours\nID: ${extracted.credential_id}\nSigned by Director`;
}

function buildDataset(): CertificateRecord[] {
  const records: CertificateRecord[] = [];
  const types: CertType[] = ['internship', 'mooc', 'workshop', 'hackathon'];
  const duplicateTargets: { idx: number; hash: string; credId: string; issuer: string; type: CertType }[] = [];

  for (let i = 0; i < SCENARIO_PLAN.length; i++) {
    const kind = SCENARIO_PLAN[i];
    const student = SYNTHETIC_ROSTER[i % SYNTHETIC_ROSTER.length];
    const certType = i === 0 ? 'internship' : types[i % types.length];
    const idNum = String(i + 1).padStart(3, '0');
    const certId = `CERT-2026-${idNum}`;
    const titles = TITLES[certType];
    const title = titles[i % titles.length];

    let issuer = APPROVED_BY_TYPE[certType][i % APPROVED_BY_TYPE[certType].length];
    if (kind === 'unapproved') issuer = UNAPPROVED_ISSUERS[i % UNAPPROVED_ISSUERS.length];

    const dates = buildDatePair(kind, certType, i);
    const credPrefix = certType === 'internship' ? 'INT' : certType === 'mooc' ? 'NP' : certType === 'hackathon' ? 'HK' : 'WS';
    let credId = `${credPrefix}-26-${String(4100 + i * 7)}`;
    let sha = fakeHash(1000 + i * 31);

    let studentName = student.fullName;
    if (kind === 'initial_name') {
      const [fn, ...rest] = student.fullName.split(' ');
      studentName = `${fn[0]}. ${rest.join(' ')}`;
    } else if (kind === 'typo_name') {
      studentName = student.fullName.replace('a', 'e').replace('i', 'y');
    } else if (kind === 'mismatch_roll') {
      studentName = 'Prashanth Rao';
    }

    let sigPresent = true;
    let sealPresent = i % 3 !== 1;
    let imgQuality: ImageQuality = i % 5 === 2 ? 'tilted' : i % 7 === 4 ? 'compressed' : 'clean';
    let confidence = 0.91 + (i % 8) * 0.01;
    const faults: string[] = [];
    let expectedVerdict: Verdict = 'PASS_CANDIDATE';

    if (kind === 'missing_sig') {
      sigPresent = false;
      sealPresent = false;
      confidence = 0.78;
      faults.push('missing_signature');
      expectedVerdict = 'NEEDS_REVIEW';
    } else if (kind === 'initial_name') {
      confidence = 0.86;
      faults.push('name_initial');
      expectedVerdict = 'NEEDS_REVIEW';
    } else if (kind === 'typo_name') {
      confidence = 0.82;
      faults.push('name_typo');
      expectedVerdict = 'NEEDS_REVIEW';
    } else if (kind === 'short_duration') {
      faults.push('short_duration');
      expectedVerdict = 'DEFICIENCY_FLAGGED';
    } else if (kind === 'blurry') {
      imgQuality = 'blurry';
      confidence = 0.64;
      faults.push('blurry_scan');
      expectedVerdict = 'NEEDS_REVIEW';
    } else if (kind === 'cropped') {
      imgQuality = 'cropped';
      confidence = 0.71;
      faults.push('cropped_edge');
      expectedVerdict = 'NEEDS_REVIEW';
    } else if (kind === 'unapproved') {
      faults.push('unapproved_issuer');
      expectedVerdict = 'NEEDS_REVIEW';
    } else if (kind === 'expired') {
      faults.push('outside_ay_window');
      expectedVerdict = 'DEFICIENCY_FLAGGED';
    } else if (kind === 'mismatch_roll') {
      faults.push('name_mismatch');
      expectedVerdict = 'DEFICIENCY_FLAGGED';
    } else if (kind === 'duplicate') {
      const target = duplicateTargets[0] ?? {
        idx: 1,
        hash: records[1]?.sha256Short ?? sha,
        credId: records[1]?.extracted.credential_id ?? credId,
        issuer: records[1]?.extracted.issuer ?? issuer,
        type: records[1]?.extracted.cert_type ?? certType,
      };
      sha = target.hash;
      credId = target.credId;
      issuer = target.issuer;
      faults.push('duplicate_submission');
      expectedVerdict = 'DEFICIENCY_FLAGGED';
    } else if (kind === 'v2_ocr_miss') {
      faults.push('heavy_watermark', 'handwritten_name');
      expectedVerdict = 'PASS_CANDIDATE';
    } else if (kind === 'v2_sig_fp') {
      faults.push('stamp_near_sig_box');
      expectedVerdict = 'NEEDS_REVIEW';
    }

    if (kind === 'clean' && duplicateTargets.length < 3) {
      duplicateTargets.push({ idx: i, hash: sha, credId, issuer, type: certType });
    }

    const gtFields: ExtractedFields = {
      student_name: kind === 'v2_ocr_miss' ? student.fullName : studentName,
      roll_no: student.rollNo,
      issuer,
      cert_type: certType,
      title,
      start_date: dates.start,
      end_date: dates.end,
      duration_weeks: dates.weeks,
      duration_hours: dates.hours,
      credential_id: credId,
      signature_present: kind === 'v2_sig_fp' ? false : sigPresent,
      seal_present: sealPresent,
      image_quality: imgQuality,
      confidence: Number(Math.min(0.99, confidence).toFixed(2)),
    };

    // Realistically inject 4 honest extraction errors in v2 (out of 56 cases)
    const extractedFields: ExtractedFields = { ...gtFields };
    if (kind === 'v2_ocr_miss') {
      extractedFields.student_name = `${student.fullName.split(' ')[0]} X.`;
      extractedFields.confidence = 0.69;
    } else if (kind === 'v2_sig_fp') {
      extractedFields.signature_present = true; // stamp misread as signature
      extractedFields.confidence = 0.85;
    }

    const ext = i % 3 === 0 ? 'pdf' : i % 3 === 1 ? 'jpg' : 'png';
    const mime =
      ext === 'pdf' ? 'application/pdf' : ext === 'jpg' ? 'image/jpeg' : 'image/png';
    const day = String(1 + (i % 19)).padStart(2, '0');
    const hour = String(9 + (i % 9)).padStart(2, '0');
    const min = String((i * 11) % 60).padStart(2, '0');

    records.push({
      id: certId,
      batchId: certType === 'internship' ? 'BATCH-INT-01' : certType === 'mooc' ? 'BATCH-MOOC-02' : 'BATCH-ACT-03',
      fileName: `${student.rollNo}_${certType}_${idNum}.${ext}`,
      mimeType: mime,
      sha256Short: sha,
      uploadedAt: `2026-12-${day}T${hour}:${min}:00Z`,
      source: i % 4 === 0 ? 'drive_drop' : i % 7 === 0 ? 'manual_upload' : 'google_form',
      visualVariant: {
        rotationDeg: imgQuality === 'tilted' ? (i % 2 === 0 ? -3.2 : 2.6) : kind === 'blurry' ? -1.4 : 0,
        blurPx: kind === 'blurry' ? 1.8 : 0,
        contrast: imgQuality === 'compressed' ? 0.92 : 1,
        cropHint: kind === 'cropped',
        accentHex: ACCENTS[i % ACCENTS.length],
      },
      rawOcrText: makeRawOcrText(kind, gtFields),
      extracted: extractedFields,
      groundTruth: {
        ...gtFields,
        expectedVerdict,
      },
      injectedFaults: faults,
      decision: i === 1 ? 'APPROVED' : 'PENDING',
      decisionNote: i === 1 ? 'Verified directly against NPTEL portal ID.' : '',
      decidedBy: i === 1 ? 'Dr. S. Padmaja (Faculty Coordinator)' : undefined,
      decidedAt: i === 1 ? '2026-12-22T14:18:00Z' : undefined,
    });
  }

  return records;
}

export const INITIAL_CERTIFICATES: CertificateRecord[] = buildDataset();

export const INITIAL_SHEET_ROWS: SheetSyncRow[] = [
  {
    id: 'ROW-901',
    certId: 'CERT-2026-002',
    rollNo: 'SYN-202',
    issuer: 'Coursera',
    certType: 'mooc',
    verdict: 'PASS_CANDIDATE',
    facultyDecision: 'APPROVED',
    note: 'Verified directly against portal ID.',
    syncedAt: '2026-12-22T14:18:12Z',
    status: 'SYNCED',
  },
];

export const INITIAL_GMAIL_DRAFTS: GmailDraftItem[] = [];

export const INITIAL_LLM_LOGS: LlmCallLog[] = [
  {
    id: 'CALL-8821',
    timestamp: '2026-12-23T11:42:08Z',
    certId: 'CERT-2026-001',
    model: 'gemini-2.5-flash-vision',
    promptVersion: 'v2_vision_json',
    latencyMs: 1480,
    inputTokens: 1320,
    outputTokens: 214,
    costUsd: 0.00058,
    status: 'OK',
    retries: 0,
    piiMasked: true,
    note: 'Structured JSON valid; signature_present=false flagged',
  },
  {
    id: 'CALL-8822',
    timestamp: '2026-12-23T11:42:14Z',
    certId: 'CERT-2026-006',
    model: 'gemini-2.5-flash-vision',
    promptVersion: 'v2_vision_json',
    latencyMs: 2840,
    inputTokens: 1590,
    outputTokens: 228,
    costUsd: 0.00068,
    status: 'RETRY_OK',
    retries: 1,
    piiMasked: true,
    note: 'Retry #1 after transient 429; low-res JPEG marked blurry',
  },
  {
    id: 'CALL-8823',
    timestamp: '2026-12-23T11:42:19Z',
    certId: 'CERT-2026-011',
    model: 'gemini-2.5-flash-vision',
    promptVersion: 'v2_vision_json',
    latencyMs: 1620,
    inputTokens: 1410,
    outputTokens: 196,
    costUsd: 0.00059,
    status: 'OK',
    retries: 0,
    piiMasked: true,
    note: 'Cropped corner detected; confidence=0.71',
  },
  {
    id: 'CALL-8824',
    timestamp: '2026-12-23T11:42:25Z',
    certId: 'CERT-2026-005',
    model: 'gemini-2.5-flash-vision',
    promptVersion: 'v2_vision_json',
    latencyMs: 1290,
    inputTokens: 1280,
    outputTokens: 205,
    costUsd: 0.00055,
    status: 'OK',
    retries: 0,
    piiMasked: true,
    note: 'Exact duplicate SHA-256 caught by Python layer',
  },
  {
    id: 'CALL-8825',
    timestamp: '2026-12-23T11:42:31Z',
    certId: 'CERT-2026-003',
    model: 'gemini-2.5-flash-vision',
    promptVersion: 'v2_vision_json',
    latencyMs: 1510,
    inputTokens: 1360,
    outputTokens: 210,
    costUsd: 0.00058,
    status: 'OK',
    retries: 0,
    piiMasked: true,
    note: 'Initialed name passed to fuzzy roster review',
  },
  {
    id: 'CALL-8826',
    timestamp: '2026-12-23T11:42:38Z',
    certId: 'CERT-2026-051',
    model: 'gemini-2.5-flash-vision',
    promptVersion: 'v2_vision_json',
    latencyMs: 2190,
    inputTokens: 1480,
    outputTokens: 189,
    costUsd: 0.00061,
    status: 'SCHEMA_ERROR',
    retries: 2,
    piiMasked: true,
    note: 'Malformed date string fallback triggered; routed to manual review',
  },
];

export const CLEANING_RULES_LOG = [
  { id: 'CLN-01', rule: 'EXIF orientation normalization', detail: 'Auto-rotate mobile JPEGs using EXIF tags before vision extraction.' },
  { id: 'CLN-02', rule: 'SHA-256 pre-deduplication', detail: 'Hash raw uploaded bytes to detect identical re-submissions before incurring LLM cost.' },
  { id: 'CLN-03', rule: 'Date format canonicalization', detail: 'Convert "12 May 26", "12/05/2026", and "May 12, 2026" to strict ISO YYYY-MM-DD.' },
  { id: 'CLN-04', rule: 'PII redaction prior to logging', detail: 'Mask student emails, roll numbers, and phone strings in structured logs and error traces.' },
  { id: 'CLN-05', rule: 'Image quality & crop gate', detail: 'Flag low-resolution, blurry, or corner-cropped uploads for human side-by-side inspection.' },
];
