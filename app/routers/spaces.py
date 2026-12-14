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


def _page_count(db: Session, space: Space) -> int:
    return db.execute(select(func.count(Page.id)).where(Page.space_id == space.id)).scalar_one()


def _member_count(db: Session, space: Space) -> int:
    return db.execute(
        select(func.count(SpaceMember.user_id)).where(SpaceMember.space_id == space.id)
    ).scalar_one()


def _my_spaces(db: Session, user: User) -> list[Space]:
    q = select(Space)
    if not user.is_admin:
        q = q.join(SpaceMember, SpaceMember.space_id == Space.id).where(
            SpaceMember.user_id == user.id
        )
    return list(db.execute(q.order_by(Space.name)).scalars())


def _activity(db: Session, user: User, limit: int = 12) -> list[dict]:
    """최근 활동 피드 — 버전/코멘트/첨부 병합."""
    spaces = {s.id: s for s in _my_spaces(db, user)}
    rows: list[dict] = []
    for v in db.execute(
        select(PageVersion).order_by(PageVersion.created_at.desc()).limit(limit * 3)
    ).scalars():
        if v.page.space_id in spaces:
            rows.append({"at": v.created_at, "kind": "version", "page": v.page, "user": v.author, "action": v.action})
    for c in db.execute(
        select(Comment).order_by(Comment.created_at.desc()).limit(limit * 2)
    ).scalars():
        if c.page and c.page.space_id in spaces:
            rows.append({"at": c.created_at, "kind": "comment", "page": c.page, "user": c.author})
    for a in db.execute(
        select(Attachment).order_by(Attachment.created_at.desc()).limit(limit * 2)
    ).scalars():
        if a.page and a.page.space_id in spaces:
            rows.append({"at": a.created_at, "kind": "attachment", "page": a.page, "user": a.uploader})
    rows.sort(key=lambda r: r["at"], reverse=True)
    return rows[:limit]


@router.get("/")
def dashboard(request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    spaces = _my_spaces(db, user)
    stats = {s.id: (_page_count(db, s), _member_count(db, s)) for s in spaces}
    activity = _activity(db, user)
    return templates.TemplateResponse(
        request,
        "dashboard.html",
        {
            "user": user,
            "spaces": spaces,
            "stats": stats,
            "activity": activity,
            "flashes": pop_flash(request),
            "roles": {s.id: role_of(db, user, s) for s in spaces},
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
    db: Session = Depends(get_db),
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
    exists = db.execute(select(Space).where(Space.key == key)).scalar_one_or_none()
    if exists:
        flash(request, f"키 {key} 는 이미 사용 중이예요.", "error")
        return RedirectResponse("/spaces/new", status_code=303)
    space = Space(
        key=key, name=name, icon=icon.strip()[:16] or "📄",
        description=description.strip(), created_by=user.id,
    )
    space.members.append(SpaceMember(user_id=user.id, role="admin"))
    db.add(space)
    db.commit()
    flash(request, f"스페이스 {name} 을(를) 만들었어요.", "ok")
    return RedirectResponse(f"/spaces/{key}", status_code=303)


@router.get("/spaces/{key}")
def space_view(
    request: Request,
    key: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    space = space_or_404(db, key)
    role = role_of(db, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    pages = list(
        db.execute(select(Page).where(Page.space_id == space.id).order_by(Page.rank, Page.id)).scalars()
    )
    pages = viewable_filter(db, pages, user)
    by_parent: dict[int | None, list[Page]] = {}
    for p in pages:
        by_parent.setdefault(p.parent_id, []).append(p)
    recent = sorted(pages, key=lambda p: p.updated_at, reverse=True)[:8]
    return templates.TemplateResponse(
        request,
        "space.html",
        {
            "user": user, "space": space, "role": role,
            "pages": pages, "by_parent": by_parent, "recent": recent,
            "ancestors_of": lambda p: ancestors(db, p),
            "flashes": pop_flash(request),
            "watched_space": db.execute(select(SpaceWatch).where(
                SpaceWatch.space_id == space.id, SpaceWatch.user_id == user.id)).scalar_one_or_none() is not None,
        },
    )


@router.get("/spaces/{key}/members")
def space_members(
    request: Request,
    key: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    space = space_or_404(db, key)
    ensure_role(db, user, space, "admin")
    members = list(db.execute(select(SpaceMember).where(SpaceMember.space_id == space.id)).scalars())
    member_ids = {m.user_id for m in members}
    outsiders = list(
        db.execute(select(User).where(User.id.not_in(member_ids)).order_by(User.username)).scalars()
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
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    user_id: int = Form(...),
    role: str = Form("viewer"),
):
    space = space_or_404(db, key)
    ensure_role(db, user, space, "admin")
    if role not in ROLES:
        role = "viewer"
    m = db.get(SpaceMember, (space.id, user_id))
    if m:
        m.role = role
    else:
        db.add(SpaceMember(space_id=space.id, user_id=user_id, role=role))
    db.commit()
    flash(request, "구성원 권한을 저장했어요.", "ok")
    return RedirectResponse(f"/spaces/{key}/members", status_code=303)


@router.post("/spaces/{key}/members/{member_id}/remove")
def remove_member(
    request: Request,
    key: str,
    member_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    space = space_or_404(db, key)
    ensure_role(db, user, space, "admin")
    m = db.get(SpaceMember, (space.id, member_id))
    if m:
        db.delete(m)
        db.commit()
        flash(request, "구성원을 내보냈어요.", "ok")
    return RedirectResponse(f"/spaces/{key}/members", status_code=303)


@router.post("/spaces/{key}/settings")
def space_settings(
    request: Request,
    key: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    name: str = Form(""),
    icon: str = Form("📄"),
    description: str = Form(""),
):
    space = space_or_404(db, key)
    ensure_role(db, user, space, "admin")
    name = name.strip()
    if name:
        space.name = name
        space.icon = icon.strip()[:16] or space.icon
        space.description = description.strip()
        db.commit()
        flash(request, "스페이스 설정을 저장했어요.", "ok")
    return RedirectResponse(f"/spaces/{key}", status_code=303)


@router.get("/api/spaces-pages.json")
def spaces_pages_json(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """이동 모달용 — 내 스페이스 + 페이지(깊이 포함)."""
    out = []
    for s in _my_spaces(db, user):
        pages = list(
            db.execute(select(Page).where(Page.space_id == s.id).order_by(Page.rank, Page.id)).scalars()
        )
        out.append({
            "id": s.id,
            "key": s.key, "name": s.name, "icon": s.icon,
            "pages": [
                {"id": p.id, "title": f"{p.icon} {p.title}", "depth": len(ancestors(db, p))}
                for p in pages
            ],
        })
    return JSONResponse(out)
