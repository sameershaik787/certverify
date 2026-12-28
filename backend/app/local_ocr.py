"""Local offline OCR & heuristic parser using Windows Media OCR + Pillow ink check.

Runs cleanly with ZERO API key on Windows 10/11 machines (gracefully returns empty
text on Linux containers where GEMINI_API_KEY is expected to be configured).
"""

from __future__ import annotations

import calendar
import re
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

from PIL import Image, ImageOps

from .schemas import CertType, ExtractedFields, ImageQuality

_WIN_OCR_PS = r"""
param([string]$ImgPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine,Windows.Media.Ocr,ContentType=WindowsRuntime] | Out-Null
[Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime] | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($op, $type) {
    $asTask = $asTaskGeneric.MakeGenericMethod($type)
    $task = $asTask.Invoke($null, @($op))
    $task.Wait(-1) | Out-Null
    $task.Result
}

$fs = [System.IO.File]::OpenRead($ImgPath)
try {
    $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if ($null -eq $engine) {
        $lang = New-Object Windows.Globalization.Language("en-US")
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
    }
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    foreach ($line in $result.Lines) {
        Write-Output $line.Text
    }
} finally {
    $fs.Dispose()
}
"""

_MONTH_MAP = {m.lower(): i for i, m in enumerate(calendar.month_name) if m}
_MONTH_MAP.update({m.lower(): i for i, m in enumerate(calendar.month_abbr) if m})

KNOWN_ISSUERS = [
    ("oracle", "Oracle University"),
    ("nptel", "NPTEL"),
    ("swayam", "SWAYAM"),
    ("coursera", "Coursera"),
    ("edx", "edX"),
    ("udemy", "Udemy"),
    ("aws", "AWS Academy"),
    ("amazon web services", "Amazon Web Services"),
    ("google cloud", "Google Cloud Skills"),
    ("google", "Google"),
    ("microsoft", "Microsoft Learn"),
    ("infosys", "Infosys Springboard"),
    ("aicte", "AICTE Internship Portal"),
    ("cisco", "Cisco Networking Academy"),
    ("ibm", "IBM SkillsBuild"),
    ("nvidia", "NVIDIA Deep Learning Institute"),
    ("github", "GitHub Education"),
    ("meta", "Meta"),
    ("smart india hackathon", "Smart India Hackathon"),
    ("iit madras", "IIT Madras Outreach"),
    ("ieee", "IEEE Chapter"),
]

_STOP_WORDS_FOR_NAME = re.compile(
    r"(certificate|certification|recognition|completion|achievement|university|oracle|"
    r"microsoft|google|amazon|aws|coursera|nptel|swayam|foundation|associate|certified|"
    r"this certifies|above named|recognized|date|signature|officer|director|president|"
    r"evp|vp|ceo|dean|program|course|internship|workshop|hackathon|completed|awarded|"
    r"successfully|rel\s*\d|agent|studio|fusion|customer|success)",
    re.I,
)


def run_windows_ocr(image_path: Path) -> str:
    """Invoke built-in Windows Media OCR and return line-separated text."""
    if sys.platform != "win32":
        return ""
    with tempfile.NamedTemporaryFile("w", suffix=".ps1", delete=False, encoding="utf-8") as ps:
        ps.write(_WIN_OCR_PS)
        ps_path = Path(ps.name)
    try:
        out = subprocess.check_output(
            [
                "powershell",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                str(ps_path),
                "-ImgPath",
                str(image_path.resolve()),
            ],
            stderr=subprocess.DEVNULL,
            timeout=25,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        return out.strip()
    except Exception:
        return ""
    finally:
        ps_path.unlink(missing_ok=True)


def _detect_signature_ink(image_path: Path) -> bool:
    """Estimate dark signature stroke presence in the lower-right / lower-middle band."""
    try:
        with Image.open(image_path) as im:
            gray = ImageOps.grayscale(im.convert("RGB"))
            w, h = gray.size
            # Inspect bottom-right quadrant where signatures almost always live
            crop = gray.crop((int(w * 0.45), int(h * 0.56), int(w * 0.92), int(h * 0.85)))
            pixels = list(crop.getdata())
            if not pixels:
                return False
            dark = sum(1 for p in pixels if p < 95)
            ratio = dark / len(pixels)
            # Signature strokes typically occupy 0.4%–14% of the box (not blank, not solid block)
            return 0.004 <= ratio <= 0.14
    except Exception:
        return False


def _detect_image_quality(image_path: Path) -> ImageQuality:
    try:
        with Image.open(image_path) as im:
            w, h = im.size
            if min(w, h) < 420:
                return "blurry"
            return "clean"
    except Exception:
        return "clean"


def _extract_dates(text: str) -> list[str]:
    found: list[str] = []

    # ISO YYYY-MM-DD
    for m in re.finditer(r"\b(20\d{2})-(\d{2})-(\d{2})\b", text):
        try:
            d = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            found.append(d.isoformat())
        except ValueError:
            pass

    # Month DD, YYYY (e.g., "August 30, 2026" or "Aug 30 2026")
    for m in re.finditer(
        r"\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(20\d{2})\b", text
    ):
        mon = _MONTH_MAP.get(m.group(1).lower())
        if mon:
            try:
                found.append(date(int(m.group(3)), mon, int(m.group(2))).isoformat())
            except ValueError:
                pass

    # DD Month YYYY (e.g., "30 August 2026")
    for m in re.finditer(
        r"\b(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(20\d{2})\b", text
    ):
        mon = _MONTH_MAP.get(m.group(2).lower())
        if mon:
            try:
                found.append(date(int(m.group(3)), mon, int(m.group(1))).isoformat())
            except ValueError:
                pass

    # Deduplicate preserving order
    return list(dict.fromkeys(found))


def _extract_credential_id(text: str) -> str:
    # Explicit labeled ID
    m = re.search(
        r"(?:Credential\s*ID|Certificate\s*ID|Cert(?:ificate)?\s*No\.?|ID|Ref)[:\s#]+([A-Z0-9][A-Z0-9-]{5,24})",
        text,
        re.I,
    )
    if m:
        return m.group(1).strip()

    # Long alphanumeric code token (e.g. Oracle 103526160OFAASOFA)
    for tok in re.findall(r"\b([A-Z0-9]{10,24})\b", text):
        if any(ch.isdigit() for ch in tok) and any(ch.isalpha() for ch in tok):
            return tok
    return ""


def _extract_issuer(text: str) -> str:
    low = text.lower()
    for needle, label in KNOWN_ISSUERS:
        if needle in low:
            return label
    return ""


def _infer_cert_type(text: str, file_name: str) -> CertType:
    comb = f"{text} {file_name}".lower()
    if any(k in comb for k in ("foundations associate", "certified", "certification", "aws certified", "oracle certified", "microsoft certified")):
        return "certification"
    if "intern" in comb:
        return "internship"
    if any(k in comb for k in ("nptel", "coursera", "swayam", "edx", "udemy", "mooc", "course completion")):
        return "mooc"
    if "hack" in comb:
        return "hackathon"
    if "workshop" in comb:
        return "workshop"
    return "certification"


def _extract_student_name(lines: list[str]) -> str:
    # 1. Explicit label pattern
    for i, line in enumerate(lines):
        m = re.search(r"(?:awarded to|presented to|certify that|student name|name)[:\s]+(.+)", line, re.I)
        if m:
            cand = m.group(1).strip(" .,:|-")
            if 3 <= len(cand) <= 42 and not _STOP_WORDS_FOR_NAME.search(cand):
                return cand
            if i + 1 < len(lines):
                nxt = lines[i + 1].strip()
                if 2 <= len(nxt.split()) <= 4 and not _STOP_WORDS_FOR_NAME.search(nxt):
                    return nxt

    # 2. Clean 2-3 word alphabetic name line (handles Oracle/AWS/Google layouts)
    for line in lines:
        clean = line.strip()
        if _STOP_WORDS_FOR_NAME.search(clean):
            continue
        words = clean.split()
        if 2 <= len(words) <= 3 and all(re.match(r"^[A-Za-z.]{2,}$", w) for w in words):
            # Ignore generic words
            if clean.lower() not in ("customer success", "above named", "date issued", "oracle university"):
                return clean
    return ""


def _extract_title(lines: list[str], cert_type: CertType) -> str:
    keywords = ("certified", "associate", "internship", "course", "workshop", "hackathon", "foundation", "specialist", "architect", "practitioner")
    best = ""
    for line in lines:
        if any(k in line.lower() for k in keywords) and len(line) > len(best) and len(line) <= 90:
            if not line.lower().startswith("this certifies"):
                best = line.strip()
    return best or f"{cert_type.title()} Certificate"


def extract_locally(image_path: Path, file_name: str, mime_type: str) -> tuple[ExtractedFields, str]:
    """Run local text extraction: `pypdf` for PDFs, Windows Media OCR + ink check for images."""
    if mime_type == "application/pdf":
        from .rag_engine import extract_pdf_text_plain

        raw_text, _pages = extract_pdf_text_plain(image_path)
        if not raw_text:
            return ExtractedFields(cert_type=_infer_cert_type("", file_name), confidence=0.0), ""
        lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
        cert_type = _infer_cert_type(raw_text, file_name)
        issuer = _extract_issuer(raw_text)
        dates = _extract_dates(raw_text)
        cred_id = _extract_credential_id(raw_text)
        name = _extract_student_name(lines)
        title = _extract_title(lines, cert_type)
        roll_m = re.search(r"\b([A-Z]{2,5}[-_]?\d{3,8})\b", raw_text)
        roll_no = roll_m.group(1) if (roll_m and roll_m.group(1) != cred_id) else ""
        wk_m = re.search(r"(\d+(?:\.\d+)?)\s*(?:weeks?|wks?)\b", raw_text, re.I)
        hr_m = re.search(r"(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b", raw_text, re.I)
        sig_present = bool(
            re.search(
                r"(signed|signature|officer|director|president|evp|dean|coordinator|registrar|authorized|signatory)",
                raw_text,
                re.I,
            )
        )
        seal_present = bool(re.search(r"(certified|badge|seal|university|verified)", raw_text, re.I))
        start_date = dates[0] if len(dates) >= 2 else ""
        end_date = dates[1] if len(dates) >= 2 else (dates[0] if len(dates) == 1 else "")
        score = 0.25 + (0.18 if name else 0) + (0.18 if issuer else 0) + (0.16 if end_date else 0) + (0.11 if cred_id else 0) + (0.06 if sig_present else 0)
        return (
            ExtractedFields(
                student_name=name,
                roll_no=roll_no,
                issuer=issuer,
                cert_type=cert_type,
                title=title,
                start_date=start_date,
                end_date=end_date,
                duration_weeks=float(wk_m.group(1)) if wk_m else 0.0,
                duration_hours=float(hr_m.group(1)) if hr_m else 0.0,
                credential_id=cred_id,
                signature_present=sig_present,
                seal_present=seal_present,
                image_quality="clean",
                confidence=round(min(0.95, score), 2),
            ),
            raw_text,
        )

    raw_text = run_windows_ocr(image_path)
    if not raw_text:
        return (
            ExtractedFields(
                cert_type=_infer_cert_type("", file_name),
                image_quality=_detect_image_quality(image_path),
                confidence=0.0,
            ),
            "",
        )

    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    cert_type = _infer_cert_type(raw_text, file_name)
    issuer = _extract_issuer(raw_text)
    dates = _extract_dates(raw_text)
    cred_id = _extract_credential_id(raw_text)
    name = _extract_student_name(lines)
    title = _extract_title(lines, cert_type)

    roll_m = re.search(r"\b([A-Z]{2,5}[-_]?\d{3,8})\b", raw_text)
    roll_no = roll_m.group(1) if (roll_m and roll_m.group(1) != cred_id) else ""

    wk_m = re.search(r"(\d+(?:\.\d+)?)\s*(?:weeks?|wks?)\b", raw_text, re.I)
    hr_m = re.search(r"(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b", raw_text, re.I)

    has_signatory_title = bool(
        re.search(
            r"(officer|director|president|evp|vice\s+president|ceo|dean|coordinator|registrar|authorized|signatory|chair)",
            raw_text,
            re.I,
        )
    )
    has_sig_ink = _detect_signature_ink(image_path)
    sig_present = has_sig_ink or has_signatory_title
    seal_present = bool(
        re.search(r"(certified|badge|seal|foundations associate|university|verified)", raw_text, re.I)
    )

    start_date = dates[0] if len(dates) >= 2 else ""
    end_date = dates[1] if len(dates) >= 2 else (dates[0] if len(dates) == 1 else "")

    score = 0.25
    if name:
        score += 0.18
    if issuer:
        score += 0.18
    if end_date:
        score += 0.16
    if cred_id:
        score += 0.11
    if sig_present:
        score += 0.06
    conf = round(min(0.94, score), 2)

    fields = ExtractedFields(
        student_name=name,
        roll_no=roll_no,
        issuer=issuer,
        cert_type=cert_type,
        title=title,
        start_date=start_date,
        end_date=end_date,
        duration_weeks=float(wk_m.group(1)) if wk_m else 0.0,
        duration_hours=float(hr_m.group(1)) if hr_m else 0.0,
        credential_id=cred_id,
        signature_present=sig_present,
        seal_present=seal_present,
        image_quality=_detect_image_quality(image_path),
        confidence=conf,
    )
    return fields, raw_text
