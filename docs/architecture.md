# CertiVerify Architecture

```mermaid
flowchart LR
    subgraph Users["2-Role Access (RBAC)"]
        S["Student Portal<br/>Upload · AI Tips · To-Do · Mails"]
        F["Faculty Coordinator<br/>Workbench · Queue · Rules · Evals"]
    end

    subgraph FE["frontend/ (React + TypeScript + Vite)"]
        UI["SPA served at /<br/>Login · Student Portal · Approval Workbench"]
    end

    subgraph BE["backend/ (FastAPI + Pydantic v2)"]
        AUTH["Auth + RBAC<br/>HMAC JWT · Google OAuth"]
        EXT["Extractor<br/>Gemini Vision → Local OCR → Manual"]
        RULES["Deterministic Rule Engine<br/>Policy v2.3 · 130 Issuers"]
        RAG["Hybrid Policy RAG<br/>BM25 + TF-IDF + pypdf"]
        COACH["Student AI Coach<br/>RAG-Cited Fix Tips"]
        PII["PII Redaction<br/>Emails · Phones · Roll Nos"]
        INT["Integrations (Retried)<br/>SMTP · Gmail API · Google Sheets"]
        DB[("SQLite WAL<br/>certs · sheets · drafts · llm_logs · inbox")]
    end

    S --> UI
    F --> UI
    UI -->|Bearer JWT| AUTH
    AUTH --> EXT
    EXT --> RULES
    RULES --> COACH
    RAG --> COACH
    RAG --> RULES
    EXT --> PII
    PII --> DB
    RULES --> DB
    F -->|Explicit Click-to-Send| INT
    INT --> DB
    DB -->|Mirrored Notice| S
```

## Key Design Decisions
1. **Strict `frontend/` & `backend/` separation:** Frontend compiles cleanly to `frontend/dist`; FastAPI serves both `/api/*` and the SPA from a single container/port in production.
2. **No LLM math:** Extraction reads messy documents into strict Pydantic JSON; Python rules decide duration, academic-year window, issuer whitelist, duplicate detection, and roster matching.
3. **Human-in-the-loop by construction:** Rejections and re-uploads open a pre-filled composer (`To:` auto-bound from `ownerEmail`). Nothing is emailed externally until a human clicks **Send Mail**.
4. **Resubmission safety:** Students re-uploading via `reuploadOfId` keep their `ownerEmail` link and are exempt from false `DUPLICATE_CERT` errors against the parent submission.
5. **100% LLM observability:** Vision extraction, RAG synthesis, and Student AI Coach Gemini calls all retry on transient `429/5xx` errors and persist latency, token counts, estimated cost, and redacted failure reasons to `llm_logs`.
