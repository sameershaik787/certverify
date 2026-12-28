"""Environment-driven settings for CertiVerify (never hardcode secrets)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BASE_DIR.parent
DATA_DIR = Path(os.getenv("CERTIVERIFY_DATA_DIR", str(BASE_DIR / "data")))
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = Path(os.getenv("CERTIVERIFY_DB_PATH", str(DATA_DIR / "certiverify.db")))
_DEFAULT_FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"
_LEGACY_DIST = PROJECT_ROOT / "dist"
STATIC_DIST_DIR = Path(
    os.getenv(
        "CERTIVERIFY_STATIC_DIR",
        str(_DEFAULT_FRONTEND_DIST if _DEFAULT_FRONTEND_DIST.exists() else _LEGACY_DIST),
    )
)

DEFAULT_DEV_SECRET = "dev-local-only-change-in-production"


def _load_dotenv_files() -> None:
    """Zero-dependency .env loader (never overwrites explicit environment variables)."""
    for env_path in (PROJECT_ROOT / ".env", BASE_DIR / ".env"):
        if not env_path.is_file():
            continue
        try:
            for raw_line in env_path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                key = key.strip()
                val = val.strip().strip('"').strip("'")
                if key and key not in os.environ:
                    os.environ[key] = val
        except OSError:
            continue


_load_dotenv_files()


@dataclass(frozen=True)
class Settings:
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    auth_secret: str = field(
        default_factory=lambda: os.getenv(
            "CERTIVERIFY_AUTH_SECRET", DEFAULT_DEV_SECRET
        )
    )
    demo_faculty_email: str = field(
        default_factory=lambda: os.getenv(
            "DEMO_FACULTY_EMAIL", "coordinator.cse@demo-college.edu"
        )
    )
    demo_faculty_password: str = field(
        default_factory=lambda: os.getenv("DEMO_FACULTY_PASSWORD", "demo-phase2-local")
    )
    demo_faculty_name: str = field(
        default_factory=lambda: os.getenv(
            "DEMO_FACULTY_NAME", "Dr. S. Padmaja (Faculty Coordinator)"
        )
    )
    demo_student_email: str = field(
        default_factory=lambda: os.getenv(
            "DEMO_STUDENT_EMAIL", "student.demo@demo-college.edu"
        )
    )
    demo_student_password: str = field(
        default_factory=lambda: os.getenv("DEMO_STUDENT_PASSWORD", "student-demo")
    )
    faculty_emails: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            e.strip().lower()
            for e in os.getenv(
                "FACULTY_EMAILS", "coordinator.cse@demo-college.edu"
            ).split(",")
            if e.strip()
        )
    )
    # Vision LLM configuration (optional — local Windows OCR used when unset)
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", ""))
    gemini_model: str = field(
        default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    )
    input_cost_per_1m: float = field(
        default_factory=lambda: float(os.getenv("LLM_INPUT_COST_PER_1M", "0.30"))
    )
    output_cost_per_1m: float = field(
        default_factory=lambda: float(os.getenv("LLM_OUTPUT_COST_PER_1M", "2.50"))
    )
    # Optional Google OAuth Sign-In (Google Identity Services)
    google_client_id: str = field(
        default_factory=lambda: os.getenv("GOOGLE_CLIENT_ID", "")
    )
    google_allowed_domains: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            d.strip().lower()
            for d in os.getenv("GOOGLE_ALLOWED_DOMAINS", "").split(",")
            if d.strip()
        )
    )
    # Optional Google Sheets / Gmail OAuth token
    google_access_token: str = field(
        default_factory=lambda: os.getenv("GOOGLE_ACCESS_TOKEN", "")
    )
    google_sheet_id: str = field(default_factory=lambda: os.getenv("GOOGLE_SHEET_ID", ""))
    google_sheet_tab: str = field(
        default_factory=lambda: os.getenv("GOOGLE_SHEET_TAB", "VerifiedLedger")
    )
    # Optional SMTP settings (e.g., Gmail App Password) for direct Send Mail
    smtp_host: str = field(default_factory=lambda: os.getenv("SMTP_HOST", "smtp.gmail.com"))
    smtp_port: int = field(default_factory=lambda: int(os.getenv("SMTP_PORT", "587")))
    smtp_user: str = field(default_factory=lambda: os.getenv("SMTP_USER", ""))
    smtp_password: str = field(default_factory=lambda: os.getenv("SMTP_PASSWORD", ""))
    smtp_from: str = field(default_factory=lambda: os.getenv("SMTP_FROM", ""))

    max_upload_bytes: int = 10 * 1024 * 1024
    allowed_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            o.strip()
            for o in os.getenv(
                "CORS_ORIGINS",
                "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000",
            ).split(",")
            if o.strip()
        )
    )

    @property
    def mail_send_mode(self) -> str:
        if self.smtp_user and self.smtp_password:
            return "smtp"
        if self.google_access_token:
            return "gmail_api"
        return "gmail_compose_fallback"


def get_settings() -> Settings:
    s = Settings()
    if s.app_env.lower() == "production" and s.auth_secret == DEFAULT_DEV_SECRET:
        raise RuntimeError(
            "Refusing to start in APP_ENV=production with default CERTIVERIFY_AUTH_SECRET. "
            "Set a strong random secret in environment variables."
        )
    return s


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
