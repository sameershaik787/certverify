"""Tests for Student Portal RBAC, AI pre-check suggestions, auto-email binding, and inbox mirroring."""

from __future__ import annotations

import importlib
from pathlib import Path

from fastapi.testclient import TestClient


def _make_client(tmp_path: Path, monkeypatch) -> TestClient:
    monkeypatch.setenv("CERTIVERIFY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("CERTIVERIFY_DB_PATH", str(tmp_path / "data" / "test.db"))
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GOOGLE_ACCESS_TOKEN", "")
    monkeypatch.setenv("SMTP_USER", "")
    monkeypatch.setenv("SMTP_PASSWORD", "")
    from app import config, db, main
    importlib.reload(config)
    importlib.reload(db)
    importlib.reload(main)
    return TestClient(main.create_app())


def _faculty_headers(client: TestClient) -> dict[str, str]:
    r = client.post(
        "/api/auth/login",
        json={
            "email": "coordinator.cse@demo-college.edu",
            "password": "demo-phase2-local",
            "role": "faculty_coordinator",
        },
    )
    assert r.status_code == 200
    assert r.json()["role"] == "faculty_coordinator"
    return {"Authorization": f"Bearer {r.json()['token']}"}


def _student_headers(
    client: TestClient,
    email: str = "ananya.student@demo-college.edu",
    name: str = "Ananya Rao",
    roll_no: str = "22CSE045",
) -> dict[str, str]:
    r = client.post(
        "/api/auth/login",
        json={
            "email": email,
            "password": "student-password",
            "role": "student",
            "name": name,
            "rollNo": roll_no,
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["role"] == "student"
    assert body["email"] == email.lower()
    assert body["rollNo"] == roll_no
    return {"Authorization": f"Bearer {body['token']}"}


def test_student_rbac_blocks_faculty_endpoints(tmp_path, monkeypatch):
    with _make_client(tmp_path, monkeypatch) as client:
        sh = _student_headers(client)
        assert client.get("/api/state", headers=sh).status_code == 403
        assert client.post("/api/demo/reset", headers=sh).status_code == 403
        assert client.post("/api/evals/run", headers=sh).status_code == 403
        assert client.post("/api/sheets/flush", headers=sh).status_code == 403
        assert (
            client.post(
                "/api/certificates/CERT-2026-001/decision",
                headers=sh,
                json={"decision": "APPROVED", "note": "self approve"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/mail/send",
                headers=sh,
                json={
                    "certId": "CERT-2026-001",
                    "to": "other@demo-college.edu",
                    "subject": "Spoof",
                    "body": "Spoof",
                },
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/rag/upload",
                headers=sh,
                files={"file": ("hack.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")},
            ).status_code
            == 403
        )


def test_student_upload_ai_suggestions_and_ownership_isolation(tmp_path, monkeypatch):
    with _make_client(tmp_path, monkeypatch) as client:
        sh_a = _student_headers(client, "alice@demo-college.edu", "Alice K", "22CSE011")
        sh_b = _student_headers(client, "bob@demo-college.edu", "Bob M", "22CSE012")

        fake_pdf = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
        up = client.post(
            "/api/certificates/upload",
            headers=sh_a,
            files={"file": ("oracle_cert.pdf", fake_pdf, "application/pdf")},
        )
        assert up.status_code == 200
        payload = up.json()
        cert_id = payload["record"]["id"]
        assert payload["record"]["ownerEmail"] == "alice@demo-college.edu"
        assert payload["record"]["extracted"]["roll_no"] == "22CSE011"
        assert payload["record"]["extracted"]["student_name"] == "Alice K"
        assert len(payload["suggestions"]) >= 1
        assert payload["record"]["aiSuggestions"] == payload["suggestions"]

        # Alice sees her submission; Bob does NOT
        state_a = client.get("/api/student/state", headers=sh_a).json()
        state_b = client.get("/api/student/state", headers=sh_b).json()
        assert any(r["id"] == cert_id for r in state_a["records"])
        assert all(r["id"] != cert_id for r in state_b["records"])

        # Bob is blocked from Alice's file and RAG citations
        assert client.get(f"/api/files/{cert_id}", headers=sh_b).status_code == 403
        assert client.get(f"/api/rag/citations/{cert_id}", headers=sh_b).status_code == 403
        assert client.get(f"/api/files/{cert_id}", headers=sh_a).status_code == 200


def test_reject_mail_auto_binds_email_and_mirrors_to_student_inbox(tmp_path, monkeypatch):
    with _make_client(tmp_path, monkeypatch) as client:
        fh = _faculty_headers(client)
        student_email = "rahul.cs@demo-college.edu"
        sh = _student_headers(client, student_email, "Rahul Sharma", "22CSE099")

        up = client.post(
            "/api/certificates/upload",
            headers=sh,
            files={"file": ("internship.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")},
        )
        assert up.status_code == 200
        cert_id = up.json()["record"]["id"]

        # Faculty rejects -> decision returns recipientEmail automatically
        dec = client.post(
            f"/api/certificates/{cert_id}/decision",
            headers=fh,
            json={"decision": "REJECTED", "note": "Missing authorized signature."},
        )
        assert dec.status_code == 200
        assert dec.json()["recipientEmail"] == student_email

        # Faculty clicks Send Mail -> mirrored into student's inbox (unread)
        send = client.post(
            "/api/mail/send",
            headers=fh,
            json={
                "certId": cert_id,
                "to": student_email,
                "subject": f"Verification Update: Certificate Rejected ({cert_id})",
                "body": "Please upload a signed PDF.",
                "reasonCodes": ["MISSING_SIGNATURE"],
            },
        )
        assert send.status_code == 200

        st = client.get("/api/student/state", headers=sh).json()
        assert len(st["notifications"]) == 1
        notif = st["notifications"][0]
        assert notif["certId"] == cert_id
        assert notif["actionType"] == "REJECTED"
        assert notif["read"] is False
        assert notif["policyRef"] != ""

        # Student marks mail read
        rd = client.post(f"/api/student/notifications/{notif['id']}/read", headers=sh)
        assert rd.status_code == 200
        assert rd.json()["read"] is True

        # Student resubmits fixed copy with reuploadOfId -> preserves owner & skips false DUPLICATE_CERT
        reup = client.post(
            f"/api/certificates/upload?reuploadOfId={cert_id}",
            headers=sh,
            files={"file": ("internship_signed.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")},
        )
        assert reup.status_code == 200
        new_cert = reup.json()["record"]
        assert new_cert["reuploadOfId"] == cert_id
        assert new_cert["ownerEmail"] == student_email
        dup_codes = [c["code"] for c in reup.json()["evaluation"]["checks"]]
        assert "DUPLICATE_CERT" not in dup_codes

        # Faculty approves resubmitted copy -> approval mail appears in student inbox too
        ap = client.post(
            f"/api/certificates/{new_cert['id']}/decision",
            headers=fh,
            json={"decision": "APPROVED", "note": "Signed copy verified."},
        )
        assert ap.status_code == 200
        st_after = client.get("/api/student/state", headers=sh).json()
        assert any(
            n["certId"] == new_cert["id"] and n["actionType"] == "APPROVED"
            for n in st_after["notifications"]
        )
