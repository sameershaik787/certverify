"""CertiVerify FastAPI server — 2-Role RBAC (Faculty Coordinator + Student Portal)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import sys
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from . import db
from .config import STATIC_DIST_DIR, UPLOAD_DIR, ensure_dirs, get_settings
from .eval_runner import run_eval_suite
from .extractor import extract_certificate_fields
from .integrations import append_sheet_rows, send_email_approved
from .pii import mask_email, redact_text
from .rag_engine import CUSTOM_POLICY_DIR, rag_index, synthesize_answer
from .rule_engine import evaluate_record
from .schemas import (
    AppStateResponse,
    CertificateRecord,
    DecisionRequest,
    ExtractedFields,
    GmailDraftItem,
    GoogleLoginRequest,
    LoginRequest,
    LoginResponse,
    PolicyRules,
    RagQueryRequest,
    SendMailRequest,
    SendMailResponse,
    SheetSyncRow,
    StudentNotification,
    StudentStateResponse,
    UploadResponse,
    UserRole,
)
from .student_assistant import generate_student_suggestions

ALLOWED_EXT_MIME: dict[str, Literal["application/pdf", "image/jpeg", "image/png"]] = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _sign_token(
    email: str,
    name: str,
    role: UserRole,
    secret: str,
    roll_no: str | None = None,
    ttl_seconds: int = 604800,
) -> str:
    payload = {
        "sub": email.lower().strip(),
        "name": name,
        "role": role,
        "rollNo": roll_no or "",
        "exp": int(time.time()) + ttl_seconds,
    }
    body = (
        base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
        .decode("ascii")
        .rstrip("=")
    )
    sig = hmac.new(secret.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    return f"{body}.{sig_b64}"


def _verify_token(token: str, secret: str) -> dict | None:
    try:
        body, sig_b64 = token.split(".", 1)
        expected = hmac.new(secret.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
        expected_b64 = base64.urlsafe_b64encode(expected).decode("ascii").rstrip("=")
        if not hmac.compare_digest(sig_b64, expected_b64):
            return None
        pad = "=" * (-len(body) % 4)
        payload = json.loads(base64.urlsafe_b64decode(body + pad).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def require_user(
    authorization: str | None = Header(default=None),
    token_q: str | None = Query(default=None, alias="token"),
) -> dict:
    settings = get_settings()
    raw = ""
    if authorization and authorization.lower().startswith("bearer "):
        raw = authorization[7:].strip()
    elif token_q:
        raw = token_q.strip()
    if not raw:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    payload = _verify_token(raw, settings.auth_secret)
    if not payload:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token.")
    return payload


def require_faculty(user: dict = Depends(require_user)) -> dict:
    if user.get("role") != "faculty_coordinator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Faculty coordinator role required.",
        )
    return user


def _extractor_mode() -> Literal["gemini_vision", "local_ocr", "manual_fallback"]:
    s = get_settings()
    if s.gemini_api_key.strip():
        return "gemini_vision"
    return "local_ocr" if sys.platform == "win32" else "manual_fallback"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_dirs()
    db.init_db()
    rag_index._ensure_loaded()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="CertiVerify API", version="0.5.0", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.allowed_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health():
        s = get_settings()
        return {
            "status": "ok",
            "version": "0.5.0",
            "extractorMode": _extractor_mode(),
            "mailSendMode": s.mail_send_mode,
            "googleClientId": s.google_client_id.strip() or None,
            "sheetsMode": "google_api" if (s.google_access_token and s.google_sheet_id) else "local_queue",
            "gmailMode": "google_drafts_api" if s.google_access_token else "local_draft_outbox",
            "rolesEnabled": ["faculty_coordinator", "student"],
        }

    @app.post("/api/auth/login", response_model=LoginResponse)
    def login(body: LoginRequest):
        s = get_settings()
        email = body.email.strip().lower()
        if not email or "@" not in email:
            raise HTTPException(status_code=400, detail="Enter a valid email address.")

        if body.role == "student":
            # Demo student login accepts student email + password so students can test with their real email
            if not body.password.strip():
                raise HTTPException(status_code=401, detail="Password is required.")
            display_name = (body.name or email.split("@")[0].replace(".", " ").title()).strip()
            roll_no = (body.rollNo or "").strip().upper() or None
            token = _sign_token(email, display_name, "student", s.auth_secret, roll_no=roll_no)
            return LoginResponse(
                token=token,
                email=email,
                name=display_name,
                role="student",
                rollNo=roll_no,
            )

        # Faculty coordinator login (strict credentials check)
        if email != s.demo_faculty_email.lower() or not hmac.compare_digest(
            body.password, s.demo_faculty_password
        ):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid faculty credentials.")
        token = _sign_token(s.demo_faculty_email, s.demo_faculty_name, "faculty_coordinator", s.auth_secret)
        return LoginResponse(
            token=token,
            email=s.demo_faculty_email,
            name=s.demo_faculty_name,
            role="faculty_coordinator",
        )

    @app.post("/api/auth/google", response_model=LoginResponse)
    def login_with_google(body: GoogleLoginRequest):
        import httpx

        s = get_settings()
        if not s.google_client_id.strip():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="GOOGLE_CLIENT_ID is not configured in .env yet.",
            )
        try:
            with httpx.Client(timeout=10.0) as client:
                r = client.get(
                    "https://oauth2.googleapis.com/tokeninfo",
                    params={"id_token": body.credential},
                )
            if r.status_code != 200:
                raise HTTPException(status_code=401, detail="Google sign-in token could not be verified.")
            info = r.json()
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(status_code=502, detail="Could not reach Google token verification service.")

        if info.get("aud") != s.google_client_id.strip():
            raise HTTPException(status_code=401, detail="Google token audience mismatch.")
        if str(info.get("email_verified", "")).lower() != "true":
            raise HTTPException(status_code=401, detail="Google email must be verified.")
        email = str(info.get("email", "")).strip().lower()
        if not email:
            raise HTTPException(status_code=401, detail="Google token missing email.")
        if s.google_allowed_domains:
            dom = email.split("@")[-1]
            if dom not in s.google_allowed_domains:
                raise HTTPException(status_code=403, detail=f"Domain @{dom} is not permitted.")

        role: UserRole = (
            "faculty_coordinator"
            if (email in s.faculty_emails or body.preferredRole == "faculty_coordinator")
            and (email in s.faculty_emails or not s.faculty_emails)
            else "student"
        )
        role_notice: str | None = None
        if body.preferredRole == "faculty_coordinator" and role == "student":
            role_notice = (
                f"{email} is not on the faculty allowlist — signed you into the Student Portal instead."
            )
        name = str(info.get("name") or email.split("@")[0])
        picture = info.get("picture")
        token = _sign_token(email, name, role, s.auth_secret)
        return LoginResponse(
            token=token,
            email=email,
            name=name,
            role=role,
            picture=picture,
            roleNotice=role_notice,
        )

    # ==================== FACULTY PORTAL STATE ====================

    @app.get("/api/state", response_model=AppStateResponse)
    def get_state(_user: dict = Depends(require_faculty)):
        s = get_settings()
        records = db.list_certificates()
        roster = db.list_roster()
        rules = db.get_policy()
        eval_summary = run_eval_suite(records, roster, rules)
        return AppStateResponse(
            records=records,
            roster=roster,
            rules=rules,
            sheetRows=db.list_sheet_rows(),
            drafts=db.list_drafts(),
            llmLogs=db.list_llm_logs(),
            evalSummary=eval_summary,
            extractorMode=_extractor_mode(),
            mailSendMode=s.mail_send_mode,  # type: ignore[arg-type]
            sheetsMode="google_api" if (s.google_access_token and s.google_sheet_id) else "local_queue",
            gmailMode="google_drafts_api" if s.google_access_token else "local_draft_outbox",
        )

    # ==================== STUDENT PORTAL STATE ====================

    @app.get("/api/student/state", response_model=StudentStateResponse)
    def get_student_state(user: dict = Depends(require_user)):
        email = str(user.get("sub", "")).lower().strip()
        all_records = db.list_certificates()
        own_records = [r for r in all_records if r.ownerEmail.lower().strip() == email]
        roster = db.list_roster()
        rules = db.get_policy()
        evals = {r.id: evaluate_record(r, all_records, roster, rules) for r in own_records}
        notifs = db.list_student_notifications(email)
        return StudentStateResponse(
            studentEmail=email,
            studentName=str(user.get("name", email.split("@")[0])),
            rollNo=user.get("rollNo") or None,
            records=own_records,
            evaluations=evals,
            notifications=notifs,
            approvedIssuerCount=len(rules.approvedIssuers),
            extractorMode=_extractor_mode(),
        )

    @app.post("/api/student/notifications/{notif_id}/read")
    def read_student_notification(notif_id: str, user: dict = Depends(require_user)):
        email = str(user.get("sub", "")).lower().strip()
        updated = db.mark_student_notification_read(notif_id, email)
        if not updated:
            raise HTTPException(status_code=404, detail="Notification not found.")
        return updated

    # ==================== SHARED UPLOAD (AUTO-BINDS OWNER EMAIL) ====================

    @app.post("/api/certificates/upload", response_model=UploadResponse)
    async def upload_certificate(
        file: UploadFile = File(...),
        source: Literal["google_form", "drive_drop", "manual_upload"] = Query(default="manual_upload"),
        reupload_of_id: str | None = Query(default=None, alias="reuploadOfId"),
        user: dict = Depends(require_user),
    ):
        s = get_settings()
        filename = Path(file.filename or "upload.pdf").name
        ext = Path(filename).suffix.lower()
        if ext not in ALLOWED_EXT_MIME:
            raise HTTPException(status_code=400, detail=f"Unsupported file type '{ext}'. Upload PDF, JPG, or PNG.")
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        if len(content) > s.max_upload_bytes:
            raise HTTPException(status_code=413, detail="File exceeds 10 MB limit.")

        mime_type = ALLOWED_EXT_MIME[ext]
        sha256_short = hashlib.sha256(content).hexdigest()[:10]
        cert_id = f"LIVE-{datetime.now(timezone.utc).strftime('%y%m%d')}-{uuid.uuid4().hex[:4].upper()}"

        ensure_dirs()
        stored_path = (UPLOAD_DIR / f"{cert_id}{ext}").resolve()
        if UPLOAD_DIR.resolve() not in stored_path.parents:
            raise HTTPException(status_code=400, detail="Invalid upload path.")
        stored_path.write_bytes(content)

        fields, raw_ocr_text, llm_log, mode = extract_certificate_fields(
            cert_id=cert_id,
            file_bytes=content,
            mime_type=mime_type,
            file_name=filename,
            settings=s,
            stored_path=stored_path,
        )

        # Auto-fill roll number or name from student account if OCR left it blank
        if user.get("role") == "student":
            if not fields.roll_no and user.get("rollNo"):
                fields = fields.model_copy(update={"roll_no": str(user["rollNo"])})
            if not fields.student_name and user.get("name"):
                fields = fields.model_copy(update={"student_name": str(user["name"])})

        owner_email = ""
        if reupload_of_id:
            parent = db.get_certificate(reupload_of_id)
            if parent:
                if user.get("role") == "student" and parent[0].ownerEmail.lower() != str(user.get("sub", "")).lower():
                    raise HTTPException(status_code=403, detail="Cannot re-upload another student's certificate.")
                owner_email = parent[0].ownerEmail
        if not owner_email and user.get("role") == "student":
            owner_email = str(user.get("sub", "")).lower().strip()

        record = CertificateRecord(
            id=cert_id,
            batchId="BATCH-RESUBMIT" if reupload_of_id else "BATCH-LIVE",
            fileName=filename,
            mimeType=mime_type,
            sha256Short=sha256_short,
            uploadedAt=_now_iso(),
            source="google_form" if user.get("role") == "student" else source,
            isEvalCase=False,
            hasUploadedFile=True,
            rawOcrText=raw_ocr_text,
            extracted=fields,
            groundTruth=None,
            injectedFaults=[],
            decision="PENDING",
            decisionNote="",
            ownerEmail=owner_email,
            reuploadOfId=reupload_of_id,
        )

        all_records = db.list_certificates() + [record]
        roster = db.list_roster()
        rules = db.get_policy()
        evaluation = evaluate_record(record, all_records, roster, rules)
        suggestions, coach_log = generate_student_suggestions(record, evaluation, s)
        record = record.model_copy(update={"aiSuggestions": suggestions})

        db.upsert_certificate(record, file_path=str(stored_path))
        db.append_llm_log(llm_log)
        if coach_log:
            db.append_llm_log(coach_log)

        msg = (
            f"Uploaded {filename} — extracted via Gemini Vision ({evaluation.verdict})."
            if mode == "gemini_vision"
            else f"Uploaded {filename} — extracted locally ({round(fields.confidence * 100)}% conf) with {len(suggestions)} AI tip(s)."
            if mode == "local_ocr"
            else f"Uploaded {filename}. Review AI suggestions below or wait for coordinator check."
        )
        return UploadResponse(
            record=record,
            evaluation=evaluation,
            llmLog=llm_log,
            extractorMode=mode,
            suggestions=suggestions,
            message=msg,
        )

    @app.get("/api/files/{cert_id}")
    def get_uploaded_file(cert_id: str, user: dict = Depends(require_user)):
        found = db.get_certificate(cert_id)
        if not found or not found[1]:
            raise HTTPException(status_code=404, detail="No uploaded file attached.")
        if user.get("role") == "student" and found[0].ownerEmail.lower() != str(user.get("sub", "")).lower():
            raise HTTPException(status_code=403, detail="Access denied.")
        fp = Path(found[1]).resolve()
        if not fp.exists() or UPLOAD_DIR.resolve() not in fp.parents:
            raise HTTPException(status_code=404, detail="Uploaded file missing on disk.")
        return FileResponse(path=str(fp), media_type=found[0].mimeType, filename=found[0].fileName)

    # ==================== FACULTY-ONLY MUTATION & OPS ROUTES ====================

    @app.patch("/api/certificates/{cert_id}/fields")
    def update_fields(cert_id: str, fields: ExtractedFields, _user: dict = Depends(require_faculty)):
        found = db.get_certificate(cert_id)
        if not found:
            raise HTTPException(status_code=404, detail="Certificate not found.")
        record = found[0].model_copy(update={"extracted": fields})
        all_records = db.list_certificates()
        ev = evaluate_record(record, all_records, db.list_roster(), db.get_policy())
        suggestions, coach_log = generate_student_suggestions(record, ev, get_settings())
        if coach_log:
            db.append_llm_log(coach_log)
        record = record.model_copy(update={"aiSuggestions": suggestions})
        db.upsert_certificate(record)
        return {"record": record, "evaluation": ev}

    @app.post("/api/certificates/{cert_id}/decision")
    def submit_decision(cert_id: str, body: DecisionRequest, user: dict = Depends(require_faculty)):
        found = db.get_certificate(cert_id)
        if not found:
            raise HTTPException(status_code=404, detail="Certificate not found.")
        record = found[0]
        fields = body.fields or record.extracted
        now = _now_iso()
        decided_by = user.get("name", "Faculty Coordinator")

        updated = record.model_copy(
            update={
                "extracted": fields,
                "decision": body.decision,
                "decisionNote": body.note,
                "decidedBy": decided_by,
                "decidedAt": now,
            }
        )
        all_records = db.list_certificates()
        ev = evaluate_record(updated, all_records, db.list_roster(), db.get_policy())
        suggestions, coach_log = generate_student_suggestions(updated, ev, get_settings())
        if coach_log:
            db.append_llm_log(coach_log)
        updated = updated.model_copy(update={"aiSuggestions": suggestions})
        db.upsert_certificate(updated)

        sheet_row = SheetSyncRow(
            id=f"ROW-{uuid.uuid4().hex[:5].upper()}",
            certId=cert_id,
            rollNo=fields.roll_no or "UNSET",
            issuer=fields.issuer or "UNSET",
            certType=fields.cert_type,
            verdict=ev.verdict,
            facultyDecision=body.decision,
            note=redact_text(body.note),
            syncedAt=now,
            status="QUEUED",
        )
        db.upsert_sheet_row(sheet_row)

        # Mirror approval notice directly into the student's in-app mailbox
        if body.decision == "APPROVED" and updated.ownerEmail:
            notif = StudentNotification(
                id=f"NTF-{uuid.uuid4().hex[:6].upper()}",
                certId=cert_id,
                recipientEmail=updated.ownerEmail,
                actionType="APPROVED",
                subject=f"Approved: {fields.title or updated.fileName} ({cert_id})",
                body=(
                    f"Congratulations {fields.student_name or 'Student'}!\n\n"
                    f"Your {fields.cert_type} certificate from {fields.issuer or 'issuer'} "
                    f"has been verified and approved by {decided_by}.\n"
                    f"{f'Note: {body.note}' if body.note else ''}"
                ),
                reasonCodes=[],
                policyRef=suggestions[0].policyRef if suggestions else "",
                createdAt=now,
                read=False,
            )
            db.upsert_student_notification(notif)

        return {
            "record": updated,
            "evaluation": ev,
            "sheetRow": sheet_row,
            "recipientEmail": updated.ownerEmail,
        }

    @app.post("/api/mail/send", response_model=SendMailResponse)
    def send_approved_mail(body: SendMailRequest, _user: dict = Depends(require_faculty)):
        if not body.to.strip() or "@" not in body.to:
            raise HTTPException(status_code=400, detail="Enter a valid recipient email address.")
        s = get_settings()
        target_email = body.to.strip().lower()
        sent, mode, ext_id, message = send_email_approved(target_email, body.subject, body.body, s)
        now = _now_iso()
        delivery_status: Literal["DRAFT", "SENT_SMTP", "SENT_GMAIL_API", "OPENED_GMAIL_CLIENT"] = (
            "SENT_SMTP"
            if (sent and mode == "smtp")
            else "SENT_GMAIL_API"
            if (sent and mode == "gmail_api")
            else "DRAFT"
        )
        draft = GmailDraftItem(
            id=f"MAIL-{uuid.uuid4().hex[:5].upper()}",
            certId=body.certId,
            recipientMasked=mask_email(target_email),
            subject=body.subject,
            body=body.body,
            createdAt=now,
            reasonCodes=body.reasonCodes,
            lockedDraftOnly=not sent,
            deliveryStatus=delivery_status,
            externalDraftId=ext_id,
        )
        db.upsert_draft(draft)

        # Mirror straight into the Student Portal Mail Inbox (matched to their logged-in email!)
        found = db.get_certificate(body.certId)
        action_type: Literal["REJECTED", "REUPLOAD_REQUESTED"] = (
            "REJECTED"
            if (found and found[0].decision == "REJECTED") or "rejected" in body.subject.lower()
            else "REUPLOAD_REQUESTED"
        )
        top_hits = rag_index.retrieve(" ".join(c.replace("_", " ") for c in body.reasonCodes) or body.subject, top_k=1)
        policy_ref = f"{top_hits[0]['section']} · p.{top_hits[0]['page']}" if top_hits else ""
        notif = StudentNotification(
            id=f"NTF-{uuid.uuid4().hex[:6].upper()}",
            certId=body.certId,
            recipientEmail=target_email,
            actionType=action_type,
            subject=body.subject,
            body=body.body,
            reasonCodes=body.reasonCodes,
            policyRef=policy_ref,
            createdAt=now,
            read=False,
        )
        db.upsert_student_notification(notif)

        return SendMailResponse(sent=sent, mode=mode, draft=draft, message=message)

    @app.put("/api/policy", response_model=PolicyRules)
    def update_policy(rules: PolicyRules, _user: dict = Depends(require_faculty)):
        db.save_policy(rules)
        return rules

    @app.post("/api/evals/run")
    def run_evals(_user: dict = Depends(require_faculty)):
        return run_eval_suite(db.list_certificates(), db.list_roster(), db.get_policy())

    @app.post("/api/sheets/flush")
    def flush_sheets(_user: dict = Depends(require_faculty)):
        s = get_settings()
        queued = [r for r in db.list_sheet_rows() if r.status == "QUEUED"]
        synced_remote, msg = append_sheet_rows(queued, s)
        count = db.mark_sheet_rows_synced()
        return {"syncedCount": count, "remoteApiUsed": synced_remote, "message": msg}

    @app.post("/api/demo/reset")
    def reset_demo(_user: dict = Depends(require_faculty)):
        db.reset_demo_data()
        return {"status": "reset", "message": "Database reset to clean 56-case synthetic eval seed."}

    # ==================== POLICY HANDBOOK RAG ====================

    @app.get("/api/rag/documents")
    def rag_list_documents(_user: dict = Depends(require_user)):
        rag_index._ensure_loaded()
        s = get_settings()
        return {
            "engine": "hybrid_bm25_tfidf" + ("+gemini_synthesis" if s.gemini_api_key.strip() else ""),
            "totalChunks": len(rag_index.chunks),
            "documents": [
                {
                    "docId": d.doc_id,
                    "fileName": d.file_name,
                    "kind": d.kind,
                    "pages": d.pages,
                    "chunks": d.chunks,
                    "bytesSize": d.bytes_size,
                }
                for d in rag_index.documents
            ],
        }

    @app.post("/api/rag/upload")
    async def rag_upload_policy(file: UploadFile = File(...), _user: dict = Depends(require_faculty)):
        filename = Path(file.filename or "policy.pdf").name
        ext = Path(filename).suffix.lower()
        if ext not in (".pdf", ".md", ".txt"):
            raise HTTPException(status_code=400, detail=f"Unsupported policy file '{ext}'. Upload PDF, MD, or TXT.")
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Uploaded policy file is empty.")
        if len(content) > 15 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Policy file exceeds 15 MB limit.")

        CUSTOM_POLICY_DIR.mkdir(parents=True, exist_ok=True)
        safe_name = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in filename)
        dest = (CUSTOM_POLICY_DIR / safe_name).resolve()
        if CUSTOM_POLICY_DIR.resolve() not in dest.parents:
            raise HTTPException(status_code=400, detail="Invalid policy path.")
        dest.write_bytes(content)

        rag_index.rebuild()
        info = next((d for d in rag_index.documents if d.file_name == safe_name), None)
        if not info:
            dest.unlink(missing_ok=True)
            rag_index.rebuild()
            raise HTTPException(status_code=400, detail="No readable text found in this PDF.")
        return {
            "document": {
                "docId": info.doc_id,
                "fileName": info.file_name,
                "kind": info.kind,
                "pages": info.pages,
                "chunks": info.chunks,
                "bytesSize": info.bytes_size,
            },
            "totalChunks": len(rag_index.chunks),
            "message": f"Indexed {info.file_name} ({info.pages} page(s), {info.chunks} chunk(s)).",
        }

    @app.delete("/api/rag/documents/{doc_id}")
    def rag_delete_policy(doc_id: str, _user: dict = Depends(require_faculty)):
        rag_index._ensure_loaded()
        target = next((d for d in rag_index.documents if d.doc_id == doc_id), None)
        if not target:
            raise HTTPException(status_code=404, detail="Policy document not found.")
        if target.kind == "builtin":
            raise HTTPException(status_code=400, detail="Built-in policy handbook cannot be deleted.")
        fp = (CUSTOM_POLICY_DIR / target.file_name).resolve()
        if CUSTOM_POLICY_DIR.resolve() in fp.parents and fp.exists():
            fp.unlink()
        rag_index.rebuild()
        return {"deleted": doc_id, "totalChunks": len(rag_index.chunks)}

    @app.post("/api/rag/query")
    def rag_query(body: RagQueryRequest, _user: dict = Depends(require_user)):
        question = body.query.strip()
        if not question:
            raise HTTPException(status_code=400, detail="Query cannot be empty.")
        citations = rag_index.retrieve(question, top_k=body.topK)
        answer, mode, rag_log = synthesize_answer(question, citations, get_settings())
        if rag_log:
            db.append_llm_log(rag_log)
        return {"query": question, "answer": answer, "mode": mode, "citations": citations}

    @app.get("/api/rag/citations/{cert_id}")
    def rag_citations_for_cert(cert_id: str, user: dict = Depends(require_user)):
        found = db.get_certificate(cert_id)
        if not found:
            raise HTTPException(status_code=404, detail="Certificate not found.")
        rec = found[0]
        if user.get("role") == "student" and rec.ownerEmail.lower() != str(user.get("sub", "")).lower():
            raise HTTPException(status_code=403, detail="Access denied.")
        ev = evaluate_record(rec, db.list_certificates(), db.list_roster(), db.get_policy())
        flag_terms = " ".join(c.code.replace("_", " ") for c in ev.checks if c.status != "pass")
        query = f"{rec.extracted.cert_type} {rec.extracted.issuer} {rec.extracted.title} {flag_terms}".strip()
        citations = rag_index.retrieve(query, top_k=4)
        answer, mode, rag_log = synthesize_answer(
            f"Which policy rules apply to this {rec.extracted.cert_type} certificate with flags: {flag_terms or 'none'}?",
            citations,
            get_settings(),
            cert_id=cert_id,
        )
        if rag_log:
            db.append_llm_log(rag_log)
        return {
            "certId": cert_id,
            "queryUsed": query,
            "answer": answer,
            "mode": mode,
            "citations": citations,
        }

    if STATIC_DIST_DIR.exists():
        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str):
            if full_path.startswith("api/"):
                return JSONResponse(status_code=404, content={"detail": "API route not found."})
            candidate = (STATIC_DIST_DIR / full_path).resolve()
            if full_path and STATIC_DIST_DIR.resolve() in candidate.parents and candidate.is_file():
                return FileResponse(str(candidate))
            return FileResponse(str(STATIC_DIST_DIR / "index.html"))

    return app


app = create_app()
