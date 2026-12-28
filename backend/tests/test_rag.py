"""Tests for the Hybrid Policy PDF RAG engine & FastAPI endpoints."""

from __future__ import annotations

import importlib
import io
from pathlib import Path

from fastapi.testclient import TestClient


def _build_simple_pdf_bytes(text: str) -> bytes:
    """Create a minimal valid single-page text PDF in pure Python for testing `pypdf`."""
    safe = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 50 720 Td ({safe}) Tj ET".encode("latin-1")
    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(stream)} >> stream\n".encode("latin-1") + stream + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(buf.tell())
        buf.write(obj)
    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        buf.write(f"{off:010d} 00000 n \n".encode("latin-1"))
    buf.write(f"trailer << /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1"))
    return buf.getvalue()


def _make_client(tmp_path: Path, monkeypatch) -> TestClient:
    monkeypatch.setenv("CERTIVERIFY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("CERTIVERIFY_DB_PATH", str(tmp_path / "data" / "rag_test.db"))
    monkeypatch.setenv("GEMINI_API_KEY", "")
    from app import config, db, main, rag_engine
    importlib.reload(config)
    importlib.reload(db)
    importlib.reload(rag_engine)
    importlib.reload(main)
    return TestClient(main.create_app())


def _auth(client: TestClient) -> dict[str, str]:
    r = client.post(
        "/api/auth/login",
        json={"email": "coordinator.cse@demo-college.edu", "password": "demo-phase2-local"},
    )
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_builtin_policy_retrieval_matches_correct_clauses(tmp_path, monkeypatch):
    with _make_client(tmp_path, monkeypatch) as client:
        h = _auth(client)
        docs = client.get("/api/rag/documents", headers=h).json()
        assert docs["totalChunks"] >= 10

        q1 = client.post(
            "/api/rag/query",
            headers=h,
            json={"query": "missing blank signature line needs review"},
        ).json()
        assert "§4.1" in q1["citations"][0]["section"]

        q2 = client.post(
            "/api/rag/query",
            headers=h,
            json={"query": "Oracle AWS vendor certification single issue date no roll number"},
        ).json()
        assert "§2.2" in q2["citations"][0]["section"]


def test_upload_real_policy_pdf_and_retrieve_clause(tmp_path, monkeypatch):
    with _make_client(tmp_path, monkeypatch) as client:
        h = _auth(client)
        pdf_bytes = _build_simple_pdf_bytes(
            "Section 12.4 Quantum Hackathon Rule: All QuantumLab 2026 certificates earn 3 bonus activity credits."
        )
        up = client.post(
            "/api/rag/upload",
            headers=h,
            files={"file": ("quantum_addendum.pdf", pdf_bytes, "application/pdf")},
        )
        assert up.status_code == 200
        doc_id = up.json()["document"]["docId"]

        res = client.post(
            "/api/rag/query",
            headers=h,
            json={"query": "QuantumLab bonus activity credits"},
        ).json()
        assert res["citations"][0]["fileName"] == "quantum_addendum.pdf"
        assert "QuantumLab" in res["citations"][0]["quote"]

        # Clean up uploaded policy doc
        d = client.delete(f"/api/rag/documents/{doc_id}", headers=h)
        assert d.status_code == 200


def test_certificate_citations_endpoint_returns_grounded_evidence(tmp_path, monkeypatch):
    with _make_client(tmp_path, monkeypatch) as client:
        h = _auth(client)
        res = client.get("/api/rag/citations/CERT-2026-001", headers=h)
        assert res.status_code == 200
        data = res.json()
        assert len(data["citations"]) >= 1
        assert "§4.1" in data["citations"][0]["section"] or "signature" in data["citations"][0]["quote"].lower()
