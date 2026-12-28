# Runbook & Known Limitations — CertiVerify

## 1. Local Development (Under 10 Minutes)

### Backend (`backend/`)
```bash
cd backend
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### Frontend (`frontend/`)
```bash
cd frontend
npm ci
npm run dev       # Dev server on http://localhost:5173 (proxies /api -> 8000)
npm run build     # Builds production bundle into frontend/dist
```

### One-Command Local Launch (Windows)
Run `start.bat` from the project root — FastAPI serves both the API and the built `frontend/dist` bundle on `http://localhost:8000`.

### Default Demo Credentials
- **Faculty Coordinator:** `coordinator.cse@demo-college.edu` / `demo-phase2-local`
- **Student Portal:** `student.demo@demo-college.edu` / `student-demo` (or any valid student email for testing auto-email binding)

---

## 2. Environment Variables (`.env` at Project Root — Never Commit!)

| Variable | Purpose | Required in Prod? |
| :--- | :--- | :---: |
| `APP_ENV` | Set `production` to enforce secret validation | Yes |
| `CERTIVERIFY_AUTH_SECRET` | Random 32+ char HMAC signing secret (**startup fails in production if default!**) | Yes |
| `GEMINI_API_KEY` | Enables Gemini Vision extraction, grounded RAG synthesis, and Student AI Coach | Recommended (required on Linux Docker for scanned images) |
| `SMTP_USER` / `SMTP_PASSWORD` | Gmail App Password for 1-click SMTP delivery | Optional (falls back to Gmail Compose) |
| `GOOGLE_CLIENT_ID` | Enables Google Identity Services Sign-In | Optional |
| `FACULTY_EMAILS` | Comma-separated allowlist for Google Faculty Sign-In | Optional |
| `GOOGLE_ACCESS_TOKEN` / `GOOGLE_SHEET_ID` | Live Google Sheets append + Gmail API send | Optional (falls back to local queue + CSV export) |

---

## 3. Docker & Cloud Deployment (Public HTTPS URL)

```bash
docker compose up --build
```
The multi-stage [Dockerfile](../Dockerfile):
1. Builds `frontend/` with Node 22 into `dist/`.
2. Copies `backend/app`, `backend/data_policies` (built-in Policy RAG), and `frontend/dist` into Python 3.12-slim.
3. Persists SQLite DB, uploads, and custom policy PDFs in `/app/data`.

Deploy the repo directly on **Render**, **Railway**, **Fly.io**, or **Google Cloud Run** pointing at the root `Dockerfile`, and set environment secrets in the cloud dashboard.

---

## 4. Verification Commands
```bash
# Backend unit + RBAC + RAG + student portal tests
cd backend && PYTHONPATH=. pytest -v

# Frontend strict typecheck + production bundle
cd frontend && npm run typecheck && npm run build
```

---

## 5. Failure Modes & Recovery
| Failure | Behavior | Recovery |
| :--- | :--- | :--- |
| Gemini API 429 / 5xx / timeout | Retries with exponential backoff, logs `SCHEMA_ERROR` with redacted message to `llm_logs`, falls back safely to deterministic RAG / manual review | Check `GEMINI_API_KEY` quota and inspect **Mail & Logs → Observability** |
| SMTP auth failure | Fails immediately (no retry loop), returns redacted error, keeps notice in Student Portal Inbox | Verify 16-char Gmail App Password (no spaces) |
| Google Sheets 429 / 5xx | Retries 3x with backoff; failed rows stay `QUEUED` | Click **Sync Queued** or **Export CSV** |
| SQLite lock on Windows | Connections always closed explicitly via `@contextmanager` | Restart uvicorn if interrupted mid-write |

---

## 6. Known Limitations (Honest Disclosure)
1. **Windows OCR vs Linux Docker:** Built-in local image OCR (`windows-media-ocr`) works only on Windows; inside Linux Docker, PDF text extraction works via `pypdf`, while scanned image OCR requires `GEMINI_API_KEY` (otherwise routed to honest manual review).
2. **Signature vs Stamp confusion:** Dense circular ink stamps can occasionally trigger a false positive on `signature_present` (2/56 eval cases).
3. **In-memory RAG index:** Rebuilds cleanly on upload/delete; suited for department-scale handbooks (<100 PDFs), not enterprise multi-million-document search.
4. **Student inbox email storage:** `student_notifications` stores the student's login email in local/volume SQLite (gitignored) so inbox lookup matches their account; observability logs and drafts remain PII-masked.
5. **Demo student login:** Accepts any email + non-empty password for easy testing; production deployments should enable Google OAuth (`GOOGLE_CLIENT_ID`) + domain restriction (`GOOGLE_ALLOWED_DOMAINS`).
