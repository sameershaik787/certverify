<div align="center">

# CertiVerify

**AI reads the certificate. Deterministic Python checks the rules. A human coordinator makes every final call.**

*An FDE-style certificate verification workbench built for college department faculty coordinators.*

[![Phase 2](https://img.shields.io/badge/Milestone-Phase%202%20Complete-2563eb?style=flat-square)](https://github.com/sameershaik787/certverify)
[![Backend](https://img.shields.io/badge/Backend-FastAPI%20%2B%20Pydantic%20v2-0f766e?style=flat-square)](#repository-map)
[![Frontend](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript%20%2B%20Vite-1d4ed8?style=flat-square)](#repository-map)
[![Tests](https://img.shields.io/badge/pytest-9%2F9%20passed-16a34a?style=flat-square)](#measured-evaluation-results)
[![Data Safety](https://img.shields.io/badge/Repo%20Data-100%25%20Synthetic%20%2F%20No%20PII-475569?style=flat-square)](#security-guardrails--known-limitations)
[![CI](https://img.shields.io/badge/CI-GitHub%20Actions%20%2B%20Docker-334155?style=flat-square)](#quick-start-under-10-minutes)

[Problem & Solution](#problem--solution) · [Architecture Diagrams](#architecture-diagrams) · [Phase 2 Features](#end-to-end-phase-2-functionalities) · [Source Spotlight](#source-code-spotlight) · [Measured Evals](#measured-evaluation-results) · [Quick Start](#quick-start-under-10-minutes)

</div>

---

## Problem & Solution

Every semester, college faculty coordinators manually verify dozens to hundreds of **internship letters, MOOC/NPTEL completions, workshops, hackathons, and vendor certifications** (Oracle, AWS, Google Cloud, Microsoft, Coursera). Files arrive as tilted phone photos, compressed WhatsApp images, and varied PDF layouts—making manual verification slow, inconsistent, and error-prone.

| Before CertiVerify | With CertiVerify (Phase 2) |
| --- | --- |
| Open every PDF/photo one by one and copy details into a sheet | Upload via web UI (or Drive/Form intake) with instant side-by-side preview |
| Fixed regex breaks on varied layouts, abbreviations & blurry scans | Dual-engine extraction: **Gemini Vision JSON** + **local Windows Media OCR** fallback |
| Easy to miss short durations, duplicate IDs, or expired academic years | **Deterministic Python rule engine** (no LLM math) with policy `v2.3` (**130 verified issuers**) |
| External vendor certs (Oracle/AWS) fail checks needing roll no or date ranges | Supports **single issue dates**, **omitted roll numbers**, and name-based lookup |
| Typing repetitive rejection/re-upload emails from scratch | Clicking **Reject** or **Request Re-upload** opens a **pre-filled email composer** ready to send via **SMTP / Gmail** |
| Risk of accidental auto-emails or leaked student PII | **Explicit human approval gate**, `Send Mail` only on click, and **PII masking** in all logs |
| Ad-hoc testing corrupts benchmark accuracy | **Strict eval isolation:** live uploads (`isEvalCase=False`) never touch the frozen **56-case** eval set |

---

## Architecture Diagrams

### 1. End-to-End System Architecture

```mermaid
flowchart LR
    U["Faculty Coordinator (Browser)"] --> UI["React + TypeScript Approval UI"]
    UI -->|"Bearer token / Google GIS"| API["FastAPI Backend (:8000)"]

    subgraph Ingest["1. Ingestion & Storage"]
        API --> VAL["MIME / 10 MB Validation + SHA-256"]
        VAL --> FS["Local Uploads (gitignored)"]
        VAL --> DB["SQLite WAL Database"]
    end

    subgraph Extract["2. Dual-Engine Extraction"]
        VAL --> CHK{"GEMINI_API_KEY set?"}
        CHK -->|"Yes"| GEM["Gemini Vision (JSON Schema + Retries)"]
        CHK -->|"No (Windows)"| OCR["Local Windows Media OCR + Ink Check"]
        CHK -->|"No (Linux)"| MAN["Honest Manual Fallback"]
    end

    subgraph Rules["3. Deterministic Policy Engine (No LLM Math)"]
        GEM --> RE["rule_engine.py (Policy v2.3)"]
        OCR --> RE
        MAN --> RE
        RE --> WL["130 Verified Issuers Whitelist"]
        RE --> DUP["SHA-256 & Credential ID Dedupe"]
        RE --> DATE["ISO Date Range & Single Issue-Date Check"]
    end

    subgraph Outputs["4. Human-Gated Outputs"]
        RE --> UI
        UI -->|"Approve"| SHEET["Master Google Sheet Ledger + CSV Export"]
        UI -->|"Reject / Re-upload"| MAIL["Ready-to-Send Mail Composer"]
        MAIL -->|"Explicit Send Mail Click"| SMTP["SMTP / Gmail API / Open in Gmail"]
    end

    GEM --> LOG["PII-Masked Extraction Log (Latency, Tokens, Cost)"]
    OCR --> LOG
```

### 2. Phase 2 Request Lifecycle (Upload → Verify → Decide → Deliver)

```mermaid
sequenceDiagram
    actor C as Faculty Coordinator
    participant UI as Approval Workbench
    participant API as FastAPI Server
    participant EX as Extractor (Gemini / Local OCR)
    participant RE as Deterministic Rule Engine
    participant DB as SQLite WAL
    participant M as SMTP / Gmail

    C->>UI: Upload PDF / JPG / PNG certificate
    UI->>API: POST /api/certificates/upload (Bearer token)
    API->>API: Validate type/size & compute SHA-256
    API->>EX: Extract structured fields (retries + schema check)
    EX-->>API: ExtractedFields + PII-masked call log
    API->>RE: Evaluate against Policy v2.3 (130 issuers)
    RE-->>API: RuleCheckResult[] + Verdict
    API->>DB: Save record (isEvalCase=False) & log telemetry
    API-->>UI: Return record + real preview URL + rule trace

    alt Coordinator edits any OCR field
        C->>UI: Fix typo / toggle signature
        UI->>RE: Instant live re-evaluation
    end

    alt Approve
        C->>UI: Click Approve
        UI->>API: POST /api/certificates/{id}/decision (APPROVED)
        API->>DB: Queue row in Master Google Sheet Ledger
    else Reject or Request Re-upload
        C->>UI: Click Reject / Request Re-upload
        UI->>API: Save decision + open Email Composer
        Note over C,UI: Subject, summary & re-upload steps pre-filled
        C->>UI: Click Send Mail
        UI->>API: POST /api/mail/send
        API->>M: Deliver via SMTP / Gmail API (or compose fallback)
        M-->>UI: Delivery status logged in Outbox
    end
```

### 3. Certificate Verdict & Action State Machine

```mermaid
stateDiagram-v2
    [*] --> UPLOADED
    UPLOADED --> EXTRACTED : Vision AI or Local OCR
    EXTRACTED --> RULE_EVALUATED : Pure Python Policy v2.3

    RULE_EVALUATED --> PASS_CANDIDATE : 0 failures, 0 warnings
    RULE_EVALUATED --> NEEDS_REVIEW : warnings only
    RULE_EVALUATED --> DEFICIENCY_FLAGGED : 1 or more blocking fails

    PASS_CANDIDATE --> APPROVED : Faculty clicks Approve
    NEEDS_REVIEW --> APPROVED : Verified visually
    NEEDS_REVIEW --> REUPLOAD_REQUESTED : Opens Email Composer
    DEFICIENCY_FLAGGED --> REUPLOAD_REQUESTED : Opens Email Composer
    DEFICIENCY_FLAGGED --> REJECTED : Opens Email Composer

    APPROVED --> SHEET_LOGGED : Queued & CSV exportable
    REUPLOAD_REQUESTED --> MAIL_SENT : Explicit Send Mail click
    REJECTED --> MAIL_SENT : Explicit Send Mail click
    MAIL_SENT --> SHEET_LOGGED
```

---

## End-to-End Phase 2 Functionalities

1. **Authentication & Google Sign-In**
   - Supports **Continue with Google** (Google Identity Services ID-token verification via `POST /api/auth/google` checking `aud`, `email_verified`, and optional `GOOGLE_ALLOWED_DOMAINS`).
   - Fail-closed **HMAC-SHA256 Bearer token** middleware protects every `/api/*` endpoint (except `/api/health` and login routes).
   - Email/password demo fallback stays available for local testing.

2. **Real File Upload & Eval Benchmark Isolation**
   - Drag-and-drop modal accepts real **PDF, JPG, and PNG** files (up to 10 MB), hashes raw bytes with **SHA-256**, and stores uploads under gitignored `backend/data/uploads/`.
   - Uploaded documents render live inside the Side-by-Side **Preview** canvas (zoom, rotate `90°`, `Reset View`).
   - Every upload is saved with `isEvalCase = False`, keeping the frozen **56-case Phase 1 eval benchmark** unpolluted.

3. **Dual-Engine Structured Extraction**
   - **Live Mode (`GEMINI_API_KEY` set):** Gemini Vision REST API with strict `responseSchema` JSON output, exponential backoff retries on `429`/`5xx`, Pydantic validation, and exact token/latency/cost tracking.
   - **Local Offline Mode (Windows, zero API key):** Built-in **Windows Media OCR** (`System.Runtime.WindowsRuntime` stream decoder) + Pillow lower-quadrant signature ink density check automatically extracts `student_name`, `issuer`, `cert_type`, `title`, `end_date`, `credential_id`, `signature_present`, and `seal_present`.
   - **Manual Fallback (Linux without key):** Transparently flags blank editable fields (`FALLBACK_MANUAL`) instead of fabricating fake values.

4. **Production-Calibrated Deterministic Rule Engine (`Policy v2.3`)**
   - Zero LLM math—every check executes in pure Python:
     - **Roster & Name Matching:** Levenshtein similarity + initial expansion (`R. Kumar` ↔ `Rahul Kumar`), plus **name-based fallback** when external vendor certs omit roll numbers.
     - **Dates & Duration:** Handles both **date-range internships** (min weeks) and **single-issue-date vendor certifications** (Oracle, AWS, Google, Microsoft) within the academic-year window.
     - **Duplicate Detection:** `SHA-256` file hash and normalized `(issuer, credential_id)` check—isolated between live uploads and eval cases.
     - **Approved Issuer Whitelist (130 unique issuers):** Searchable list spanning global cloud/AI/cyber vendors (Oracle, AWS, Google, Microsoft, OpenAI Academy, Anthropic, Databricks, Red Hat, CompTIA, ISC2…), top recruiters (TCS iON, Infosys, Wipro, Accenture, Deloitte, Zoho, Razorpay…), MOOCs (NPTEL, SWAYAM, Coursera, edX…), and premier institutes (MIT, Stanford, Harvard, IITs, IISc, ISRO, DRDO).
     - **Visual Guardrails:** Signature presence, scan quality (`blurry` / `cropped`), and extraction confidence thresholds with modern sliders & toggle switch.

5. **Modern Human-in-the-Loop Approval Workbench**
   - Slim `68px` icon-rail sidebar + crisp light SaaS workspace.
   - Side-by-side **Preview** + **Extracted Fields** key-value rows featuring inline green ✓ / amber ! / red × status icons, **3-column `Rule Check Flags`**, tabs for **Rule Details** and **Raw OCR**, keyboard shortcuts (`J`/`K` navigate, `A` approve, `R` request re-upload), and bold **Approve / Reject / Request Re-upload** actions.
   - Editing any extracted field re-runs the deterministic rule engine instantly in place.

6. **Instant Ready-to-Send Email Composer**
   - Clicking **Reject** or **Request Re-upload** immediately opens a pre-filled composer containing:
     - Editable **To** address, certificate-specific **Subject**, summary (reference ID, title, issuer, credential ID), plain-English flagged reasons, coordinator note, and **step-by-step instructions to re-upload / reappear**.
   - **Delivery modes:**
     - **Send Mail (`POST /api/mail/send`):** Real background delivery via **SMTP** (e.g., Gmail App Password loaded automatically from `.env`) or **Gmail API** (`GOOGLE_ACCESS_TOKEN`).
     - **Open in Gmail:** Zero-config one-click fallback that opens Gmail compose pre-filled with To, Subject, and Body.

7. **Master Google Sheet Ledger, CSV Export & Observability**
   - Approval-gated ledger displaying `ROLL NO`, `STUDENT NAME`, `ISSUER / TYPE`, `DECISION`, `RULE CODES`, `AUDIT NOTE`, and `TIMESTAMP`.
   - One-click **Export CSV** downloads RFC-4180 escaped `Master_Certificate_Verification_Sheet.csv`.
   - **PII-Masked Extraction Log** records per-call `latencyMs`, `tokens`, `est_cost`, `retries`, and `status` with emails, Indian phone numbers, and roll numbers scrubbed before logging.

---

## Repository Map

> *Curated structure only — full source files are kept modular in the repo; `.env`, `*.db`, and `backend/data/uploads/` are strictly gitignored.*

```text
certverify/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI routes, HMAC & Google GIS auth, SPA serving
│   │   ├── config.py            # Zero-dependency .env auto-loader & typed settings
│   │   ├── schemas.py           # Strict Pydantic v2 domain & API models
│   │   ├── rule_engine.py       # Pure Python deterministic verification rules
│   │   ├── approved_issuers.py  # 130 unique verified companies, MOOCs & institutes
│   │   ├── extractor.py         # Gemini Vision JSON extractor + retry/backoff
│   │   ├── local_ocr.py         # Offline Windows Media OCR + signature ink heuristic
│   │   ├── integrations.py      # Explicit-click SMTP / Gmail API & Google Sheets
│   │   ├── eval_runner.py       # Frozen 56-case v1 vs v2 benchmark scorer
│   │   ├── pii.py               # Email / phone / roll-no redaction before logging
│   │   ├── db.py                # SQLite WAL persistence + non-destructive issuer merge
│   │   └── seed_data.py         # 100% synthetic eval cases & roster generator
│   ├── tests/
│   │   ├── test_rule_engine.py  # Unit tests (Oracle cert, initials, dupes, PII)
│   │   └── test_api.py          # Auth, upload isolation & mail delivery tests
│   └── requirements.txt
├── src/
│   ├── App.tsx                  # Workspace state, API hydration & composer wiring
│   ├── api.ts                   # Typed REST client
│   ├── engine/                  # Mirrored client rule engine & eval runner
│   ├── components/
│   │   ├── Sidebar.tsx          # Modern 68px icon-rail navigation
│   │   ├── TopBar.tsx           # Search, Upload CTA, API status, notifications
│   │   ├── CertificateCanvas.tsx# Real PDF/image viewer + synthetic doc renderer
│   │   ├── UploadModal.tsx      # Drag-and-drop PDF/JPG/PNG uploader
│   │   ├── EmailComposerModal.tsx# Ready-to-send Reject/Re-upload composer
│   │   └── CommandPalette.tsx   # Ctrl+K quick jump
│   └── pages/
│       ├── LoginView.tsx        # Google Sign-In + email/password fallback
│       ├── OverviewPage.tsx     # Executive KPIs, queue preview & type breakdown
│       ├── ReviewPage.tsx       # Side-by-side Human-in-the-Loop Approval UI
│       ├── QueuePage.tsx        # Filterable verification table
│       ├── BatchesEvalPage.tsx  # Phase 1 eval comparison & honest failures
│       ├── RulesPage.tsx        # Policy editor, sliders & searchable 130 issuers
│       └── LogsIntegrationsPage.tsx # Master Sheet CSV export, mail outbox & logs
├── Dockerfile                   # Multi-stage Node + Python 3.12 container
├── docker-compose.yml           # Single-command local/server run
├── .github/workflows/ci.yml     # pytest + tsc + Vite build + docker build check
├── .env.example                 # Safe blank template (no secrets!)
├── start.bat                    # One-click Windows launcher (:8000)
└── README.md
```

---

## Source Code Spotlight

Selected key excerpts illustrating **why** the architecture avoids common LLM pitfalls (not dumping full source files):

### 1. Single Issue Date vs. Date Range — `backend/app/rule_engine.py`
Real vendor credentials (Oracle, AWS, Google, Microsoft) print one issue date and often omit college roll numbers. Treating them like 8-week internships causes false `DATE_INVALID` / `SHORT_DURATION` rejections.

```python
elif e_dt and not s_dt:
    # Single Issue Date (standard for Oracle, AWS, Google, Microsoft certs)
    in_window = not (ws and we and (e_dt < ws or e_dt > we))
    if not in_window:
        checks.append(RuleCheckResult(
            code="OUTSIDE_AY_WINDOW",
            label="Issue Date",
            status="fail",
            detail=f"Issued {f.end_date}, outside AY {rules.academicYear}.",
            blocking=True,
        ))
    else:
        checks.append(RuleCheckResult(
            code="ISSUE_DATE_VALID",
            label="Issue Date",
            status="pass",
            detail=f"Valid issue date {f.end_date} within AY {rules.academicYear}.",
            blocking=False,
        ))
```

### 2. PII Redaction Before Logging — `backend/app/pii.py`

```python
_EMAIL_RE = re.compile(r"\b([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")
_PHONE_RE = re.compile(r"\b(?:\+?91[\s-]?)?[6-9]\d{9}\b")
_ROLL_RE = re.compile(r"\b([A-Z]{2,5})-(\d{2,4})\b")

def redact_text(text: str) -> str:
    if not text:
        return ""
    out = _EMAIL_RE.sub(r"\1***@\2", text)
    out = _PHONE_RE.sub("[PHONE_REDACTED]", out)
    return _ROLL_RE.sub(r"\1-***", out)
```

### 3. Explicit Human-Clicked Mail Delivery — `backend/app/integrations.py`

```python
def send_email_approved(to_email: str, subject: str, body: str, settings: Settings):
    msg = EmailMessage()
    msg["To"], msg["Subject"] = to_email, subject
    msg["From"] = settings.smtp_from or settings.smtp_user or settings.demo_faculty_email
    msg.set_content(body)

    if settings.smtp_user and settings.smtp_password:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
            server.starttls()
            server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(msg)
        return True, "smtp", None, f"Email delivered to {to_email}."
```

### 4. Key API Endpoints — `backend/app/main.py`

| Method | Endpoint | Auth | Purpose |
| --- | --- | :---: | --- |
| `GET` | `/api/health` | Public | Reports `extractorMode`, `mailSendMode`, `googleClientId` |
| `POST` | `/api/auth/login` | Public | Email/password login returning HMAC Bearer token |
| `POST` | `/api/auth/google` | Public | Verifies Google GIS ID token & issues session token |
| `GET` | `/api/state` | Bearer | Returns records, roster, policy `v2.3`, ledger, drafts, logs & evals |
| `POST` | `/api/certificates/upload` | Bearer | Real PDF/JPG/PNG upload → SHA-256 → extract → rule check (`isEvalCase=False`) |
| `GET` | `/api/files/{cert_id}` | Bearer | Streams uploaded certificate securely to Preview canvas |
| `PATCH` | `/api/certificates/{cert_id}/fields` | Bearer | Persists coordinator edits & re-evaluates rules |
| `POST` | `/api/certificates/{cert_id}/decision` | Bearer | Saves `APPROVED` / `REJECTED` / `REUPLOAD_REQUESTED` & queues sheet row |
| `POST` | `/api/mail/send` | Bearer | Sends pre-filled email via SMTP / Gmail API only after human click |
| `PUT` | `/api/policy` | Bearer | Updates versioned thresholds & 130-issuer whitelist |
| `POST` | `/api/evals/run` | Bearer | Re-scores frozen 56-case Phase 1 benchmark |

---

## Measured Evaluation Results

Computed directly by `backend/app/eval_runner.py` on **n = 56 frozen synthetic certificates** under **Policy `v2.3`** (130 verified issuers):

| Metric | `v1_regex` Baseline | `v2_vision_json` + Python Rules |
| --- | :---: | :---: |
| Structured field accuracy (7 core fields) | `59.2%` | **`99.0%`** |
| End-to-end verdict exact match | `25.0%` | **`92.9%`** |
| Deficiency recall (bad certs caught) | `100.0%` | **`100.0%`** |
| Total verdict mismatches | `42 / 56` | **`4 / 56`** |
| False passes *(bad cert marked compliant)* | `0` *(fails safe on broken parse)* | **`2`** *(honest stamp FP cases)* |

**Why the 4 remaining v2 mismatches happen (honest failure analysis):**
- `2` cases where a heavy watermark / handwritten name reduced OCR name accuracy.
- `2` cases where an institutional stamp sat close to an empty signature line (false positive on `signature_present`).

---

## Security, Guardrails & Known Limitations

* **Zero real PII in repo:** All seeded records (`SYN-201`–`SYN-242`, `CERT-2026-001`–`056`) are synthetic. `.gitignore` blocks `.env`, `*.db`, `backend/data/`, `uploads/`, and credentials.
* **No silent auto-sending:** Reject/Re-upload emails require an explicit click on **Send Mail** inside the pre-filled composer.
* **Local OCR nuance:** On Windows without `GEMINI_API_KEY`, built-in Windows Media OCR handles clean certificates accurately but can occasionally swap visually similar characters (e.g., `O` vs `0`) in dense alphanumeric IDs. Enabling `GEMINI_API_KEY` improves accuracy further, and all fields remain editable inline.
* **Demo roster scope:** Live uploads from students outside the synthetic `SYN-201`–`242` roster trigger an informational `EXTERNAL_VENDOR_NAME_CHECK` warning rather than a false rejection.

---

## Quick Start (Under 10 Minutes)

### Option 1 — One-Click (Windows)
Double-click **`start.bat`**, then open **`http://localhost:8000`**.

### Option 2 — Local Dev (Hot Reload)
```powershell
# Terminal 1 — FastAPI backend (auto-loads .env!)
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Terminal 2 — React UI (http://localhost:5173, proxies /api -> :8000)
cd ..
npm install
npm run dev
```

### Option 3 — Docker
```powershell
docker compose up --build
# Open http://localhost:8000
```

### Optional `.env` Configuration (copy from `.env.example`)
| Variable | Required? | Effect |
| --- | :---: | --- |
| `CERTIVERIFY_AUTH_SECRET` | Prod | Secret key for signing Bearer session tokens |
| `GEMINI_API_KEY` | Optional | Enables live Gemini Vision JSON extraction (otherwise local Windows OCR runs) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` | Optional | Enables 1-click SMTP email delivery (use a **16-char Google App Password**, never your login password) |
| `GOOGLE_CLIENT_ID` | Optional | Activates official **Continue with Google** sign-in |
| `GOOGLE_ALLOWED_DOMAINS` | Optional | Restricts Google Sign-In to specific domains (e.g., `college.edu`) |
| `GOOGLE_ACCESS_TOKEN` / `GOOGLE_SHEET_ID` | Optional | Enables direct Google Sheets append & Gmail API sending |

### Run Verification Tests
```powershell
# Backend unit & API tests (9/9 passing)
cd backend
$env:PYTHONPATH="."; pytest -v

# Frontend typecheck & production build
cd ..
npm run typecheck
npm run build
```

---

<sub>**Project note:** *CertiVerify (FDE-style, built for a college department faculty coordinator)* — designed and built as a 3-week end-to-end applied AI capstone covering discovery, messy data, evals, guardrails, human-in-the-loop UX, and deployment readiness.</sub>
