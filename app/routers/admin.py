"""관리자 — 사용자 목록/생성/수정 (전역 관리자만)."""
from fastapi import APIRouter, Depends, Form, HTTPException, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..dependencies import current_user, flash, pop_flash
from ..models import Page, Space, User
from ..security import hash_password
from ..templating import templates

router = APIRouter()


def _require_admin(user: User) -> None:
    if not user.is_admin:
        raise HTTPException(403, detail="전역 관리자만 들어올 수 있어요.")


@router.get("/admin/users")
def admin_users(request: Request, session: Session = Depends(get_db), user: User = Depends(current_user)):
    _require_admin(user)
    users = list(session.execute(select(User).order_by(User.username)).scalars())
    counts = {
        each_user.id: (
            session.execute(select(func.count(Page.id)).where(Page.created_by == each_user.id)).scalar_one(),
            session.execute(select(func.count(Space.id)).where(Space.created_by == each_user.id)).scalar_one(),
        )
        for each_user in users
    }
    return templates.TemplateResponse(
        request,
        "admin_users.html",
        {"user": user, "users": users, "counts": counts, "flashes": pop_flash(request)},
    )


@router.post("/admin/users")
def create_user(
    request: Request,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    username: str = Form(""),
    display_name: str = Form(""),
    password: str = Form(""),
    is_admin: str = Form(""),
):
    _require_admin(user)
    username = username.strip().lower()
    display_name = (display_name or username).strip()
    if not username or not password:
        flash(request, "아이디와 비밀번호는 필수예요.", "error")
        return RedirectResponse("/admin/users", status_code=303)
    existing_user = session.execute(select(User).where(User.username == username)).scalar_one_or_none()
    if existing_user:
        flash(request, f"{username} 은(는) 이미 있 어.", "error")
        return RedirectResponse("/admin/users", status_code=303)
    session.add(User(
        username=username, display_name=display_name[:80],
        password_hash=hash_password(password), is_admin=bool(is_admin),
    ))
    session.commit()
    flash(request, f"{display_name} 님을 만들었어요.", "ok")
    return RedirectResponse("/admin/users", status_code=303)


@router.post("/admin/users/{user_id}")
def update_user(
    request: Request,
    user_id: int,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    display_name: str = Form(""),
    password: str = Form(""),
    is_admin: str = Form(""),
):
    _require_admin(user)
    target = session.get(User, user_id)
    if target is None:
        raise HTTPException(404, detail="사용자를 찾을 수 없어요.")
    if display_name.strip():
        target.display_name = display_name.strip()[:80]
    want_admin = bool(is_admin)
    if want_admin != target.is_admin:
        admins = session.execute(select(func.count(User.id)).where(User.is_admin == True)).scalar_one()  # noqa: E712
        if not want_admin and target.is_admin and admins <= 1:
            flash(request, "마지막 관리자는 강등할 수 없어요.", "error")
            return RedirectResponse("/admin/users", status_code=303)
        target.is_admin = want_admin
    if password:
        target.password_hash = hash_password(password)
    session.commit()
    flash(request, f"{target.display_name} 님 정보를 저장했어요." + (" (비밀번호 변경)" if password else ""), "ok")
    return RedirectResponse("/admin/users", status_code=303)
