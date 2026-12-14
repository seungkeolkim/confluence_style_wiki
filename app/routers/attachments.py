"""첨부파일 — 패널 업로드, TinyMCE 이미지 업로드 API, 다운로드/인라인/삭제."""
import os
import re
import secrets
import unicodedata

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import UPLOAD_DIR, UPLOAD_MAX_MB
from ..db import get_db
from ..dependencies import current_user, ensure_role, flash, page_access, page_or_404, pop_flash, role_of, space_or_404
from ..models import Attachment, Page, PageVersion, User
from ..notifiers import notify_page
from ..templating import templates
from ..text_utils import human_size

router = APIRouter()

_MAX_BYTES = UPLOAD_MAX_MB * 1024 * 1024  # 0 = 무제한
_INLINE_TYPES = ("image/", "application/pdf", "text/")


def _safe_filename(name: str) -> str:
    name = unicodedata.normalize("NFC", os.path.basename(name or "file")).strip()
    name = re.sub(r"[\\/:*?\"<>|\x00-\x1f]", "_", name)
    return name[:200] or "file"


def _store(file: UploadFile, page_id: int | None, uploader_id: int, space_key: str = "") -> Attachment:
    data = file.file.read(_MAX_BYTES + 1) if _MAX_BYTES else file.file.read()
    if _MAX_BYTES and len(data) > _MAX_BYTES:
        raise HTTPException(413, detail=f"파일 크기는 {UPLOAD_MAX_MB}MB 이하예요.")
    filename = _safe_filename(file.filename or "")
    extension = os.path.splitext(filename)[1].lower()
    stored = secrets.token_hex(12) + (extension[:10] if extension else "")
    relative = (space_key or "tmp") + "/" + str(page_id or 0) + "/" + stored  # fs 구조화: 스페이스/페이지/파일
    path = UPLOAD_DIR / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    attachment = Attachment(
        page_id=page_id, filename=filename, storage_name=relative,
        size=len(data), content_type=(file.content_type or "application/octet-stream")[:120],
        uploaded_by=uploader_id,
    )
    return attachment


@router.post("/pages/{page_id}/attachments")
def upload_attachments(
    request: Request,
    page_id: int,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    files: list[UploadFile] = File(default=[]),
):
    page = page_or_404(session, page_id)
    ensure_role(session, user, page.space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    saved = 0
    for uploaded in files:
        if uploaded.filename:
            session.add(_store(uploaded, page.id, user.id, page.space.key))
            saved += 1
    if saved:
        notify_page(session, page, user, "첨부파일")
    session.commit()
    flash(request, f"첨부파일 {saved}개를 올렸어요." if saved else "고른 파일이 없었어.", "ok" if saved else "info")
    return RedirectResponse(f"/pages/{page_id}#attachments", status_code=303)


@router.post("/api/attachments/upload")
def api_upload(
    page_id: int = Form(0),
    space_key: str = Form(""),
    csrf: str = Form(""),
    file: UploadFile = File(...),
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """TinyMCE images_upload_handler 가 호출 — JSON {location} 반환.

    page_id=0 이면 드래프트(새 페이지 작성 중) — 첨부만 만들어두고
    저장할 때 페이지로 걸린다(페이지 저장 전에는 본문에도 안 남음).
    """
    page = page_or_404(session, page_id) if page_id else None
    if page is not None:
        ensure_role(session, user, page.space, "editor")
    else:
        space = space_or_404(session, space_key)
        ensure_role(session, user, space, "editor")
    attachment = _store(file, page.id if page else None, user.id, page.space.key if page else space_key)
    session.add(attachment)
    session.commit()
    return JSONResponse({
        "location": f"/attachments/{attachment.id}/raw",
        "filename": attachment.filename,
        "id": attachment.id,
    })


@router.get("/attachments/{attachment_id}")
def download(attachment_id: int, session: Session = Depends(get_db), user: User = Depends(current_user)):
    attachment = session.get(Attachment, attachment_id)
    if attachment is None:
        raise HTTPException(404, detail="첨부파일을 찾을 수 없어요.")
    page = attachment.page
    if page is not None and role_of(session, user, page.space) is None:
        raise HTTPException(403, detail="구성원만 받을 수 있어요.")
    if page is None and attachment.uploaded_by != user.id and not user.is_admin:
        raise HTTPException(403, detail="구성원만 받을 수 있어요.")
    path = UPLOAD_DIR / attachment.storage_name
    if not path.exists():
        raise HTTPException(404, detail="파일 손실.")
    quoted = "".join(f"%{byte:02x}" for byte in attachment.filename.encode())  # 대충 RFC5987
    return FileResponse(
        path, media_type=attachment.content_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quoted}"},
    )


@router.get("/attachments/{attachment_id}/raw")
def raw(attachment_id: int, session: Session = Depends(get_db), user: User = Depends(current_user)):
    """이미지/PDF/텍스트는 인라인(페이지 안 <img> 용), 그 외는 다운로드."""
    attachment = session.get(Attachment, attachment_id)
    if attachment is None:
        raise HTTPException(404, detail="첨부파일을 찾을 수 없어요.")
    page = attachment.page
    if page is not None and role_of(session, user, page.space) is None:
        raise HTTPException(403, detail="구성원만 볼 수 있어요.")
    if page is None and attachment.uploaded_by != user.id and not user.is_admin:
        raise HTTPException(403, detail="구성원만 볼 수 있어요.")
    path = UPLOAD_DIR / attachment.storage_name
    if not path.exists():
        raise HTTPException(404, detail="파일 손실.")
    content_type = attachment.content_type
    disposition = "inline" if content_type.startswith(_INLINE_TYPES) else "attachment"
    return FileResponse(path, media_type=content_type, headers={"Content-Disposition": disposition})


@router.post("/attachments/{attachment_id}/delete")
def delete_attachment(
    request: Request,
    attachment_id: int,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    attachment = session.get(Attachment, attachment_id)
    if attachment is None:
        raise HTTPException(404, detail="첨부파일을 찾을 수 없어요.")
    page = attachment.page
    role = role_of(session, user, page.space) if page is not None else ("admin" if user.is_admin else None)
    if role is None:
        raise HTTPException(403, detail="구성원만 지울 수 있어요.")
    if page is not None:
        can_view, can_edit = page_access(session, page, user)
        if not can_edit:
            raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    if attachment.uploaded_by != user.id and role != "admin":
        raise HTTPException(403, detail="올린 사람(또는 스페이스 관리자)만 지울 수 있어요.")
    path = UPLOAD_DIR / attachment.storage_name
    session.delete(attachment)
    session.commit()
    if path.exists():
        try:
            os.remove(path)
        except OSError:
            pass
    flash(request, "첨부파일을 지웠어요.", "ok")
    return RedirectResponse(f"/pages/{page.id}#attachments" if page else "/", status_code=303)


@router.get("/pages/{page_id}/img-styles.json")
def img_styles_json(
    page_id: int, session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """본문 이미지 형식(폭%/정렬/캡션) — 뷰+에디터 채움용."""
    page = page_or_404(session, page_id)
    if role_of(session, user, page.space) is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    rows = list(session.execute(
        select(Attachment).where(
            Attachment.page_id == page_id,
            (Attachment.width > 0) | (Attachment.align != "") | (Attachment.caption != ""),
        )
    ).scalars())
    return JSONResponse({
        str(row.id): {"width": row.width, "align": row.align, "caption": row.caption}
        for row in rows
    })


@router.post("/attachments/{attachment_id}/style")
def style_attachment(
    request: Request,
    attachment_id: int,
    width: str = Form(""), align: str = Form(""), caption: str = Form(""),
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """이미지 형식 저장 — 폭 % / 정렬 / 캡션."""
    attachment = session.get(Attachment, attachment_id)
    if attachment is None:
        raise HTTPException(404, detail="첨부파일을 찾을 수 없어요.")
    page = attachment.page
    role = role_of(session, user, page.space) if page is not None else ("admin" if user.is_admin else None)
    if role is None:
        raise HTTPException(403, detail="구성원만 고칠 수 있어요.")
    if page is not None:
        can_view, can_edit = page_access(session, page, user)
        if not can_edit:
            raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    try:
        width_value = max(0, min(200, int(width or 0)))
    except ValueError:
        width_value = 0
    attachment.width = width_value
    attachment.align = align if align in ("left", "center", "right") else ""
    attachment.caption = (caption or "")[:200]
    session.commit()
    return JSONResponse({"width": attachment.width, "align": attachment.align, "caption": attachment.caption})


@router.get("/pages/{page_id}/attachments")
def attachments_page(
    request: Request,
    page_id: int, session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """첨부파일 관리 페이지 — 버전 연동 목록/다운로드/삭제."""
    page = page_or_404(session, page_id)
    role = role_of(session, user, page.space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    can_view, can_edit = page_access(session, page, user)
    if not can_view:
        raise HTTPException(403, detail="보기가 막힌 페이지예요.")
    attachments = list(session.execute(
        select(Attachment).where(Attachment.page_id == page_id).order_by(Attachment.created_at.desc())
    ).scalars())
    versions = list(session.execute(
        select(PageVersion).where(PageVersion.page_id == page_id).order_by(PageVersion.number)
    ).scalars())
    version_of = {}
    for item in attachments:
        marker = "/attachments/" + str(item.id) + "/raw"
        for version in versions:
            if marker in (version.body_html or ""):
                version_of[item.id] = version.number
                break
    total_size = sum(item.size for item in attachments)
    return templates.TemplateResponse(request, "attachments.html", {
        "page": page, "space": page.space, "user": user,
        "role": role, "can_edit": can_edit,
        "attachments": attachments, "version_of": version_of, "total_size": total_size,
    })
