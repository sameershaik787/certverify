"""Explainable Hybrid RAG engine for Department Policy PDFs & Markdown handbooks.

Architecture (zero heavy vector DB bloat — easy to audit & explain line by line):
1. Parses uploaded policy `.pdf` (page-aware via `pypdf`), `.md`, and `.txt` files.
2. Chunks by Markdown section headings (`## §x.y ...`) or overlapping word windows
   preserving `{doc_id, file_name, section, page, text}`.
3. Indexes chunks with hybrid BM25 + TF-IDF cosine similarity (deterministic,
   instant, offline).
4. Optional grounded synthesis via Gemini REST when `GEMINI_API_KEY` is configured,
   strictly instructed to cite ONLY retrieved `[section]` clauses.
"""

from __future__ import annotations

import hashlib
import math
import re
import time
import uuid
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

import httpx
from pypdf import PdfReader

from .config import BASE_DIR, DATA_DIR, Settings
from .pii import redact_text
from .schemas import LlmCallLog

DEFAULT_POLICY_DIR = BASE_DIR / "data_policies"
CUSTOM_POLICY_DIR = DATA_DIR / "policy_uploads"

_STOPWORDS = frozenset(
    {
        "the", "and", "for", "that", "this", "with", "from", "are", "was", "were",
        "have", "has", "had", "not", "but", "can", "will", "into", "your", "must",
        "may", "all", "any", "only", "when", "then", "than", "also", "such", "its",
        "their", "should", "shall", "would", "could", "there", "where", "which",
        "what", "who", "how", "about", "after", "before", "under", "over", "each",
    }
)

_TOKEN_RE = re.compile(r"[a-z0-9_§]+(?:\.[0-9]+)?")


def tokenize(text: str) -> list[str]:
    return [
        t
        for t in _TOKEN_RE.findall(text.lower())
        if len(t) >= 2 and t not in _STOPWORDS
    ]


@dataclass
class PolicyChunk:
    chunk_id: str
    doc_id: str
    file_name: str
    section: str
    page: int
    text: str
    tokens: list[str]
    tf: Counter[str]


@dataclass
class PolicyDocumentInfo:
    doc_id: str
    file_name: str
    kind: Literal["builtin", "uploaded"]
    pages: int
    chunks: int
    bytes_size: int


def _doc_id_for(file_name: str, kind: str) -> str:
    return hashlib.sha1(f"{kind}:{file_name}".encode("utf-8")).hexdigest()[:10]


def _chunk_markdown(doc_id: str, file_name: str, raw_text: str) -> list[PolicyChunk]:
    """Split Markdown by `##` headings while preserving exact clause identifiers."""
    chunks: list[PolicyChunk] = []
    current_section = "Overview"
    buf: list[str] = []

    def flush() -> None:
        body = " ".join(ln.strip() for ln in buf if ln.strip()).strip()
        if len(body) < 25:
            return
        toks = tokenize(f"{current_section} {body}")
        cid = f"{doc_id}-{len(chunks) + 1:02d}"
        chunks.append(
            PolicyChunk(
                chunk_id=cid,
                doc_id=doc_id,
                file_name=file_name,
                section=current_section,
                page=1,
                text=body,
                tokens=toks,
                tf=Counter(toks),
            )
        )

    for line in raw_text.splitlines():
        if line.startswith("## ") or line.startswith("### "):
            flush()
            buf = []
            current_section = line.lstrip("#").strip()
        elif line.startswith("# "):
            continue
        else:
            buf.append(line)
    flush()
    return chunks


def _chunk_pdf(doc_id: str, file_name: str, path: Path) -> tuple[list[PolicyChunk], int]:
    """Extract PDF page by page with `pypdf`, building overlapping chunks per page."""
    reader = PdfReader(str(path))
    chunks: list[PolicyChunk] = []
    page_count = len(reader.pages)

    for p_idx, page in enumerate(reader.pages, start=1):
        txt = (page.extract_text() or "").strip()
        if not txt:
            continue
        words = txt.split()
        # Clean ~140-word windows with 30-word overlap so clauses aren't cut mid-thought
        win, step = 140, 110
        if len(words) <= win:
            slices = [words]
        else:
            slices = [words[i : i + win] for i in range(0, len(words), step)]
        for s_idx, w_slice in enumerate(slices):
            body = " ".join(w_slice).strip()
            if len(body) < 20:
                continue
            sec_m = re.search(r"(§\s*\d+(?:\.\d+)?|Section\s+\d+(?:\.\d+)?)", body, re.I)
            sec_label = sec_m.group(1) if sec_m else f"Page {p_idx}" + (f" · Part {s_idx + 1}" if len(slices) > 1 else "")
            toks = tokenize(f"{sec_label} {body}")
            chunks.append(
                PolicyChunk(
                    chunk_id=f"{doc_id}-{len(chunks) + 1:02d}",
                    doc_id=doc_id,
                    file_name=file_name,
                    section=sec_label,
                    page=p_idx,
                    text=body,
                    tokens=toks,
                    tf=Counter(toks),
                )
            )
    return chunks, page_count


def extract_pdf_text_plain(path: Path, max_pages: int = 10) -> tuple[str, int]:
    """Extract plain text from a certificate PDF via `pypdf`."""
    try:
        reader = PdfReader(str(path))
        pages = []
        for page in reader.pages[:max_pages]:
            t = (page.extract_text() or "").strip()
            if t:
                pages.append(t)
        return "\n".join(pages), len(reader.pages)
    except Exception:
        return "", 0


class PolicyRAGIndex:
    """In-memory hybrid BM25 + TF-IDF cosine retriever rebuilt automatically on upload/delete."""

    def __init__(self) -> None:
        self.chunks: list[PolicyChunk] = []
        self.documents: list[PolicyDocumentInfo] = []
        self._idf: dict[str, float] = {}
        self._avg_len: float = 1.0
        self._loaded_dirs: tuple[str, str] | None = None

    def rebuild(self, custom_dir: Path | None = None) -> None:
        c_dir = custom_dir or CUSTOM_POLICY_DIR
        c_dir.mkdir(parents=True, exist_ok=True)
        DEFAULT_POLICY_DIR.mkdir(parents=True, exist_ok=True)

        chunks: list[PolicyChunk] = []
        docs: list[PolicyDocumentInfo] = []

        for kind, folder in (("builtin", DEFAULT_POLICY_DIR), ("uploaded", c_dir)):
            for fp in sorted(folder.iterdir()):
                if not fp.is_file():
                    continue
                ext = fp.suffix.lower()
                if ext not in (".pdf", ".md", ".txt"):
                    continue
                doc_id = _doc_id_for(fp.name, kind)
                try:
                    if ext == ".pdf":
                        doc_chunks, pages = _chunk_pdf(doc_id, fp.name, fp)
                    else:
                        raw = fp.read_text(encoding="utf-8", errors="replace")
                        doc_chunks = _chunk_markdown(doc_id, fp.name, raw)
                        pages = 1
                except Exception:
                    continue
                if doc_chunks:
                    chunks.extend(doc_chunks)
                    docs.append(
                        PolicyDocumentInfo(
                            doc_id=doc_id,
                            file_name=fp.name,
                            kind=kind,  # type: ignore[arg-type]
                            pages=pages,
                            chunks=len(doc_chunks),
                            bytes_size=fp.stat().st_size,
                        )
                    )

        self.chunks = chunks
        self.documents = docs
        self._compute_stats()
        self._loaded_dirs = (str(DEFAULT_POLICY_DIR), str(c_dir))

    def _ensure_loaded(self, custom_dir: Path | None = None) -> None:
        c_dir = custom_dir or CUSTOM_POLICY_DIR
        if self._loaded_dirs != (str(DEFAULT_POLICY_DIR), str(c_dir)):
            self.rebuild(c_dir)

    def _compute_stats(self) -> None:
        n = len(self.chunks)
        if n == 0:
            self._idf = {}
            self._avg_len = 1.0
            return
        df: Counter[str] = Counter()
        total_len = 0
        for ch in self.chunks:
            total_len += len(ch.tokens)
            for tok in ch.tf.keys():
                df[tok] += 1
        self._avg_len = max(1.0, total_len / n)
        self._idf = {
            tok: math.log(1.0 + (n - count + 0.5) / (count + 0.5))
            for tok, count in df.items()
        }

    def retrieve(
        self,
        query: str,
        top_k: int = 4,
        custom_dir: Path | None = None,
    ) -> list[dict]:
        self._ensure_loaded(custom_dir)
        q_tokens = tokenize(query)
        if not q_tokens or not self.chunks:
            return []
        q_tf = Counter(q_tokens)
        q_norm = math.sqrt(sum((cnt * self._idf.get(t, 0.0)) ** 2 for t, cnt in q_tf.items())) or 1.0

        k1, b = 1.5, 0.75
        scored: list[tuple[float, list[str], PolicyChunk]] = []

        for ch in self.chunks:
            dl = len(ch.tokens)
            bm25 = 0.0
            dot = 0.0
            matched: list[str] = []
            for t, q_cnt in q_tf.items():
                f = ch.tf.get(t, 0)
                if f <= 0:
                    continue
                idf = self._idf.get(t, 0.0)
                bm25 += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * dl / self._avg_len))
                dot += (q_cnt * idf) * (f * idf)
                matched.append(t)

            if not matched:
                continue
            d_norm = math.sqrt(sum((cnt * self._idf.get(t, 0.0)) ** 2 for t, cnt in ch.tf.items())) or 1.0
            cosine = dot / (q_norm * d_norm)
            # Hybrid blend: BM25 normalized softly + TF-IDF cosine similarity
            hybrid = round(min(1.0, (bm25 / (bm25 + 4.5)) * 0.58 + cosine * 0.42), 3)
            scored.append((hybrid, sorted(set(matched)), ch))

        scored.sort(key=lambda x: x[0], reverse=True)
        results = []
        for score, matched, ch in scored[:top_k]:
            snippet = ch.text if len(ch.text) <= 320 else ch.text[:317].rsplit(" ", 1)[0] + "..."
            results.append(
                {
                    "chunkId": ch.chunk_id,
                    "docId": ch.doc_id,
                    "fileName": ch.file_name,
                    "section": ch.section,
                    "page": ch.page,
                    "score": score,
                    "matchedTerms": matched[:6],
                    "quote": snippet,
                }
            )
        return results


rag_index = PolicyRAGIndex()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _estimate_cost(in_tok: int, out_tok: int, settings: Settings) -> float:
    return round(
        (in_tok / 1_000_000.0) * settings.input_cost_per_1m
        + (out_tok / 1_000_000.0) * settings.output_cost_per_1m,
        6,
    )


def synthesize_answer(
    query: str,
    citations: list[dict],
    settings: Settings,
    cert_id: str = "RAG-QA",
) -> tuple[str, Literal["gemini_rag", "extractive_rag"], LlmCallLog | None]:
    """Generate a grounded answer strictly from retrieved policy chunks.

    Every live Gemini call (including failures/retries) returns an `LlmCallLog`
    so the caller persists it to the observability ledger.
    """
    if not citations:
        return (
            "No matching clause was found in the indexed policy documents. Upload the relevant department policy PDF or rephrase the question.",
            "extractive_rag",
            None,
        )

    if settings.gemini_api_key.strip():
        context_block = "\n\n".join(
            f"[{c['section']} — {c['fileName']} p.{c['page']}]\n{c['quote']}"
            for c in citations
        )
        prompt = (
            "You are a college academic-credit policy assistant. Answer the question "
            "concisely (2–4 sentences) using ONLY the policy excerpts below. Cite exact section "
            "codes like [§4.1] inline. If the excerpts do not answer it, say so.\n\n"
            f"POLICY EXCERPTS:\n{context_block}\n\nQUESTION: {query}"
        )
        endpoint = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{settings.gemini_model}:generateContent?key={settings.gemini_api_key}"
        )
        t0 = time.perf_counter()
        retries = 0
        last_err = ""
        for attempt in range(2):
            try:
                with httpx.Client(timeout=20.0) as client:
                    resp = client.post(
                        endpoint,
                        json={
                            "contents": [{"parts": [{"text": prompt}]}],
                            "generationConfig": {"temperature": 0.1},
                        },
                    )
                if resp.status_code in (429, 500, 502, 503, 504) and attempt < 1:
                    retries += 1
                    time.sleep(0.5)
                    continue
                resp.raise_for_status()
                data = resp.json()
                latency_ms = int((time.perf_counter() - t0) * 1000)
                usage = data.get("usageMetadata", {})
                in_tok = int(usage.get("promptTokenCount", 0))
                out_tok = int(usage.get("candidatesTokenCount", 0))
                text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
                if text:
                    log = LlmCallLog(
                        id=f"RAG-{uuid.uuid4().hex[:6].upper()}",
                        timestamp=_now_iso(),
                        certId=cert_id,
                        model=settings.gemini_model,
                        promptVersion="rag_synthesis",
                        latencyMs=latency_ms,
                        inputTokens=in_tok,
                        outputTokens=out_tok,
                        costUsd=_estimate_cost(in_tok, out_tok, settings),
                        status="RETRY_OK" if retries > 0 else "OK",
                        retries=retries,
                        note=redact_text(f"Grounded answer citing {len(citations)} policy chunk(s)."),
                    )
                    return text, "gemini_rag", log
            except Exception as exc:
                last_err = redact_text(str(exc))[:160]
                if attempt < 1:
                    retries += 1
                    time.sleep(0.5)

        latency_ms = int((time.perf_counter() - t0) * 1000)
        err_log = LlmCallLog(
            id=f"RAG-{uuid.uuid4().hex[:6].upper()}",
            timestamp=_now_iso(),
            certId=cert_id,
            model=settings.gemini_model,
            promptVersion="rag_synthesis",
            latencyMs=latency_ms,
            inputTokens=0,
            outputTokens=0,
            costUsd=0.0,
            status="SCHEMA_ERROR",
            retries=retries,
            note=f"RAG Gemini failed, used extractive fallback: {last_err}",
        )
        top = citations[0]
        refs = ", ".join(f"{c['section']} ({c['fileName']}, p.{c['page']})" for c in citations[:3])
        return (
            f"Based on {top['section']} ({top['fileName']}, p.{top['page']}): {top['quote']} Relevant citations: {refs}.",
            "extractive_rag",
            err_log,
        )

    # Deterministic grounded synthesis (always faithful to exact retrieved text!)
    top = citations[0]
    refs = ", ".join(f"{c['section']} ({c['fileName']}, p.{c['page']})" for c in citations[:3])
    answer = f"Based on {top['section']} ({top['fileName']}, p.{top['page']}): {top['quote']} Relevant citations: {refs}."
    return answer, "extractive_rag", None
