"""앱 엔트리 — 미들웨어(세션/CSRF), 예외 페이지, 시드."""
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select
from starlette.middleware.sessions import SessionMiddleware
from starlette.requests import Request as StarletteRequest

from . import config
from .db import SessionLocal, engine
from .dependencies import NeedLogin
from .models import Base, Space, SpaceMember, User
from .templating import templates
from .routers import admin, attachments, auth, pages, search, spaces

BASE_DIR = Path(__file__).resolve().parent


class CsrfMiddleware:
    """모든 POST에 csrf 검증 — 헤더 X-CSRF-Token 또는 폼 필드 csrf.

    토큰은 세션에 매 요청 생성(게트 페이지의 hidden input이 그것을 그림).
    SessionMiddleware 바깥이 아니라 안쪽에서 돌아야 scope['session']을
    읽을 수 있음 → main()의 add_middleware 순서 주의 (Csrf 먼저 추가).

    함정: 폼을 읽으면 receive 스트림이 소진되어 라우트가 매달림(행) →
    바디를 버퍼링해 replay receive를 넘겨야 함 (아래 done 플래그).
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            request = StarletteRequest(scope, receive)
            session = request.session
            if "csrf" not in session:
                session["csrf"] = secrets.token_urlsafe(16)
            if scope["method"] == "POST":
                token = request.headers.get("x-csrf-token")
                body = None
                if not token:
                    body = await request.body()   # 소진됨 → 아래서 replay
                    form = await request.form()
                    token = form.get("csrf")
                if not token or token != session.get("csrf"):
                    resp = HTMLResponse(
                        '<meta charset="utf-8"><body style="font-family:sans-serif;padding:40px">'
                        "<h2>403 — CSRF 토큰 불일치</h2>"
                        '<p><a href="/">홈으로</a> <a href="javascript:history.back()">뒤로</a></p></body>',
                        status_code=403,
                    )
                    await resp(scope, receive, send)
                    return
                if body is not None:
                    done = False

                    async def replay_receive():
                        nonlocal done
                        if not done:
                            done = True
                            return {"type": "http.request", "body": body, "more_body": False}
                        return await receive()

                    await self.app(scope, replay_receive, send)
                    return
        await self.app(scope, receive, send)


@asynccontextmanager
async def lifespan(app: FastAPI):
    config.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(engine)
    _migrate_lite()
    if config.SEED:
        with SessionLocal() as db:
            from .seed import seed
            seed(db)
    yield


def _migrate_lite() -> None:
    """경량 마이그레이션 — 테이블/컬럼/컨스트레인 이름 정리 + 구볼륨 호환."""
    from sqlalchemy import text
    adds = {
        "page_versions": {"summary": "text default ''"},
        "pages": {"view_locked": "boolean default false", "edit_locked": "boolean default false"},
        "comments": {"parent_id": "integer"},
    }
    table_renames = [("notifs", "notifications"),
                     ("page_watchers", "page_watches"),
                     ("space_watchers", "space_watches")]
    column_renames = {
        "inline_comments": [("anchor_pre", "anchor_before"), ("anchor_post", "anchor_after"),
                            ("anchor_sel", "anchor_selected")],
        "attachments": [("stored_name", "storage_name")],
    }
    constraint_renames = [("space_members", "uq_space_user", "uq_space_member"),
                          ("page_watches", "uq_pw", "uq_page_watch"),
                          ("space_watches", "uq_sw", "uq_space_watch")]
    with engine.begin() as conn:
        for old, new in table_renames:
            src = conn.execute(text("select to_regclass(:t)"), {"t": old}).scalar()
            dst = conn.execute(text("select to_regclass(:t)"), {"t": new}).scalar()
            if src and not dst:
                conn.execute(text(f"alter table {old} rename to {new}"))
            if src and dst:
                # 구 모델명으로(','?) 만들어진 빈 잔여 테이블 제거
                conn.execute(text(f"drop table if exists {old}"))
            # 인덱스명도 정리 (ix_notifs_* → ix_notifications_*)
            idxs = conn.execute(text(
                "select relname from pg_class where relkind='i' "
                "and relnamespace='public'::regnamespace and relname like :p || '_%'"
            ), {"p": "ix_" + old}).scalars()
            for ixn in idxs:
                conn.execute(text(
                    f"alter index {ixn} rename to ix_{new}_{ixn[len(old) + 1:]}"
                ))
            # 구 테이블명이 박힌 컨스트레인도 정리 (notifs_pkey → notifications_pkey)
            names = conn.execute(text(
                "select conname from pg_constraint "
                "where conrelid=cast(:t as regclass) and conname like :p || '_%'"
            ), {"t": new, "p": old}).scalars()
            for cn in names:
                conn.execute(text(
                    f"alter table {new} rename constraint {cn} to {new}_{cn[len(old) + 1:]}"
                ))
        for t, spec in adds.items():
            existing = {
                r[0] for r in conn.execute(text(
                    "select column_name from information_schema.columns where table_name=:t"
                ), {"t": t})
            }
            if not existing:
                continue
            for c, ddl in spec.items():
                if c not in existing:
                    conn.execute(text(f"alter table {t} add column {c} {ddl}"))
        for t, items in column_renames.items():
            existing = {
                r[0] for r in conn.execute(text(
                    "select column_name from information_schema.columns where table_name=:t"
                ), {"t": t})
            }
            if not existing:
                continue
            for a, b in items:
                if a in existing and b not in existing:
                    conn.execute(text(f"alter table {t} rename column {a} to {b}"))
        for t, a, b in constraint_renames:
            has = conn.execute(text(
                "select count(*) from pg_constraint where conname=:n and conrelid=cast(:t as regclass)"
            ), {"n": a, "t": t}).scalar()
            if has:
                conn.execute(text(f"alter table {t} rename constraint {a} to {b}"))
        # 드래프트 첨부 — attachments.page_id 는널 허용 (페이지 저장 전에 올린 첨부)
        nn = conn.execute(text(
            "select is_nullable from information_schema.columns "
            "where table_name='attachments' and column_name='page_id'"
        )).scalar()
        if nn == "NO":
            conn.execute(text("alter table attachments alter column page_id drop not null"))


app = FastAPI(title=f"{config.APP_EMOJI} {config.APP_NAME}", lifespan=lifespan)

# 추가 순서: Csrf 먼저 → Session이 바깥, Csrf가 안쪽 (scope['session'] 선설정)
app.add_middleware(CsrfMiddleware)
app.add_middleware(
    SessionMiddleware,
    secret_key=config.SECRET_KEY,
    session_cookie="wiki_session",
    max_age=config.SESSION_MAX_AGE,
    same_site="lax",
)

app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")

app.include_router(auth.router)
app.include_router(spaces.router)
app.include_router(pages.router)
app.include_router(attachments.router)
app.include_router(search.router)
app.include_router(admin.router)


@app.exception_handler(NeedLogin)
async def need_login_handler(request: Request, exc: NeedLogin):
    return RedirectResponse(exc.target, status_code=303)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    if exc.status_code in (403, 404, 413):
        user = None
        uid = request.session.get("uid")
        if uid:
            with SessionLocal() as db:
                user = db.get(User, uid)
        return templates.TemplateResponse(
            request,
            f"{exc.status_code}.html",
            {"detail": exc.detail, "user": user, "flashes": []},
            status_code=exc.status_code,
        )
    return HTMLResponse(str(exc.detail), status_code=exc.status_code)


@app.get("/healthz")
def healthz():
    with SessionLocal() as db:
        users = db.execute(select(func.count(User.id))).scalar_one()
    return {"ok": True, "users": users}


@app.get("/debug-session")
def debug_session(request: Request):
    s = request.session
    return {"csrf": s.get("csrf"), "uid": s.get("uid"), "keys": sorted(list(s.keys()))}
