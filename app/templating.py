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
templates.env.filters["autolink"] = lambda text: Markup(autolink(text))
templates.env.filters["mark"] = lambda text, stmt: Markup(highlight(text, stmt))
templates.env.filters["initial"] = avatar_initial
templates.env.filters["avatarcolor"] = avatar_color

templates.env.globals["app_name"] = config.APP_NAME
templates.env.globals["app_emoji"] = config.APP_EMOJI
templates.env.globals["state_user"] = lambda request: getattr(request.state, "user", None)


def _side_spaces(request: Request):
    """사이드바/상단 스페이스 셀렉터 — 매 렌더 계산 (장난감 규모면 충분)."""
    user_id = request.session.get("uid")
    if not user_id:
        return []
    with SessionLocal() as session:
        user = session.get(User, user_id)
        if user is None:
            return []
        stmt = select(Space)
        if not user.is_admin:
            stmt = stmt.join(SpaceMember, SpaceMember.space_id == Space.id).where(
                SpaceMember.user_id == user.id
            )
        return list(session.execute(stmt.order_by(Space.name)).scalars())


templates.env.globals["side_spaces"] = _side_spaces


def _side_ctx(request: Request):
    """사이드바 컨텍스트 — 스페이스 안이면 스페이스 헤더+트리, 밖이면 홈 메뉴.

    컨플루언스: 스페이스 안에서는 페이지 트리 전체가 좌측 네비게이션에 산다.
    """
    from .dependencies import ancestors, role_of, viewable_filter
    from .models import Page, PageWatch, Space, SpaceMember, SpaceWatch, User

    user_id = request.session.get("uid")
    empty = {"space": None, "role": None, "by_parent": {}, "current": None,
             "open_ids": set(), "pages": [], "spaces": [], "starred": [],
             "recent": [], "watched_space": False}
    if not user_id:
        return empty
    path = request.url.path
    with SessionLocal() as session:
        user = session.get(User, user_id)
        if user is None:
            return empty
        space = current = None
        open_ids = set()
        if path.startswith("/spaces/"):
            key = path[len("/spaces/"):].split("/")[0]
            space = session.execute(select(Space).where(Space.key == key)).scalar_one_or_none()
        elif path.startswith("/pages/"):
            page_id_text = path[len("/pages/"):].split("/")[0]
            if page_id_text.isdigit():
                page = session.get(Page, int(page_id_text))
                if page is not None:
                    space = page.space
                    current = page
                    open_ids = {ancestor.id for ancestor in ancestors(session, page)} | {page.id}
        spaces = _side_spaces(request)
        starred = [watch.page for watch in session.execute(
 select(PageWatch).where(PageWatch.user_id == user_id)).scalars() if watch.page]
        space_ids = [space.id for space in spaces]
        recent = []
        if space_ids:
            recent = list(session.execute(
                select(Page).where(Page.space_id.in_(space_ids))
                .order_by(Page.updated_at.desc()).limit(6)).scalars())
        role = role_of(session, user, space) if space else None
        pages = viewable_filter(
 session, list(session.execute(
                select(Page).where(Page.space_id == space.id)
 .order_by(Page.rank, Page.id)).scalars()), user) if space else []
        by_parent = {}
        for page in pages:
            by_parent.setdefault(page.parent_id, []).append(page)
        watched_space = bool(space and session.execute(select(SpaceWatch).where(
            SpaceWatch.space_id == space.id, SpaceWatch.user_id == user_id)).scalar_one_or_none())
        return {"space": space, "role": role, "by_parent": by_parent, "current": current,
                "open_ids": open_ids, "pages": pages, "spaces": spaces, "starred": starred,
                "recent": recent, "watched_space": watched_space}


templates.env.globals["side_ctx"] = _side_ctx


def _notif_state(request: Request):
    """상단 벨 — 읽지 않은 수 + 최근 항목."""
    from .models import Notification, Page, Space
    user_id = request.session.get("uid")
    if not user_id:
        return {"count": 0, "items": []}
    with SessionLocal() as session:
        count = session.execute(
 select(func.count(Notification.id)).where(Notification.user_id == user_id, Notification.read_at.is_(None))
 ).scalar_one()
        rows = session.execute(
 select(Notification).where(Notification.user_id == user_id).order_by(Notification.created_at.desc()).limit(12)
 ).scalars()
        items = []
        for notification in rows:
            href = "/"
            if notification.page_id:
                page = session.get(Page, notification.page_id)
                href = f"/pages/{page.id}" if page else "/"
            elif notification.space_id:
                space = session.get(Space, notification.space_id)
                href = f"/spaces/{space.key}" if space else "/"
            items.append({
                "id": notification.id, "text": notification.text, "href": href,
                "read": bool(notification.read_at), "ago": ago(notification.created_at),
                "actor": notification.actor.display_name if notification.actor else "?",
            })
        return {"count": count, "rows": items}


templates.env.globals["notif_state"] = _notif_state
