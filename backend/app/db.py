"""SQLite WAL persistence layer for CertiVerify."""

from __future__ import annotations

from contextlib import contextmanager
import json
import sqlite3
from pathlib import Path

from .config import DB_PATH, ensure_dirs
from .schemas import (
    CertificateRecord,
    GmailDraftItem,
    LlmCallLog,
    PolicyRules,
    RosterStudent,
    SheetSyncRow,
    StudentNotification,
)
from .seed_data import (
    INITIAL_POLICY_RULES,
    build_eval_certificates,
    build_initial_llm_logs,
    build_initial_sheet_rows,
    build_roster,
)


@contextmanager
def _connect(db_path: Path = DB_PATH):
    ensure_dirs()
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path = DB_PATH) -> None:
    with _connect(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS policy (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                payload TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS roster (
                roll_no TEXT PRIMARY KEY,
                payload TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS certificates (
                id TEXT PRIMARY KEY,
                is_eval_case INTEGER NOT NULL DEFAULT 0,
                uploaded_at TEXT NOT NULL,
                file_path TEXT,
                payload TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sheet_queue (
                id TEXT PRIMARY KEY,
                cert_id TEXT NOT NULL,
                synced_at TEXT NOT NULL,
                payload TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS gmail_drafts (
                id TEXT PRIMARY KEY,
                cert_id TEXT NOT NULL,
                created_at TEXT NOT NULL,
                payload TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS llm_logs (
                id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                payload TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS student_notifications (
                id TEXT PRIMARY KEY,
                recipient_email TEXT NOT NULL,
                created_at TEXT NOT NULL,
                payload TEXT NOT NULL
            );
            """
        )
        cur = conn.execute("SELECT COUNT(*) AS n FROM certificates")
        if cur.fetchone()["n"] == 0:
            _seed_locked(conn)
        else:
            # Non-destructively merge newly added verified issuers into existing policy
            pol_row = conn.execute("SELECT payload FROM policy WHERE id = 1").fetchone()
            if pol_row:
                pol = PolicyRules.model_validate_json(pol_row["payload"])
                existing_low = {i.lower() for i in pol.approvedIssuers}
                added = [i for i in INITIAL_POLICY_RULES.approvedIssuers if i.lower() not in existing_low]
                if added:
                    pol.approvedIssuers.extend(added)
                    pol.version = INITIAL_POLICY_RULES.version
                    conn.execute(
                        "UPDATE policy SET payload = ? WHERE id = 1",
                        (pol.model_dump_json(),),
                    )


def _seed_locked(conn: sqlite3.Connection) -> None:
    roster = build_roster()
    certs = build_eval_certificates(roster)
    conn.execute(
        "INSERT OR REPLACE INTO policy (id, payload) VALUES (1, ?)",
        (INITIAL_POLICY_RULES.model_dump_json(),),
    )
    for st in roster:
        conn.execute(
            "INSERT OR REPLACE INTO roster (roll_no, payload) VALUES (?, ?)",
            (st.rollNo, st.model_dump_json()),
        )
    for c in certs:
        conn.execute(
            "INSERT OR REPLACE INTO certificates (id, is_eval_case, uploaded_at, file_path, payload) VALUES (?, ?, ?, ?, ?)",
            (c.id, 1 if c.isEvalCase else 0, c.uploadedAt, None, c.model_dump_json()),
        )
    for row in build_initial_sheet_rows():
        conn.execute(
            "INSERT OR REPLACE INTO sheet_queue (id, cert_id, synced_at, payload) VALUES (?, ?, ?, ?)",
            (row.id, row.certId, row.syncedAt, row.model_dump_json()),
        )
    for log in build_initial_llm_logs():
        conn.execute(
            "INSERT OR REPLACE INTO llm_logs (id, timestamp, payload) VALUES (?, ?, ?)",
            (log.id, log.timestamp, log.model_dump_json()),
        )


def reset_demo_data(db_path: Path = DB_PATH) -> None:
    with _connect(db_path) as conn:
        conn.execute("DELETE FROM certificates")
        conn.execute("DELETE FROM sheet_queue")
        conn.execute("DELETE FROM gmail_drafts")
        conn.execute("DELETE FROM llm_logs")
        conn.execute("DELETE FROM student_notifications")
        conn.execute("DELETE FROM policy")
        conn.execute("DELETE FROM roster")
        _seed_locked(conn)


def get_policy(db_path: Path = DB_PATH) -> PolicyRules:
    with _connect(db_path) as conn:
        row = conn.execute("SELECT payload FROM policy WHERE id = 1").fetchone()
        return PolicyRules.model_validate_json(row["payload"])


def save_policy(rules: PolicyRules, db_path: Path = DB_PATH) -> None:
    with _connect(db_path) as conn:
        conn.execute(
            "INSERT OR REPLACE INTO policy (id, payload) VALUES (1, ?)",
            (rules.model_dump_json(),),
        )


def list_roster(db_path: Path = DB_PATH) -> list[RosterStudent]:
    with _connect(db_path) as conn:
        rows = conn.execute("SELECT payload FROM roster ORDER BY roll_no ASC").fetchall()
        return [RosterStudent.model_validate_json(r["payload"]) for r in rows]


def list_certificates(db_path: Path = DB_PATH) -> list[CertificateRecord]:
    with _connect(db_path) as conn:
        rows = conn.execute(
            "SELECT payload FROM certificates ORDER BY is_eval_case ASC, uploaded_at DESC"
        ).fetchall()
        return [CertificateRecord.model_validate_json(r["payload"]) for r in rows]


def get_certificate(cert_id: str, db_path: Path = DB_PATH) -> tuple[CertificateRecord, str | None] | None:
    with _connect(db_path) as conn:
        row = conn.execute(
            "SELECT payload, file_path FROM certificates WHERE id = ?", (cert_id,)
        ).fetchone()
        if not row:
            return None
        return CertificateRecord.model_validate_json(row["payload"]), row["file_path"]


def upsert_certificate(
    record: CertificateRecord,
    file_path: str | None = None,
    db_path: Path = DB_PATH,
) -> None:
    with _connect(db_path) as conn:
        existing = conn.execute(
            "SELECT file_path FROM certificates WHERE id = ?", (record.id,)
        ).fetchone()
        fp = file_path if file_path is not None else (existing["file_path"] if existing else None)
        conn.execute(
            "INSERT OR REPLACE INTO certificates (id, is_eval_case, uploaded_at, file_path, payload) VALUES (?, ?, ?, ?, ?)",
            (record.id, 1 if record.isEvalCase else 0, record.uploadedAt, fp, record.model_dump_json()),
        )


def list_sheet_rows(db_path: Path = DB_PATH) -> list[SheetSyncRow]:
    with _connect(db_path) as conn:
        rows = conn.execute("SELECT payload FROM sheet_queue ORDER BY synced_at DESC").fetchall()
        return [SheetSyncRow.model_validate_json(r["payload"]) for r in rows]


def upsert_sheet_row(row: SheetSyncRow, db_path: Path = DB_PATH) -> None:
    with _connect(db_path) as conn:
        conn.execute("DELETE FROM sheet_queue WHERE cert_id = ?", (row.certId,))
        conn.execute(
            "INSERT OR REPLACE INTO sheet_queue (id, cert_id, synced_at, payload) VALUES (?, ?, ?, ?)",
            (row.id, row.certId, row.syncedAt, row.model_dump_json()),
        )


def mark_sheet_rows_synced(db_path: Path = DB_PATH) -> int:
    with _connect(db_path) as conn:
        rows = conn.execute("SELECT id, cert_id, synced_at, payload FROM sheet_queue").fetchall()
        updated = 0
        for r in rows:
            data = json.loads(r["payload"])
            if data.get("status") == "QUEUED":
                data["status"] = "SYNCED"
                conn.execute(
                    "UPDATE sheet_queue SET payload = ? WHERE id = ?",
                    (json.dumps(data), r["id"]),
                )
                updated += 1
        return updated


def list_drafts(db_path: Path = DB_PATH) -> list[GmailDraftItem]:
    with _connect(db_path) as conn:
        rows = conn.execute("SELECT payload FROM gmail_drafts ORDER BY created_at DESC").fetchall()
        return [GmailDraftItem.model_validate_json(r["payload"]) for r in rows]


def upsert_draft(draft: GmailDraftItem, db_path: Path = DB_PATH) -> None:
    with _connect(db_path) as conn:
        conn.execute("DELETE FROM gmail_drafts WHERE cert_id = ?", (draft.certId,))
        conn.execute(
            "INSERT OR REPLACE INTO gmail_drafts (id, cert_id, created_at, payload) VALUES (?, ?, ?, ?)",
            (draft.id, draft.certId, draft.createdAt, draft.model_dump_json()),
        )


def list_llm_logs(db_path: Path = DB_PATH) -> list[LlmCallLog]:
    with _connect(db_path) as conn:
        rows = conn.execute("SELECT payload FROM llm_logs ORDER BY timestamp DESC LIMIT 200").fetchall()
        return [LlmCallLog.model_validate_json(r["payload"]) for r in rows]


def append_llm_log(log: LlmCallLog, db_path: Path = DB_PATH) -> None:
    with _connect(db_path) as conn:
        conn.execute(
            "INSERT OR REPLACE INTO llm_logs (id, timestamp, payload) VALUES (?, ?, ?)",
            (log.id, log.timestamp, log.model_dump_json()),
        )


def upsert_student_notification(notif: StudentNotification, db_path: Path = DB_PATH) -> None:
    with _connect(db_path) as conn:
        conn.execute(
            "INSERT OR REPLACE INTO student_notifications (id, recipient_email, created_at, payload) VALUES (?, ?, ?, ?)",
            (notif.id, notif.recipientEmail.lower().strip(), notif.createdAt, notif.model_dump_json()),
        )


def list_student_notifications(recipient_email: str, db_path: Path = DB_PATH) -> list[StudentNotification]:
    with _connect(db_path) as conn:
        rows = conn.execute(
            "SELECT payload FROM student_notifications WHERE recipient_email = ? ORDER BY created_at DESC",
            (recipient_email.lower().strip(),),
        ).fetchall()
        return [StudentNotification.model_validate_json(r["payload"]) for r in rows]


def mark_student_notification_read(
    notif_id: str,
    recipient_email: str,
    db_path: Path = DB_PATH,
) -> StudentNotification | None:
    with _connect(db_path) as conn:
        row = conn.execute(
            "SELECT payload FROM student_notifications WHERE id = ? AND recipient_email = ?",
            (notif_id, recipient_email.lower().strip()),
        ).fetchone()
        if not row:
            return None
        notif = StudentNotification.model_validate_json(row["payload"]).model_copy(update={"read": True})
        conn.execute(
            "UPDATE student_notifications SET payload = ? WHERE id = ?",
            (notif.model_dump_json(), notif_id),
        )
        return notif
