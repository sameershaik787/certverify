"""End-to-end FastAPI tests verifying auth, upload, eval isolation, and approved mail flow."""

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


def _auth_headers(client: TestClient) -> dict[str, str]:
    resp = client.post(
        "/api/auth/login",
        json={"email": "coordinator.cse@demo-college.edu", "password": "demo-phase2-local"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['token']}"}


def test_health_and_fail_closed_auth(tmp_path, monkeypatch):
    with _make_client(tmp_path, monkeypatch) as client:
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["mailSendMode"] == "gmail_compose_fallback"
        assert client.get("/api/state").status_code == 401


def test_upload_real_pdf_does_not_pollute_eval_benchmark(tmp_path, monkeypatch):
    with _make_client(tmp_path, monkeypatch) as client:
        headers = _auth_headers(client)
        before = client.get("/api/state", headers=headers).json()
        assert before["evalSummary"]["datasetSize"] == 56

        fake_pdf = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
        up = client.post(
            "/api/certificates/upload",
            headers=headers,
            files={"file": ("oracle_test.pdf", fake_pdf, "application/pdf")},
        )
        assert up.status_code == 200
        payload = up.json()
        assert payload["record"]["isEvalCase"] is False
        assert payload["record"]["hasUploadedFile"] is True
        assert payload["record"]["extracted"]["cert_type"] == "certification"

        after = client.get("/api/state", headers=headers).json()
        assert after["evalSummary"]["datasetSize"] == 56


def test_decision_and_explicit_mail_send_fallback(tmp_path, monkeypatch):
    with _make_client(tmp_path, monkeypatch) as client:
        headers = _auth_headers(client)
        dec = client.post(
            "/api/certificates/CERT-2026-001/decision",
            headers=headers,
            json={"decision": "REUPLOAD_REQUESTED", "note": "Please upload signed copy."},
        )
        assert dec.status_code == 200
        assert dec.json()["sheetRow"]["status"] == "QUEUED"

        # Now approver explicitly clicks Send Mail in composer
        send = client.post(
            "/api/mail/send",
            headers=headers,
            json={
                "certId": "CERT-2026-001",
                "to": "student@demo-college.edu",
                "subject": "Action Required: Re-upload Certificate",
                "body": "Please re-upload a signed copy.",
                "reasonCodes": ["MISSING_SIGNATURE"],
            },
        )
        assert send.status_code == 200
        body = send.json()
        assert body["sent"] is False
        assert body["mode"] == "gmail_compose_fallback"
        assert body["draft"]["recipientMasked"] == "st***@demo-college.edu"
