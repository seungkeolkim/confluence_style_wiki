"""환경 설정 — 컨테이너(DATABASE_URL=...@db)와 로컬 개발(...@127.0.0.1:9032) 모두 지원."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("WIKI_DATA_DIR", str(BASE_DIR.parent / "data")))
UPLOAD_DIR = Path(os.environ.get("UPLOAD_DIR", str(DATA_DIR / "uploads")))

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql+psycopg://wiki:wiki@127.0.0.1:9032/wiki"
)
SECRET_KEY = os.environ.get("WIKI_SECRET_KEY", "local-dev-secret")
APP_NAME = os.environ.get("WIKI_NAME", "위키")
APP_EMOJI = os.environ.get("WIKI_EMOJI", "📚")
SEED = os.environ.get("WIKI_SEED", "1") != "0"
PORT = int(os.environ.get("WIKI_PORT", "9088"))
UPLOAD_MAX_MB = int(os.environ.get("WIKI_UPLOAD_MAX_MB", "20"))
SESSION_MAX_AGE = 7 * 24 * 3600
