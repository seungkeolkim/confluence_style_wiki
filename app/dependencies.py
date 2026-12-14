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


def current_user(request: Request, session: Session = Depends(get_db)) -> User:
    """로그인 필수."""
    user_id = request.session.get("uid")
    user = session.get(User, user_id) if user_id else None
    if user is None:
        next_path = str(request.url.path)
        if request.url.query:
            next_path += "?" + request.url.query
        raise NeedLogin("/login?next=" + quote(next_path, safe="/:?&=%"))
    request.state.user = user
    return user


def current_user_optional(request: Request, session: Session = Depends(get_db)) -> User | None:
    user_id = request.session.get("uid")
    user = session.get(User, user_id) if user_id else None
    if user is not None:
        request.state.user = user
    return user


def role_of(session: Session, user: User, space: Space) -> str | None:
    """유저의 스페이스 역할. 전역 관리자는 무조건 admin. 글로벌 스페이스(샘플/가이드)는 누구나 viewer."""
    if user.is_admin:
        return "admin"
    member = session.execute(
 select(SpaceMember).where(SpaceMember.space_id == space.id, SpaceMember.user_id == user.id)
 ).scalar_one_or_none()
    if member:
        return member.role
    return "viewer" if space.is_global else None


def ensure_role(session: Session, user: User, space: Space, required_role: str) -> str:
    """역할 보장. 부족하면 403."""
    role = role_of(session, user, space)
    rank = ROLE_RANK.get(role or "", 0)
    if rank < ROLE_RANK[required_role]:
        raise HTTPException(403, detail=f"이 작업에는 스페이스 {ROLE_LABEL[required_role]} 권한이 필요해.")
    return role  # type: ignore[return-value]


def space_or_404(session: Session, key: str) -> Space:
    space = session.execute(select(Space).where(Space.key == key)).scalar_one_or_none()
    if space is None:
        raise HTTPException(404, detail="스페이스를 찾을 수 없어.")
    return space


def page_or_404(session: Session, page_id: int) -> Page:
    page = session.get(Page, page_id)
    if page is None:
        raise HTTPException(404, detail="페이지를 찾을 수 없어.")
    return page


def ancestors(session: Session, page: Page) -> list[Page]:
    """루트→부모 체인 (순환 방어)."""
    chain: list[Page] = []
    seen: set[int] = {page.id}
    current = page.parent
    while current is not None and current.id not in seen:
        seen.add(current.id)
        chain.append(current)
        current = current.parent
    chain.reverse()
    return chain


def descendant_ids(session: Session, page: Page) -> set[int]:
    ids: set[int] = set()
    stack = [page]
    while stack:
        current = stack.pop()
        ids.add(current.id)
        for child in current.children:
            if child.id not in ids:
                stack.append(child)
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


def page_access(session: Session, page: Page, user: User) -> tuple[bool, bool]:
    """(볼 수 있나, 편집할 수 있나) — 잠금+행매칭, 전역관리자 통짜 통과."""
    if user.is_admin:
        return True, True
    role = role_of(session, user, page.space)
    if role is None:
        return False, False
    rank = ROLE_RANK.get(role, 0)
    access_rows = list(session.execute(select(PageAccess).where(PageAccess.page_id == page.id)).scalars())

    def match(access_row) -> bool:
        if access_row.user_id == user.id:
            return True
        return bool(access_row.role) and ROLE_RANK.get(access_row.role, 0) <= rank

    can_view = True
    if page.view_locked:
        can_view = any(access_row.can_view and match(access_row) for access_row in access_rows)
    can_edit = rank >= 2
    if can_edit and page.edit_locked:
        can_edit = any(access_row.can_edit and match(access_row) for access_row in access_rows)
    return can_view, can_edit


def viewable_filter(session: Session, pages, user: User):
    """트리/목록/검색용 — 보기 가능한 페이지만 (스페이스별 역할 캐시)."""
    pages = list(pages)
    if user.is_admin:
        return pages
    ranks: dict[int, int] = {}

    def rank_of(space: Space) -> int:
        if space.id not in ranks:
            ranks[space.id] = ROLE_RANK.get(role_of(session, user, space) or "", 0)
        return ranks[space.id]

    ids = [page.id for page in pages]
    rows_by: dict[int, list] = {}
    if ids:
        for access_row in session.execute(select(PageAccess).where(PageAccess.page_id.in_(ids))).scalars():
            rows_by.setdefault(access_row.page_id, []).append(access_row)
    visible = []
    for candidate in pages:
        if not candidate.view_locked and not candidate.edit_locked:
            visible.append(candidate)
            continue
        rank = rank_of(candidate.space)
        access_rows = rows_by.get(candidate.id, [])
        is_viewable = any(
 access_row.can_view
 and (access_row.user_id == user.id or (bool(access_row.role) and ROLE_RANK.get(access_row.role, 0) <= rank))
 for access_row in access_rows
 )
        if is_viewable:
            visible.append(candidate)
    return visible
