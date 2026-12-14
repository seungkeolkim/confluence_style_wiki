"""환경 설정 — 컨테이너(DATABASE_URL=...@db)와 로컬 개발(...@127.0.0.1:9032) 모두 지원.

표준변수는 접두사 없이, 앱 특화만 WIKI_ 접두사.
"""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("DATA_DIR", str(BASE_DIR.parent / "data")))
UPLOAD_DIR = Path(os.environ.get("UPLOAD_DIR", str(DATA_DIR / "uploads")))

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql+psycopg://wiki:wiki@127.0.0.1:9032/wiki"
)
SECRET_KEY = os.environ.get("SECRET_KEY", "local-dev-secret")
PORT = int(os.environ.get("PORT", "9088"))
APP_NAME = os.environ.get("WIKI_NAME", "위키")
APP_EMOJI = os.environ.get("WIKI_EMOJI", "📚")
SEED = os.environ.get("WIKI_SEED", "1") != "0"
UPLOAD_MAX_MB = int(os.environ.get("UPLOAD_MAX_MB", "0"))  # 0 = 무제한
SESSION_MAX_AGE = 7 * 24 * 3600
