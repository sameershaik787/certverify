# Evaluation Report — CertiVerify

> **Honesty note:** Numbers below come strictly from the deterministic synthetic evaluation suite (`backend/app/eval_runner.py`, `n = 56` frozen cases with `isEvalCase = True`). Live uploaded certificates (`isEvalCase = False`) are excluded so ad-hoc uploads never skew benchmark metrics.

## Dataset Summary
- **Frozen test set size:** `56` synthetic certificates (internships, MOOCs/NPTEL, workshops, hackathons) with deliberately injected messy faults (blur, tilt, crop, missing signatures, reversed/out-of-AY dates, duplicates, roster typos/initials, unapproved issuers).
- **Policy version evaluated:** `v2.3` (`130` pre-approved issuers).
- **Core scored fields (7):** `student_name`, `roll_no`, `issuer`, `start_date`, `end_date`, `credential_id`, `signature_present`.

## Version Comparison (`v1_regex` vs `v2_vision_json` + Rules)

| Metric | `v1_regex` Baseline | `v2` Structured + Deterministic Rules |
| :--- | :---: | :---: |
| Structured field accuracy (7 core fields) | `59.2%` | `99.0%` |
| End-to-end verdict exact match | `25.0%` | `92.9%` |
| Deficiency recall (bad certs caught) | *(see live suite)* | `100.0%` |

*(Re-run live anytime via `POST /api/evals/run` or the **Batches & Evaluation Suite** page in the Faculty Coordinator console.)*

## Honest Remaining Failure Cases (4 / 56)
1. **Stamp false positives (2 cases):** Circular institutional ink seals occasionally fool the signature indicator into marking `signature_present = true` when no handwritten signature exists.
2. **Watermarked handwritten names (2 cases):** Diagonal watermarks crossing cursive names lower OCR accuracy on `student_name`.

## How to Reproduce
```bash
cd backend
PYTHONPATH=. pytest -v
```
Or click **Run Eval Now** in the Faculty Workbench → **Batches & Evaluation Suite**.

## Real-World Upload Tracking (Fill During Pilot)
> Record real anonymized/approved pilot certificate outcomes below — never estimate.

| Sample Type | Total Tested | Clean Pass | Needed Manual Fix | Notes |
| :--- | :---: | :---: | :---: | :--- |
| External vendor certs (Oracle/AWS/Google) | `[N]` | `[X]` | `[Y]` | Tested single-date `certification` support |
| Internship / MOOC PDFs | `[N]` | `[X]` | `[Y]` | `[Record real observations]` |
