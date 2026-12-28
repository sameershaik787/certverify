"""Tests for FDE audit hardening: PII masking, prod secret guard, typed RAG query, retries & LLM logging."""

from __future__ import annotations

import importlib
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app import config, integrations, pii, rag_engine
from app.schemas import SheetSyncRow


def test_pii_redacts_college_roll_numbers_emails_and_phones():
    raw = "Student 22CSE045 (CS2021045, 21A91A0501, SYN-219) email rahul.sharma@college.edu ph +91 9876543210"
    cleaned = pii.redact_text(raw)
    assert "22CSE045" not in cleaned
    assert "CS2021045" not in cleaned
    assert "21A91A0501" not in cleaned
    assert "SYN-219" not in cleaned
    assert "rahul.sharma@college.edu" not in cleaned
    assert "9876543210" not in cleaned
    assert "[PHONE_REDACTED]" in cleaned


def test_production_env_rejects_default_auth_secret(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("CERTIVERIFY_AUTH_SECRET", config.DEFAULT_DEV_SECRET)
    with pytest.raises(RuntimeError, match="CERTIVERIFY_AUTH_SECRET"):
        config.get_settings()


def test_rag_query_strict_pydantic_validation(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("CERTIVERIFY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("CERTIVERIFY_DB_PATH", str(tmp_path / "data" / "test.db"))
    monkeypatch.setenv("GEMINI_API_KEY", "")
    from app import db, main
    importlib.reload(config)
    importlib.reload(db)
    importlib.reload(main)
    with TestClient(main.create_app()) as client:
        tok = client.post(
            "/api/auth/login",
            json={"email": "coordinator.cse@demo-college.edu", "password": "demo-phase2-local"},
        ).json()["token"]
        headers = {"Authorization": f"Bearer {tok}"}

        assert client.post("/api/rag/query", headers=headers, json={"query": "internship", "topK": 0}).status_code == 422
        assert client.post("/api/rag/query", headers=headers, json={"query": "internship", "topK": 99}).status_code == 422
        assert client.post("/api/rag/query", headers=headers, json={"query": "internship", "topK": "bad"}).status_code == 422
        assert client.post("/api/rag/query", headers=headers, json={"query": "", "topK": 4}).status_code == 422
        ok = client.post("/api/rag/query", headers=headers, json={"query": "internship weeks", "topK": 2})
        assert ok.status_code == 200


def test_rag_gemini_failure_logs_error_instead_of_silent_pass(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key-for-error-test")
    s = config.Settings()
    fake_citations = [
        {"section": "§1.1", "fileName": "policy.md", "page": 1, "quote": "Minimum 4 weeks internship."}
    ]
    with patch("app.rag_engine.httpx.Client") as mock_client, patch("app.rag_engine.time.sleep"):
        mock_client.return_value.__enter__.return_value.post.side_effect = RuntimeError("timeout for test@college.edu")
        answer, mode, log = rag_engine.synthesize_answer("min weeks?", fake_citations, s, cert_id="CERT-TEST")
    assert mode == "extractive_rag"
    assert "Minimum 4 weeks" in answer
    assert log is not None
    assert log.status == "SCHEMA_ERROR"
    assert log.retries == 1
    assert "test@college.edu" not in log.note


def test_sheets_append_retries_on_transient_503(monkeypatch):
    monkeypatch.setenv("GOOGLE_ACCESS_TOKEN", "tok")
    monkeypatch.setenv("GOOGLE_SHEET_ID", "sheet123")
    s = config.Settings()
    row = SheetSyncRow(
        id="ROW-1",
        certId="CERT-1",
        rollNo="SYN-100",
        issuer="NPTEL",
        certType="mooc",
        verdict="PASS_CANDIDATE",
        facultyDecision="APPROVED",
        note="ok",
        syncedAt="2026-12-24T00:00:00Z",
        status="QUEUED",
    )
    resp_503 = MagicMock(status_code=503)
    resp_200 = MagicMock(status_code=200)
    resp_200.raise_for_status.return_value = None

    with patch("app.integrations.httpx.Client") as mock_client, patch("app.integrations.time.sleep"):
        post = mock_client.return_value.__enter__.return_value.post
        post.side_effect = [resp_503, resp_200]
        ok, msg = integrations.append_sheet_rows([row], s, backoff_base=0.01)
    assert ok is True
    assert "Synced 1 row" in msg
    assert post.call_count == 2


def test_dockerfile_copies_policy_rag_and_frontend():
    root = Path(__file__).resolve().parents[2]
    df = (root / "Dockerfile").read_text(encoding="utf-8")
    assert "frontend/package.json" in df
    assert "frontend/src" in df
    assert "backend/data_policies" in df
