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
from .text_utils import ago, avatar_color, avatar_initial, autolink, highlight, human_size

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


def _side_ctx(request: Request):
    """사이드바 컨텍스트 — 스페이스 안이면 스페이스 헤더+트리, 밖이면 홈 메뉴.

    컨플루언스: 스페이스 안에서는 페이지 트리 전체가 좌측 네비게이션에 산다.
    """
    from .dependencies import ancestors, role_of, viewable_filter
    from .models import Page, PageWatch, Space, SpaceMember, SpaceWatch, User

    uid = request.session.get("uid")
    empty = {"space": None, "role": None, "by_parent": {}, "current": None,
             "open_ids": set(), "pages": [], "spaces": [], "starred": [],
             "recent": [], "watched_space": False}
    if not uid:
        return empty
    path = request.url.path
    with SessionLocal() as db:
        user = db.get(User, uid)
        if user is None:
            return empty
        space = current = None
        open_ids = set()
        if path.startswith("/spaces/"):
            key = path[len("/spaces/"):].split("/")[0]
            space = db.execute(select(Space).where(Space.key == key)).scalar_one_or_none()
        elif path.startswith("/pages/"):
            pid = path[len("/pages/"):].split("/")[0]
            if pid.isdigit():
                page = db.get(Page, int(pid))
                if page is not None:
                    space = page.space
                    current = page
                    open_ids = {a.id for a in ancestors(db, page)} | {page.id}
        spaces = _side_spaces(request)
        starred = [w.page for w in db.execute(
            select(PageWatch).where(PageWatch.user_id == uid)).scalars() if w.page]
        sids = [s.id for s in spaces]
        recent = []
        if sids:
            recent = list(db.execute(
                select(Page).where(Page.space_id.in_(sids))
                .order_by(Page.updated_at.desc()).limit(6)).scalars())
        role = role_of(db, user, space) if space else None
        pages = viewable_filter(
            db, list(db.execute(
                select(Page).where(Page.space_id == space.id)
                .order_by(Page.rank, Page.id)).scalars()), user) if space else []
        by_parent = {}
        for p in pages:
            by_parent.setdefault(p.parent_id, []).append(p)
        watched_space = bool(space and db.execute(select(SpaceWatch).where(
            SpaceWatch.space_id == space.id, SpaceWatch.user_id == uid)).scalar_one_or_none())
        return {"space": space, "role": role, "by_parent": by_parent, "current": current,
                "open_ids": open_ids, "pages": pages, "spaces": spaces, "starred": starred,
                "recent": recent, "watched_space": watched_space}


templates.env.globals["side_ctx"] = _side_ctx


def _notif_state(request: Request):
    """상단 벨 — 읽지 않은 수 + 최근 항목."""
    from .models import Notification, Page, Space
    uid = request.session.get("uid")
    if not uid:
        return {"count": 0, "items": []}
    with SessionLocal() as db:
        count = db.execute(
            select(func.count(Notification.id)).where(Notification.user_id == uid, Notification.read_at.is_(None))
        ).scalar_one()
        rows = db.execute(
            select(Notification).where(Notification.user_id == uid).order_by(Notification.created_at.desc()).limit(12)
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
