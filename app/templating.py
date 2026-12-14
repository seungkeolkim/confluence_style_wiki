"""템플릿 환경 단일본 — 모든 라우터가 이것을 공유.

필터/글로블(ago, hsize, autolink, mark, state_user, side_spaces...)은
여기서만 등록한다. 라우터마다 Jinja2Templates를 새로 만들면 유령 변수로 500.
"""
from pathlib import Path

from fastapi import Request
from fastapi.templating import Jinja2Templates
from markupsafe import Markup
from sqlalchemy import func, select

from . import config
from .db import SessionLocal
from .models import Space, SpaceMember, User
from .textutil import ago, avatar_color, avatar_initial, autolink, highlight, human_size

BASE_DIR = Path(__file__).resolve().parent
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))

templates.env.filters["ago"] = ago
templates.env.filters["hsize"] = human_size
templates.env.filters["autolink"] = lambda t: Markup(autolink(t))
templates.env.filters["mark"] = lambda t, q: Markup(highlight(t, q))
templates.env.filters["initial"] = avatar_initial
templates.env.filters["avatarcolor"] = avatar_color

templates.env.globals["app_name"] = config.APP_NAME
templates.env.globals["app_emoji"] = config.APP_EMOJI
templates.env.globals["state_user"] = lambda request: getattr(request.state, "user", None)


def _side_spaces(request: Request):
    """사이드바/상단 스페이스 셀렉터 — 매 렌더 계산 (장난감 규모면 충분)."""
    uid = request.session.get("uid")
    if not uid:
        return []
    with SessionLocal() as db:
        user = db.get(User, uid)
        if user is None:
            return []
        q = select(Space)
        if not user.is_admin:
            q = q.join(SpaceMember, SpaceMember.space_id == Space.id).where(
                SpaceMember.user_id == user.id
            )
        return list(db.execute(q.order_by(Space.name)).scalars())


templates.env.globals["side_spaces"] = _side_spaces


def _notif_state(request: Request):
    """상단 벨 — 읽지 않은 수 + 최근 항목."""
    from .models import Notif, Page, Space
    uid = request.session.get("uid")
    if not uid:
        return {"count": 0, "items": []}
    with SessionLocal() as db:
        count = db.execute(
            select(func.count(Notif.id)).where(Notif.user_id == uid, Notif.read_at.is_(None))
        ).scalar_one()
        rows = db.execute(
            select(Notif).where(Notif.user_id == uid).order_by(Notif.created_at.desc()).limit(12)
        ).scalars()
        items = []
        for n in rows:
            href = "/"
            if n.page_id:
                p = db.get(Page, n.page_id)
                href = f"/pages/{p.id}" if p else "/"
            elif n.space_id:
                s = db.get(Space, n.space_id)
                href = f"/spaces/{s.key}" if s else "/"
            items.append({
                "id": n.id, "text": n.text, "href": href,
                "read": bool(n.read_at), "ago": ago(n.created_at),
                "actor": n.actor.display_name if n.actor else "?",
            })
        return {"count": count, "rows": items}


templates.env.globals["notif_state"] = _notif_state
