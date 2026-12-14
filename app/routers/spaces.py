"""스페이스 — 대시보드, 생성, 트리, 구성원/권한, 설정."""
from fastapi import APIRouter, Depends, Form, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..dependencies import (
    ROLE_LABEL,
    ancestors,
    current_user,
    descendant_ids,
    ensure_role,
    flash,
    page_access,
    page_or_404,
    pop_flash,
    role_of,
    space_or_404,
    viewable_filter,
)
from ..models import Attachment, Comment, Page, PageVersion, Space, SpaceMember, SpaceWatch, User
from ..templating import templates

router = APIRouter()

ROLES = ["viewer", "editor", "admin"]


def _page_count(session: Session, space: Space) -> int:
    return session.execute(select(func.count(Page.id)).where(Page.space_id == space.id)).scalar_one()


def _member_count(session: Session, space: Space) -> int:
    return session.execute(
 select(func.count(SpaceMember.user_id)).where(SpaceMember.space_id == space.id)
 ).scalar_one()


def _my_spaces(session: Session, user: User) -> list[Space]:
    stmt = select(Space)
    if not user.is_admin:
        stmt = stmt.outerjoin(SpaceMember, SpaceMember.space_id == Space.id).where(
            (SpaceMember.user_id == user.id) | (Space.is_global == True)  # noqa: E712
        )
    return list(session.execute(stmt.order_by(Space.is_global.desc(), Space.name)).scalars())


def _activity(session: Session, user: User, limit: int = 12) -> list[dict]:
    """최근 활동 피드 — 버전/코멘트/첨부 병합."""
    spaces = {space.id: space for space in _my_spaces(session, user)}
    rows: list[dict] = []
    for version in session.execute(
        select(PageVersion).order_by(PageVersion.created_at.desc()).limit(limit * 3)
    ).scalars():
        if version.page.space_id in spaces:
            rows.append({"at": version.created_at, "kind": "version", "page": version.page, "user": version.author, "action": version.action})
    for comment in session.execute(
        select(Comment).order_by(Comment.created_at.desc()).limit(limit * 2)
    ).scalars():
        if comment.page and comment.page.space_id in spaces:
            rows.append({"at": comment.created_at, "kind": "comment", "page": comment.page, "user": comment.author})
    for attachment in session.execute(
        select(Attachment).order_by(Attachment.created_at.desc()).limit(limit * 2)
    ).scalars():
        if attachment.page and attachment.page.space_id in spaces:
            rows.append({"at": attachment.created_at, "kind": "attachment", "page": attachment.page, "user": attachment.uploader})
    rows.sort(key=lambda row: row["at"], reverse=True)
    return rows[:limit]


@router.get("/")
def dashboard(request: Request, session: Session = Depends(get_db), user: User = Depends(current_user)):
    spaces = _my_spaces(session, user)
    stats = {space.id: (_page_count(session, space), _member_count(session, space)) for space in spaces}
    activity = _activity(session, user)
    return templates.TemplateResponse(
        request,
        "dashboard.html",
        {
            "user": user,
            "spaces": spaces,
            "stats": stats,
            "activity": activity,
            "flashes": pop_flash(request),
            "roles": {space.id: role_of(session, user, space) for space in spaces},
            "role_label": ROLE_LABEL,
        },
    )


@router.get("/spaces/new")
def new_space_page(request: Request, user: User = Depends(current_user)):
    return templates.TemplateResponse(
        request, "new_space.html", {"user": user, "flashes": pop_flash(request)}
    )


@router.post("/spaces/new")
def create_space(
    request: Request,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    name: str = Form(""),
    key: str = Form(""),
    icon: str = Form("📄"),
    description: str = Form(""),
):
    name = name.strip()
    key = (key.strip() or name[:10]).upper().replace(" ", "")
    if not name or not (2 <= len(key) <= 20 and key.replace("A", "").isalnum()):
        flash(request, "스페이스 이름과 키(2~20자, 영문/숫자)를 입력해 주세요.", "error")
        return RedirectResponse("/spaces/new", status_code=303)
    exists = session.execute(select(Space).where(Space.key == key)).scalar_one_or_none()
    if exists:
        flash(request, f"키 {key} 는 이미 사용 중이예요.", "error")
        return RedirectResponse("/spaces/new", status_code=303)
    space = Space(
        key=key, name=name, icon=icon.strip()[:16] or "📄",
        description=description.strip(), created_by=user.id,
    )
    space.members.append(SpaceMember(user_id=user.id, role="admin"))
    session.add(space)
    session.commit()
    flash(request, f"스페이스 {name} 을(를) 만들었어요.", "ok")
    return RedirectResponse(f"/spaces/{key}", status_code=303)


@router.get("/spaces/{key}")
def space_view(
    request: Request,
    key: str,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    space = space_or_404(session, key)
    role = role_of(session, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    pages = list(
 session.execute(select(Page).where(Page.space_id == space.id).order_by(Page.rank, Page.id))
 .scalars()
 )
    pages = viewable_filter(session, pages, user)
    by_parent: dict[int | None, list[Page]] = {}
    for page in pages:
        by_parent.setdefault(page.parent_id, []).append(page)
    recent = sorted(pages, key=lambda page: page.updated_at, reverse=True)[:8]
    return templates.TemplateResponse(
        request,
        "space.html",
        {
            "user": user, "space": space, "role": role,
            "pages": pages, "by_parent": by_parent, "recent": recent,
            "ancestors_of": lambda page: ancestors(session, page),
            "flashes": pop_flash(request),
            "watched_space": session.execute(select(SpaceWatch).where(
                SpaceWatch.space_id == space.id, SpaceWatch.user_id == user.id)).scalar_one_or_none() is not None,
        },
    )


@router.get("/spaces/{key}/members")
def space_members(
    request: Request,
    key: str,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    space = space_or_404(session, key)
    ensure_role(session, user, space, "admin")
    members = list(session.execute(select(SpaceMember).where(SpaceMember.space_id == space.id)).scalars())
    member_ids = {member.user_id for member in members}
    outsiders = list(
 session.execute(select(User).where(User.id.not_in(member_ids)).order_by(User.username))
 .scalars()
 )
    return templates.TemplateResponse(
        request,
        "space_members.html",
        {
            "user": user, "space": space, "role": "admin",
            "members": members, "outsiders": outsiders, "roles": ROLES,
            "role_label": ROLE_LABEL, "flashes": pop_flash(request),
        },
    )


@router.post("/spaces/{key}/members")
def add_member(
    request: Request,
    key: str,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    user_id: int = Form(...),
    role: str = Form("viewer"),
):
    space = space_or_404(session, key)
    ensure_role(session, user, space, "admin")
    if role not in ROLES:
        role = "viewer"
    member = session.get(SpaceMember, (space.id, user_id))
    if member:
        member.role = role
    else:
        session.add(SpaceMember(space_id=space.id, user_id=user_id, role=role))
    session.commit()
    flash(request, "구성원 권한을 저장했어요.", "ok")
    return RedirectResponse(f"/spaces/{key}/members", status_code=303)


@router.post("/spaces/{key}/members/{member_id}/remove")
def remove_member(
    request: Request,
    key: str,
    member_id: int,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    space = space_or_404(session, key)
    ensure_role(session, user, space, "admin")
    member = session.get(SpaceMember, (space.id, member_id))
    if member:
        session.delete(member)
        session.commit()
        flash(request, "구성원을 내보냈어요.", "ok")
    return RedirectResponse(f"/spaces/{key}/members", status_code=303)


@router.post("/spaces/{key}/settings")
def space_settings(
    request: Request,
    key: str,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    name: str = Form(""),
    icon: str = Form("📄"),
    description: str = Form(""),
):
    space = space_or_404(session, key)
    ensure_role(session, user, space, "admin")
    name = name.strip()
    if name:
        space.name = name
        space.icon = icon.strip()[:16] or space.icon
        space.description = description.strip()
        session.commit()
        flash(request, "스페이스 설정을 저장했어요.", "ok")
    return RedirectResponse(f"/spaces/{key}", status_code=303)


@router.get("/api/spaces-pages.json")
def spaces_pages_json(user: User = Depends(current_user), session: Session = Depends(get_db)):
    """이동 모달용 — 내 스페이스 + 페이지(깊이 포함)."""
    out = []
    for space in _my_spaces(session, user):
        pages = list(
            session.execute(select(Page).where(Page.space_id == space.id).order_by(Page.rank, Page.id)).scalars()
        )
        out.append({
            "id": space.id,
            "key": space.key, "name": space.name, "icon": space.icon,
            "pages": [
                {"id": page.id, "title": f"{page.icon} {page.title}", "depth": len(ancestors(session, page))}
                for page in pages
 ],
        })
    return JSONResponse(out)
