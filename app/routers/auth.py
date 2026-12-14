"""로그인/로그아웃 — 세션 쿠키 + pbkdf2."""
import secrets
from pathlib import Path

from fastapi import APIRouter, Depends, Form, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import flash, next_url
from ..models import User
from ..security import verify_password
from ..templating import templates

router = APIRouter()


@router.get("/login")
def login_page(request: Request, db: Session = Depends(get_db)):
    uid = request.session.get("uid")
    if uid and db.get(User, uid):
        return RedirectResponse("/", status_code=303)
    return templates.TemplateResponse(
        request, "login.html", {"next": request.query_params.get("next")}
    )


@router.post("/login")
def login(
    request: Request,
    db: Session = Depends(get_db),
    username: str = Form(""),
    password: str = Form(""),
    next: str = Form(""),
):
    user = db.execute(select(User).where(User.username == username.strip())).scalar_one_or_none()
    if user is None or not verify_password(password, user.password_hash):
        flash(request, "아이디 또는 비밀번호가 틀렸어.", "error")
        return RedirectResponse(f"/login?next={next or ''}", status_code=303)
    request.session["uid"] = user.id
    request.session["csrf"] = secrets.token_urlsafe(16)
    flash(request, f"{user.display_name}님, 환영해!", "ok")
    return RedirectResponse(next_url(next or None, "/"), status_code=303)


@router.get("/logout")
def logout(request: Request):
    request.session.clear()
    return RedirectResponse("/login", status_code=303)
