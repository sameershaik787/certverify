# CertiVerify

> **FDE-style capstone project** — Human-in-the-loop **College Certificate Verification Workbench** with a **Student Portal**, **Hybrid Policy RAG**, **AI Pre-Check Suggestions**, **Deterministic Rule Engine (`Policy v2.3`, 130 issuers)**, **56-case Eval Suite**, and **Approval-Gated Auto-Email Binding**.

[![CI](https://github.com/sameershaik787/certverify/actions/workflows/ci.yml/badge.svg)](https://github.com/sameershaik787/certverify/actions/workflows/ci.yml)
![Stack](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript%20%2B%20Vite-2563eb)
![Backend](https://img.shields.io/badge/Backend-FastAPI%20%2B%20Pydantic%20v2%20%2B%20SQLite-16a34a)
![Tests](https://img.shields.io/badge/pytest-21%20passed-059669)
![Policy](https://img.shields.io/badge/Policy-v2.3%20%C2%B7%20130%20Approved%20Issuers-7c3aed)

---

## Table of Contents
1. [Problem & Solution](#1-problem--solution)
2. [System Architecture](#2-system-architecture)
3. [Complete Feature Walkthrough (Both Portals)](#3-complete-feature-walkthrough-both-portals)
4. [Hybrid Policy RAG & AI Pre-Check Engine](#4-hybrid-policy-rag--ai-pre-check-engine)
5. [Deterministic Rule Engine (`Policy v2.3`)](#5-deterministic-rule-engine-policy-v23)
6. [Measured Evaluation Benchmark (`v1` vs `v2`)](#6-measured-evaluation-benchmark-v1-vs-v2)
7. [Security, RBAC & PII Protection](#7-security-rbac--pii-protection)
8. [Project Structure (`frontend/`, `backend/`, `docs/`)](#8-project-structure)
9. [Quick Start (Local, One-Click & Docker)](#9-quick-start)
10. [Environment Variables](#10-environment-variables)
11. [Key API Endpoints](#11-key-api-endpoints)
12. [Verification & CI Pipeline](#12-verification--ci-pipeline)
13. [Documentation & Submission Pack](#13-documentation--submission-pack)
14. [Known Limitations & Honest Notes](#14-known-limitations--honest-notes)

---

## 1. Problem & Solution

### The Problem
Every semester, college departments and placement cells manually verify hundreds of messy student certificates (blurred mobile photos, tilted scans, missing signatures, single-date vendor badges like Oracle/AWS/Google, NPTEL PDFs, short internships, duplicate submissions) collected via Google Forms and Drive folders.
- Manual cross-checking against department rosters, policy PDFs, and spreadsheets is slow and error-prone.
- Students rarely understand *why* a submission was delayed or rejected until they receive a manual email.
- Blindly trusting an LLM to auto-reject or auto-email students risks hurting academic credits.

### The Proposed Solution
**CertiVerify** splits verification into **strictly separated AI extraction + deterministic Python rules + human approval**, serving both **Students** and **Faculty Coordinators** in one clean web app:
- **AI extracts, Python decides:** Vision LLM (or local Windows OCR / `pypdf` fallback) outputs strict Pydantic JSON; deterministic Python rules compute duration, academic-year window, duplicate detection, roster similarity, and issuer approval.
- **Policy RAG grounds every explanation:** Hybrid BM25 + TF-IDF retrieval cites exact `§` sections and page numbers from uploaded department policy PDFs/Markdown handbooks.
- **Human-in-the-loop by construction:** Clicking **Reject** or **Request Re-upload** pre-fills the composer with the student's **auto-bound login email**, rejection reasons, and resubmission steps — nothing is sent externally until a human clicks **Send Mail**.
- **Closed feedback loop:** Every student upload links to their account email (`ownerEmail`); sent notices mirror into their in-app **Mails & Notices** inbox with 1-click **Re-upload Fixed Copy** (`reuploadOfId`, immune to false duplicate flags).

---

## 2. System Architecture

```mermaid
flowchart LR
    subgraph Users["2-Role Access (RBAC)"]
        S["Student Portal<br/>Upload · AI Tips · To-Do · RAG · Mails"]
        F["Faculty Coordinator<br/>Workbench · Queue · Evals · Rules · Sheet"]
    end

    subgraph FE["frontend/ (React + TypeScript + Vite)"]
        UI["SPA · Slim 68px Icon Rail<br/>LoginView · StudentPortal · Approval UI"]
    end

    subgraph BE["backend/ (FastAPI + Pydantic v2)"]
        AUTH["Auth & RBAC<br/>HMAC JWT · Google OAuth"]
        EXT["Extractor<br/>Gemini Vision → Local OCR → Manual"]
        RULE["Rule Engine (Policy v2.3)<br/>130 Issuers · Single-Date Certs"]
        RAG["Hybrid Policy RAG<br/>BM25 + TF-IDF + pypdf"]
        COACH["Student AI Coach<br/>RAG-Cited Fix Tips"]
        PII["PII Redaction<br/>Emails · Phones · Roll Nos"]
        INT["Retried Integrations<br/>SMTP · Gmail API · Google Sheets"]
        DB[("SQLite WAL<br/>certs · sheets · drafts · llm_logs · inbox")]
    end

    S --> UI
    F --> UI
    UI -->|Bearer JWT| AUTH
    AUTH --> EXT
    EXT --> RULE
    RULE --> COACH
    RAG --> COACH
    RAG --> RULE
    EXT --> PII
    PII --> DB
    RULE --> DB
    F -->|Explicit Click-to-Send| INT
    INT --> DB
    DB -->|Mirrored Notice| S
```

### Real-Time Verification Flow
1. **Student logs in** (`Student Portal` tab) with their email, optional Full Name & Roll No — or Google Sign-In.
2. **Uploads PDF/JPG/PNG** (drag & drop or file picker) → auto-tagged with `ownerEmail`.
3. **Extraction runs:** Gemini Vision (if `GEMINI_API_KEY` set) → local Windows Media OCR / `pypdf` PDF text → honest blank manual fallback.
4. **Rule Engine + Policy RAG execute:** Produces pass/warn/fail checks and grounded **AI Pre-Check Suggestions** (`pass` / `tip` / `warning`) with exact `§` citations.
5. **Faculty reviews** in the side-by-side Approval Workbench (`Preview` + editable fields + `Policy RAG` tab + `Cite in note`).
6. **Faculty acts:**
   - **Approve** → Queues row to Master Google Sheet + mirrors approval notice into student inbox.
   - **Reject / Request Re-upload** → Opens pre-filled Mail Composer with **`To:` auto-filled** to `ownerEmail`. On clicking **Send Mail**, delivers via SMTP/Gmail API (or Gmail Compose fallback) and mirrors into student inbox.
7. **Student receives mail & To-Do task** → Clicks **Re-upload Fixed Copy** → links via `reuploadOfId` (skips false `DUPLICATE_CERT`).

---

## 3. Complete Feature Walkthrough (Both Portals)

### Shared 2-Role Login Page (`LoginView.tsx`)
- Crisp segmented role switcher: **Faculty Coordinator** | **Student Portal**.
- **Continue with Google** (Google Identity Services OAuth, activated when `GOOGLE_CLIENT_ID` is configured) with explicit `roleNotice` if a non-allowlisted account selects the Faculty tab.
- **Show / Hide Password** toggle, optional student `Full Name` & `Roll No` auto-fill fields, and live backend connection status indicator.

### Student Portal (`StudentPortalPage.tsx`)
| Screen | What It Does |
| :--- | :--- |
| **Student Dashboard** | 4 KPI cards (`Total Submitted`, `Pending Review`, `Approved`, `Action Needed`), pinned **Action Required** banner for rejected/re-upload certs, drag-and-drop upload card, To-Do readiness progress bar, instant **AI Pre-Check Suggestions**, recent submissions table, and latest mails widget. |
| **My Submissions** | Full personal table with `Resubmitted` pills, slide-over details drawer, 4-step status timeline (`Submitted → AI Check → Review → Final`), inline file preview, AI tips, and 1-click **Re-upload Fixed Copy**. |
| **To-Do Checklist** | Persistent per-student checklist (`localStorage` keyed by email) combining auto-generated rejection/re-upload tasks, AI coaching fixes, 5 pre-submission quality checks, and custom reminders. |
| **Policy Helper (RAG)** | Read-only handbook Q&A with preset question chips and grounded page-cited answers from `POST /api/rag/query`. |
| **Mails & Notices** | In-app mailbox displaying every `APPROVED`, `REJECTED`, and `REUPLOAD_REQUESTED` mail delivered to this student's login email, with unread dots, rule codes, policy citation pills, read tracking, and 1-click **Re-upload Fixed Copy**. |

### Faculty Coordinator Workbench
| Screen | What It Does |
| :--- | :--- |
| **Approval Workbench** (`ReviewPage.tsx`) | Side-by-side preview (zoom, 90° rotate, reset view, synthetic OCR boxes), editable extracted fields with inline check icons, 4 underline tabs (`Extracted Fields`, `Rules`, `Policy RAG` with **Cite in note**, `Raw OCR`), `Submitted by` / `Resubmitted` badges, 3-column **Rule Check Flags**, bold **Approve / Reject / Request Re-upload** actions, and keyboard shortcuts (`A`, `R`, `J`/`K`). |
| **Rejection Mail Composer** (`EmailComposerModal.tsx`) | Opens instantly on **Reject** or **Request Re-upload**. Auto-fills student `To:`, subject, flagged reasons, and re-upload steps. Supports **SMTP** (Gmail App Password), **Gmail API**, and **Open in Gmail** fallback. |
| **Verification Overview** (`OverviewPage.tsx`) | 4 clickable KPI cards (jump straight to Queue, Eval Suite, or Mail & Logs), priority verification queue, and certificate-type distribution bars. |
| **Review Queue** (`QueuePage.tsx`) | Searchable, filterable table (`All`, `Pending`, `Deficiency`, `Needs review`, `Pass candidate`, `Reviewed`) with confidence bars, type filters, `Resubmitted` pills, and student `ownerEmail` labels. |
| **Batches & Eval Suite** (`BatchesEvalPage.tsx`) | Live `POST /api/evals/run` scorer comparing `v1_regex` vs `v2` structured + rules on 56 frozen cases, false-pass safety counter, 4 honest remaining mismatches, ingestion batches, and documented cleaning steps. |
| **Policy Rules & Guardrails** (`RulesPage.tsx`) | Editable min weeks/hours & AY window, modern range sliders (name similarity & confidence threshold), signature toggle switch, searchable **130-issuer whitelist**, and **Policy PDF RAG** uploader/deleter + Q&A. |
| **Master Sheet, Mail & Logs** (`LogsIntegrationsPage.tsx`) | Approval-gated **Master Google Sheet** ledger with emerald **Export CSV**, live connector status pills (`LOCAL QUEUE` / `GOOGLE API`, `SMTP LIVE` / `GMAIL FALLBACK`, `PII ENFORCED`), email outbox, and **PII-Masked Extraction Log** (`avg_latency`, `tokens`, `est_cost`, `errors`). |

---

## 4. Hybrid Policy RAG & AI Pre-Check Engine

Built inside [`backend/app/rag_engine.py`](backend/app/rag_engine.py) with **zero heavy vector DB dependencies** (auditable line by line):
1. Parses built-in [`academic_credit_policy_2026.md`](backend/data_policies/academic_credit_policy_2026.md) plus any coordinator-uploaded `.pdf` (page-aware via `pypdf`), `.md`, or `.txt` policy document.
2. Chunks Markdown by `## §x.y` headings and PDFs by overlapping 140-word windows preserving `{docId, fileName, section, page, text}`.
3. Scores queries with **Hybrid BM25 (`k1=1.5, b=0.75`) + TF-IDF Cosine Similarity** (instant, deterministic, offline).
4. Optional **Gemini Synthesis** when `GEMINI_API_KEY` is configured — instructed to cite only retrieved `[§x.y]` excerpts, with retries and full `LlmCallLog` tracking.
5. **Student AI Coach** ([`student_assistant.py`](backend/app/student_assistant.py)) turns rule flags + RAG citations into friendly `pass` / `tip` / `warning` action cards with `fixStep` guidance.

---

## 5. Deterministic Rule Engine (`Policy v2.3`)

- **Approved Issuer Whitelist:** **130 unique verified issuers** (NPTEL, SWAYAM, Coursera, edX, AICTE, Oracle University, AWS Academy, Google Cloud Skills, Microsoft Learn, Cisco, IBM, NVIDIA, GitHub, Hugging Face, Databricks, IIT Madras Outreach, Smart India Hackathon, and more).
- **Single-date Vendor Certifications (`certification` type):** Recognizes external certs that print only an **Issue Date** and omit college roll numbers, falling back cleanly to name-based roster verification without false errors.
- **Checks performed:** Roster match (exact / fuzzy / external), duration / issue-date validity, Academic Year window, duplicate detection (hash + credential ID, exempting `reuploadOfId`), approved issuer whitelist, signature presence, image quality, and low-confidence routing.

---

## 6. Measured Evaluation Benchmark (`v1` vs `v2`)

> **Strict isolation:** Benchmark metrics run **only** on the `56` frozen synthetic eval cases (`isEvalCase = True`). Live uploaded certificates (`isEvalCase = False`) never pollute eval scores.

| Metric (`n = 56`, Policy `v2.3`) | `v1_regex` Baseline | `v2` Structured + Rules |
| :--- | :---: | :---: |
| Structured field accuracy (7 core fields) | `59.2%` | **`99.0%`** |
| End-to-end verdict exact match | `25.0%` | **`92.9%`** |
| Deficiency recall (bad certs caught) | `100.0%` | **`100.0%`** |

### Honest Remaining Failure Cases (4 / 56)
- **2 stamp false positives (`CERT-2026-053`, `CERT-2026-054`):** Circular institutional ink seals near the signature box trigger `signature_present = true`.
- **2 watermarked handwritten names (`CERT-2026-051`, `CERT-2026-052`):** Heavy diagonal watermarks degrade OCR accuracy on cursive student names.

*(See full report in [`docs/eval_report.md`](docs/eval_report.md).)*

---

## 7. Security, RBAC & PII Protection

- **Fail-closed HMAC JWT auth** with strict `require_faculty` dependency returning **`403`** to students on all faculty mutation/ops routes (`/api/state`, `/api/policy`, `/api/evals/run`, `/api/sheets/flush`, `/api/demo/reset`, `/api/rag/upload`, `/api/certificates/*/decision`, `/api/mail/send`).
- **Ownership isolation:** Students only see their own certificates, files (`/api/files/{id}`), and RAG citations (`/api/rag/citations/{id}`); cross-student requests return **`403`**.
- **Production secret enforcement:** `APP_ENV=production` refuses to boot with the default dev `CERTIVERIFY_AUTH_SECRET`.
- **PII redaction (`backend/app/pii.py`):** Masks emails (`st***@domain`), 10-digit Indian phone numbers (`[PHONE_REDACTED]`), `SYN-xxx`, and Indian college roll numbers (`22CSE045`, `CS2021045`, `21A91A0501`) before writing logs/errors.
- **100% LLM observability:** Vision extraction, RAG synthesis, and Student AI Coach Gemini calls all use bounded retries with exponential backoff and persist latency, tokens, cost, and redacted failure notes to `llm_logs`.
- **Secrets ignored:** `.env`, `backend/data/`, `*.db`, `credentials.json`, and `token.json` are excluded via `.gitignore`.

---

## 8. Project Structure

```text
certverify/
├── frontend/                     # React + TypeScript + Vite SPA
│   ├── src/
│   │   ├── pages/
│   │   │   ├── LoginView.tsx           # 2-role switcher + Google Sign-In + pwd toggle
│   │   │   ├── StudentPortalPage.tsx   # Dashboard, AI tips, To-Do, RAG helper, Mails
│   │   │   ├── OverviewPage.tsx        # Clickable KPIs, priority queue, type bars
│   │   │   ├── ReviewPage.tsx          # Side-by-side HITL approval + Policy RAG tab
│   │   │   ├── QueuePage.tsx           # Filterable queue + owner email + Resubmitted
│   │   │   ├── BatchesEvalPage.tsx     # v1 vs v2 eval suite + honest mismatches
│   │   │   ├── RulesPage.tsx           # Sliders, switch, 130 issuers, RAG PDF upload
│   │   │   └── LogsIntegrationsPage.tsx# Master Sheet CSV export, outbox, LLM logs
│   │   ├── components/                 # Sidebar, TopBar, EmailComposer, UploadModal, etc.
│   │   ├── engine/                     # Client-side mirror of ruleEngine & evalRunner
│   │   ├── api.ts                      # Typed REST client
│   │   ├── types.ts                    # Shared TypeScript interfaces
│   │   └── App.tsx                     # Role-based routing & state hydration
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── backend/                      # FastAPI + Pydantic v2 + SQLite WAL
│   ├── app/
│   │   ├── main.py                     # API routes, RBAC, SPA serving (v0.5.0)
│   │   ├── config.py                   # .env loader, prod secret guard
│   │   ├── schemas.py                  # Strict Pydantic v2 models
│   │   ├── db.py                       # SQLite WAL + explicit Windows-safe closing
│   │   ├── extractor.py                # Gemini Vision + retry + local OCR fallback
│   │   ├── local_ocr.py                # Windows Media OCR + pypdf + ink check
│   │   ├── rag_engine.py               # Hybrid BM25 + TF-IDF Policy RAG + logging
│   │   ├── student_assistant.py        # RAG-cited student AI coaching tips + logging
│   │   ├── rule_engine.py              # Deterministic verification rules
│   │   ├── approved_issuers.py         # 130 unique pre-approved issuers
│   │   ├── eval_runner.py              # Frozen 56-case v1 vs v2 benchmark
│   │   ├── integrations.py             # Retried SMTP, Gmail API & Sheets append
│   │   ├── pii.py                      # Deterministic PII masking
│   │   └── seed_data.py                # Synthetic roster & 56 messy eval certs
│   ├── data_policies/
│   │   └── academic_credit_policy_2026.md
│   ├── tests/                          # 21 pytest tests (API, RAG, rules, RBAC, hardening)
│   └── requirements.txt
├── docs/                         # Submission pack & engineering docs
│   ├── architecture.md
│   ├── eval_report.md
│   ├── case_study.md
│   ├── discovery_notes.md
│   └── runbook.md
├── .github/workflows/ci.yml      # GitHub Actions (pytest + tsc/vite + docker build)
├── Dockerfile                    # Multi-stage Node 22 + Python 3.12 + data_policies
├── docker-compose.yml
├── start.bat                     # One-click Windows launcher
├── package.json                  # Root forwarding scripts (dev/build/typecheck)
└── .env.example
```

---

## 9. Quick Start

### Option A — Windows One-Click Launcher
Double-click **`start.bat`** from the repo root (or run `start.bat`), then open **`http://localhost:8000`**.

### Option B — Local Dev (Backend + Frontend)
```bash
# 1. Backend
cd backend
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# 2. Frontend (separate terminal, works from root OR frontend/)
npm --prefix frontend ci
npm run dev
```

### Option C — Docker
```bash
docker compose up --build
```
Serves both API and built React SPA on **`http://localhost:8000`** with persistent volume `/app/data`.

### Demo Credentials
| Role | Email | Password |
| :--- | :--- | :--- |
| **Faculty Coordinator** | `coordinator.cse@demo-college.edu` | `demo-phase2-local` |
| **Student Portal** | `student.demo@demo-college.edu` *(or any email to test auto-email binding)* | `student-demo` |

---

## 10. Environment Variables

Copy `.env.example` → `.env` (never commit `.env`):

| Variable | Purpose | Required in Prod? |
| :--- | :--- | :---: |
| `APP_ENV` | Set `production` to enforce secret guard | Yes |
| `CERTIVERIFY_AUTH_SECRET` | Strong random HMAC secret | Yes |
| `GEMINI_API_KEY` | Live Gemini Vision, RAG synthesis & Student AI Coach | Recommended (Linux Docker image OCR) |
| `SMTP_USER` / `SMTP_PASSWORD` | Gmail App Password for 1-click SMTP delivery | Optional (falls back to Gmail Compose) |
| `GOOGLE_CLIENT_ID` | Enables Google Sign-In button | Optional |
| `FACULTY_EMAILS` | Comma-separated faculty allowlist for Google OAuth | Optional |
| `GOOGLE_ACCESS_TOKEN` / `GOOGLE_SHEET_ID` | Live Google Sheets append + Gmail API | Optional (local queue + CSV export) |

---

## 11. Key API Endpoints

| Method & Route | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Version, extractor mode, mail mode, Sheets mode, enabled roles |
| `POST /api/auth/login` | Public | Role-aware email/password login (`faculty_coordinator` / `student`) |
| `POST /api/auth/google` | Public | Google OAuth ID-token sign-in with faculty allowlist check |
| `GET /api/state` | Faculty | Full workbench state (records, roster, policy, sheets, drafts, logs, evals) |
| `GET /api/student/state` | Student/Faculty | Strictly own submissions, evaluations, and inbox notifications |
| `POST /api/student/notifications/{id}/read` | Owner | Mark mirrored inbox mail as read |
| `POST /api/certificates/upload` | Authenticated | Upload PDF/JPG/PNG (supports `?reuploadOfId=...`), returns AI suggestions |
| `PATCH /api/certificates/{id}/fields` | Faculty | Save manual field edits & re-run rules |
| `POST /api/certificates/{id}/decision` | Faculty | Save decision, queue Sheet row, return `recipientEmail`, mirror approvals |
| `POST /api/mail/send` | Faculty | Send explicit human-approved email & mirror into student inbox |
| `PUT /api/policy` | Faculty | Update policy rules & 130+ issuer whitelist |
| `POST /api/evals/run` | Faculty | Re-score frozen 56-case `v1` vs `v2` benchmark |
| `POST /api/sheets/flush` | Faculty | Retry appending queued rows to Google Sheets |
| `GET /api/rag/documents` | Authenticated | List indexed policy handbooks & chunk counts |
| `POST /api/rag/upload` | Faculty | Index a new `.pdf` / `.md` / `.txt` policy document |
| `DELETE /api/rag/documents/{doc_id}` | Faculty | Remove an uploaded policy document & rebuild index |
| `POST /api/rag/query` | Authenticated | Hybrid BM25+TF-IDF policy Q&A (strict Pydantic `RagQueryRequest`) |
| `GET /api/rag/citations/{cert_id}` | Owner/Faculty | Retrieve grounded policy clauses for a specific certificate |

---

## 12. Verification & CI Pipeline

```bash
# Backend tests (21 tests: API, RBAC, RAG, rule engine, hardening)
cd backend && PYTHONPATH=. pytest -v

# Frontend strict TypeScript check + production build
cd frontend && npm run typecheck && npm run build
```

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs all three checks on every push and PR to `main`:
1. `backend-tests` (Python 3.12 + `pytest`)
2. `frontend-build` (Node 22 + `npm ci` + `tsc --noEmit` + `vite build`)
3. `docker-check` (`docker build -t certiverify:ci .`)

---

## 13. Documentation & Submission Pack

- [`docs/architecture.md`](docs/architecture.md) — Mermaid system diagram & design trade-offs
- [`docs/eval_report.md`](docs/eval_report.md) — 56-case synthetic benchmark & honest mismatches
- [`docs/case_study.md`](docs/case_study.md) — 1-page FDE-style case study & iteration loop
- [`docs/discovery_notes.md`](docs/discovery_notes.md) — Anonymized 2-session discovery template
- [`docs/runbook.md`](docs/runbook.md) — Deployment guide, env vars, failure modes & recovery

---

## 14. Known Limitations & Honest Notes

- **Windows OCR vs Linux Docker:** Built-in local image OCR (`windows-media-ocr`) runs only on Windows. Inside Linux Docker, PDF text extraction runs via `pypdf`, while scanned image OCR uses `GEMINI_API_KEY` (falling back to honest manual review when unset).
- **Signature vs stamp edge case:** Dense circular seals can trigger false positives on `signature_present` (`2/56` eval cases).
- **Demo student login:** Accepts any valid email + non-empty password for testing auto-email binding; production deployments should enable Google OAuth (`GOOGLE_CLIENT_ID`) + `GOOGLE_ALLOWED_DOMAINS`.
- **Resume framing:** List under **Projects** as *"CertiVerify (FDE-style, built for college department certificate verification)"* — never as an FDE job title.

---

*Built with React, TypeScript, FastAPI, Pydantic v2, SQLite WAL, Hybrid BM25+TF-IDF RAG, and human-in-the-loop safety.*
