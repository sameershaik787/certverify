# Case Study — CertiVerify (FDE-style, Built for College Department Verification)

> **Important:** Listed under **Projects** as an FDE-style project — *not* an FDE job title. Replace bracketed placeholders `[...]` only with measured numbers from your real faculty coordinator pilot.

## 1. User & Problem
- **Proxy customer:** `[Faculty Coordinator role, e.g., CSE Department Faculty Coordinator — or note "mentor-simulated customer"]`
- **Problem:** Each semester, the department verifies hundreds of messy student certificates (blurred photos, missing signatures, single-date vendor badges like Oracle/AWS, NPTEL PDFs, short internships) submitted via Google Forms/Drive, checking them manually against policy handbooks, rosters, and spreadsheets.
- **Agreed success metric:** `[e.g., Reduce average verification + follow-up email drafting time per certificate from A min to B min; reduce missed deficiencies to 0]`

## 2. Discovery Summary
See [discovery_notes.md](./discovery_notes.md) for full anonymized session logs (`2+` sessions required by rubric). Key takeaways:
- External vendor certifications often omit college roll numbers and print only a single **Issue Date** (not start/end dates).
- Approvers refuse blind auto-emailing — a wrong rejection hurts a student's academic credits.
- Coordinators need cited policy clauses when justifying rejections so students know exactly how to fix and re-upload.

## 3. Solution
- **Separated full-stack app:** `frontend/` (React + TypeScript + Vite) and `backend/` (FastAPI + Pydantic v2 + SQLite WAL).
- **2-role RBAC:** Separate **Faculty Coordinator Workbench** and **Student Portal** (uploads, RAG-cited AI Pre-Check Suggestions, To-Do Checklist, Mails & Notices inbox).
- **Hybrid AI + deterministic rules:** Vision LLM / local OCR extracts structured JSON → Python rules validate duration, AY window, duplicates, roster match, and 130 approved issuers → Hybrid BM25 + TF-IDF Policy RAG grounds explanations and student tips.
- **Approval-gated actions:** **Reject** / **Request Re-upload** auto-fills `To:` with the student's logged-in email and sends only on explicit human click; sent notices mirror to the student's in-app inbox.

## 4. Measured Feedback Loop (Iteration Logged)
- **Before (v1):** Real Oracle Cloud certification photo triggered false errors (missing roll number, missing start date, unlisted issuer).
- **Change made (v2.3):** Added `certification` single-date type, name-based roster fallback, local OCR + `pypdf` PDF extraction, expanded approved issuer whitelist to **130 unique issuers**, added **Policy Handbook RAG**, and built the **Student Portal** with auto-email binding.
- **After:** Eliminated false date/roll-number errors on single-date vendor certs (verified in unit tests in `backend/tests/test_rule_engine.py` and end-to-end Playwright run). Synthetic 56-case eval stands at **99.0% field accuracy / 92.9% verdict match** (`v1_regex`: 59.2% / 25.0%).

## 5. Before / After Impact (Fill From Real Pilot)
- Baseline manual review time per certificate: **`[INSERT MEASURED MINUTES]`**
- CertiVerify assisted review time per certificate: **`[INSERT MEASURED MINUTES]`**
- Proxy customer confirmation received: **`[Attach screenshot/quote with names blurred]`**

## 6. Next Steps (If Given 3 More Months)
- Live Google Forms webhook ingestion + Drive auto-pull with OAuth refresh tokens.
- Dedicated signature-vs-stamp classifier trained on anonymized faculty-verified examples.
- Semester-end credit ledger export mapped directly to university ERP columns.
