"""공통 의존성 — 로그인 사용자, 세션 권한, 플래시, 트리 헬퍼."""
from urllib.parse import quote

from fastapi import Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import Page, PageAccess, Space, SpaceMember, User

ROLE_RANK = {"viewer": 1, "editor": 2, "admin": 3}
ROLE_LABEL = {"viewer": "구경꾼", "editor": "편집자", "admin": "관리자"}


class NeedLogin(Exception):
    """미로그인 — 핸들러가 ?next= 로그인으로 303.

    (의존성이 RedirectResponse를 '리턴'하면 FastAPI가 타입 주석
     `-> User` 때문에 단락시키지 못함 → 예외로 던지는 게 확실함)
    """

    def __init__(self, target: str):
        self.target = target


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """로그인 필수."""
    uid = request.session.get("uid")
    user = db.get(User, uid) if uid else None
    if user is None:
        nxt = str(request.url.path)
        if request.url.query:
            nxt += "?" + request.url.query
        raise NeedLogin("/login?next=" + quote(nxt, safe="/:?&=%"))
    request.state.user = user
    return user


def current_user_optional(request: Request, db: Session = Depends(get_db)) -> User | None:
    uid = request.session.get("uid")
    user = db.get(User, uid) if uid else None
    if user is not None:
        request.state.user = user
    return user


def role_of(db: Session, user: User, space: Space) -> str | None:
    """유저의 스페이스 역할. 전역 관리자는 무조건 admin."""
    if user.is_admin:
        return "admin"
    m = db.execute(
        select(SpaceMember).where(SpaceMember.space_id == space.id, SpaceMember.user_id == user.id)
    ).scalar_one_or_none()
    return m.role if m else None


def ensure_role(db: Session, user: User, space: Space, need: str) -> str:
    """역할 보장. 부족하면 403."""
    role = role_of(db, user, space)
    rank = ROLE_RANK.get(role or "", 0)
    if rank < ROLE_RANK[need]:
        raise HTTPException(403, detail=f"이 작업에는 스페이스 {ROLE_LABEL[need]} 권한이 필요해.")
    return role  # type: ignore[return-value]


def space_or_404(db: Session, key: str) -> Space:
    space = db.execute(select(Space).where(Space.key == key)).scalar_one_or_none()
    if space is None:
        raise HTTPException(404, detail="스페이스를 찾을 수 없어.")
    return space


def page_or_404(db: Session, page_id: int) -> Page:
    page = db.get(Page, page_id)
    if page is None:
        raise HTTPException(404, detail="페이지를 찾을 수 없어.")
    return page


def ancestors(db: Session, page: Page) -> list[Page]:
    """루트→부모 체인 (순환 방어)."""
    chain: list[Page] = []
    seen: set[int] = {page.id}
    cur = page.parent
    while cur is not None and cur.id not in seen:
        seen.add(cur.id)
        chain.append(cur)
        cur = cur.parent
    chain.reverse()
    return chain


def descendant_ids(db: Session, page: Page) -> set[int]:
    ids: set[int] = set()
    stack = [page]
    while stack:
        cur = stack.pop()
        ids.add(cur.id)
        for ch in cur.children:
            if ch.id not in ids:
                stack.append(ch)
    return ids


def flash(request: Request, message: str, kind: str = "info") -> None:
    request.session.setdefault("flash", []).append([kind, message])


def pop_flash(request: Request) -> list[list[str]]:
    items = request.session.pop("flash", [])
    return items


def next_url(next_param: str | None, default: str) -> str:
    """오픈 리다이렉트 방지 — 내부 경로만 허용."""
    if next_param and next_param.startswith("/") and not next_param.startswith("//"):
        return next_param
    return default


def page_access(db: Session, page: Page, user: User) -> tuple[bool, bool]:
    """(볼 수 있나, 편집할 수 있나) — 잠금+행매칭, 전역관리자 통짜 통과."""
    if user.is_admin:
        return True, True
    role = role_of(db, user, page.space)
    if role is None:
        return False, False
    rank = ROLE_RANK.get(role, 0)
    rows = list(db.execute(select(PageAccess).where(PageAccess.page_id == page.id)).scalars())

    def match(rw) -> bool:
        if rw.user_id == user.id:
            return True
        return bool(rw.role) and ROLE_RANK.get(rw.role, 0) <= rank

    can_view = True
    if page.view_locked:
        can_view = any(rw.can_view and match(rw) for rw in rows)
    can_edit = rank >= 2
    if can_edit and page.edit_locked:
        can_edit = any(rw.can_edit and match(rw) for rw in rows)
    return can_view, can_edit


def viewable_filter(db: Session, pages, user: User):
    """트리/목록/검색용 — 보기 가능한 페이지만 (스페이스별 역할 캐시)."""
    pages = list(pages)
    if user.is_admin:
        return pages
    ranks: dict[int, int] = {}

    def rank_of(space: Space) -> int:
        if space.id not in ranks:
            ranks[space.id] = ROLE_RANK.get(role_of(db, user, space) or "", 0)
        return ranks[space.id]

    ids = [p.id for p in pages]
    rows_by: dict[int, list] = {}
    if ids:
        for rw in db.execute(select(PageAccess).where(PageAccess.page_id.in_(ids))).scalars():
            rows_by.setdefault(rw.page_id, []).append(rw)
    out = []
    for p in pages:
        if not p.view_locked and not p.edit_locked:
            out.append(p)
            continue
        rank = rank_of(p.space)
        rws = rows_by.get(p.id, [])
        ok = any(
            rw.can_view
            and (rw.user_id == user.id or (bool(rw.role) and ROLE_RANK.get(rw.role, 0) <= rank))
            for rw in rws
        )
        if ok:
            out.append(p)
    return out
