"""페이지 — 생성/조회/편집/삭제/정렬 + 히스토리/diff/복원 + 코멘트 + 라벨."""
import os
from pathlib import Path
from types import SimpleNamespace
from datetime import datetime

from fastapi import APIRouter, Depends, Form, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..config import UPLOAD_DIR, UPLOAD_MAX_MB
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
from ..models import (
    Attachment, Comment, InlineComment, Label, Notification, Page, PageAccess, PageVersion,
    PageWatch, Space, SpaceMember, SpaceWatch, User, utcnow,
)
from ..notifiers import notify_inline_author, notify_page, notify_space
from ..templating import templates
from ..text_utils import (
    ensure_heading_ids,
    fill_toc,
    html_to_text,
    sanitize_html,
    wrap_inline,
    words,
)

router = APIRouter()

# 업로드 파일 크기 제한 (바이트)
_MAX_BYTES = UPLOAD_MAX_MB * 1024 * 1024


def _opt_int(v) -> int | None:
    """폼/쿼리의 빈 문자열·잘못된 값 → None."""
    v = (v or "").strip() if isinstance(v, str) else v
    try:
        return int(v) if v not in (None, "") else None
    except (TypeError, ValueError):
        return None


def _iso_or_none(v: str) -> datetime | None:
    v = (v or "").strip()
    if not v:
        return None
    try:
        return datetime.fromisoformat(v)
    except ValueError:
        return None


def _next_rank(db: Session, space_id: int, parent_id: int | None) -> int:
    q = select(func.coalesce(func.max(Page.rank), 0)).where(
        Page.space_id == space_id,
        Page.parent_id.is_(None) if parent_id is None else Page.parent_id == parent_id,
    )
    return db.execute(q).scalar_one() + 1


def _page_context(db: Session, page: Page, user: User) -> dict:
    """페이지 뷰 공통 컨텍스트."""
    space = page.space
    role = role_of(db, user, space)
    chain = ancestors(db, page)
    children = list(db.execute(
        select(Page).where(Page.parent_id == page.id).order_by(Page.rank, Page.id)
    ).scalars())
    labels = list(db.execute(select(Label).where(Label.page_id == page.id).order_by(Label.id)).scalars())
    attachments = list(db.execute(
        select(Attachment).where(Attachment.page_id == page.id).order_by(Attachment.created_at.desc())
    ).scalars())
    comments_all = list(db.execute(
        select(Comment).where(Comment.page_id == page.id).order_by(Comment.created_at)
    ).scalars())
    comments = [c for c in comments_all if c.parent_id is None]
    comment_total = sum(1 + len(c.children) for c in comments)
    versions = db.execute(
        select(func.count(PageVersion.id)).where(PageVersion.page_id == page.id)
    ).scalar_one()
    last_v = db.execute(
        select(PageVersion).where(PageVersion.page_id == page.id).order_by(PageVersion.number.desc()).limit(1)
    ).scalar_one_or_none()
    ics = list(db.execute(
        select(InlineComment).where(InlineComment.page_id == page.id).order_by(InlineComment.created_at)
    ).scalars())
    all_pages = viewable_filter(db, list(db.execute(
        select(Page).where(Page.space_id == space.id).order_by(Page.rank, Page.id)
    ).scalars()), user)
    vis_ids = {p.id for p in all_pages}
    children = [c for c in children if c.id in vis_ids]
    by_parent: dict[int | None, list[Page]] = {}
    for p in all_pages:
        by_parent.setdefault(p.parent_id, []).append(p)
    ctx = {
        "user": user, "page": page, "space": space, "role": role,
        "chain": chain, "children": children, "labels": labels,
        "attachments": attachments, "comments": comments, "version_count": versions,
        "comment_total": comment_total,
        "last_editor": last_v.author if last_v else None,
        "inline_comments": ics,
        "open_ics": sum(1 for c in ics if not c.resolved),
        "body_view": wrap_inline(page.body_html, ics),
        "word_count": words(page.body_text),
        "pages": all_pages,
        "by_parent": by_parent,
        "open_ids": {a.id for a in chain} | {page.id},
    }
    return ctx


@router.get("/spaces/{key}/pages/new")
def new_page_form(
    request: Request,
    key: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """드래프트 에디터 — 저장 전에는 페이지가 생기지 않는다 (컨플루언스식)."""
    space = space_or_404(db, key)
    role = ensure_role(db, user, space, "editor")
    pages = list(
        db.execute(select(Page).where(Page.space_id == space.id).order_by(Page.rank, Page.id)).scalars()
    )
    raw_parent = (request.query_params.get("parent") or "").strip()
    parent_id = _opt_int(raw_parent)
    parent_choices = [(p, len(ancestors(db, p))) for p in pages]
    draft = SimpleNamespace(
        id=0, title="", icon="📄", parent_id=parent_id, body_html="",
    )
    return templates.TemplateResponse(
        request,
        "page_edit.html",
        {
            "user": user, "page": draft, "space": space, "role": role,
            "parent_choices": parent_choices, "label_names": "",
            "members": [
                {"id": m.user.id, "name": m.user.display_name}
                for m in db.execute(
                    select(SpaceMember).where(SpaceMember.space_id == space.id)
                ).scalars()
            ],
            "role_label": ROLE_LABEL, "flashes": pop_flash(request),
            "version_count": 0, "draft": True,
            "draft_ts": utcnow().isoformat(),
        },
    )


@router.post("/spaces/{key}/pages/new")
def new_page(
    request: Request,
    key: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    title: str = Form(""),
    parent_id: str = Form(""),
    icon: str = Form("📄"),
    body_html: str = Form(""),
    labels: str = Form(""),
    draft_ts: str = Form(""),
):
    space = space_or_404(db, key)
    ensure_role(db, user, space, "editor")
    title = title.strip()
    if not title:
        flash(request, "제목을 입력해 주세요.", "error")
        return RedirectResponse(f"/spaces/{key}/pages/new?parent={parent_id or ''}", status_code=303)
    parent = db.get(Page, _opt_int(parent_id)) if _opt_int(parent_id) else None
    if parent is not None and parent.space_id != space.id:
        parent = None
    clean = fill_toc(ensure_heading_ids(sanitize_html(body_html)))
    text = html_to_text(clean)
    page = Page(
        space_id=space.id, parent_id=parent.id if parent else None,
        title=title, icon=icon.strip()[:16] or "📄",
        body_html=clean, body_text=text,
        rank=_next_rank(db, space.id, parent.id if parent else None),
        created_by=user.id,
    )
    db.add(page)
    db.flush()
    # 드래프트 중 심은 '하위 페이지' 위젯(data-parent=0)을 새 페이지로 걸기
    clean = clean.replace('data-parent="0"', f'data-parent="{page.id}"')
    text = html_to_text(clean)
    page.body_html = clean
    page.body_text = text
    db.add(PageVersion(page_id=page.id, number=1, title=title, body_html=clean, body_text=text,
                       action="create", author_id=user.id))
    for name in (n.strip() for n in labels.split(",")):
        if name:
            db.add(Label(page_id=page.id, name=name[:40]))
    # 드래프트 중 올린 첨부(page_id 없음)를 새 페이지로 걸기
    dt = _iso_or_none(draft_ts)
    if dt is not None:
        db.execute(
            update(Attachment)
            .where(
                Attachment.page_id.is_(None),
                Attachment.uploaded_by == user.id,
                Attachment.created_at >= dt,
            )
            .values(page_id=page.id)
        )
    db.commit()
    return RedirectResponse(f"/pages/{page.id}", status_code=303)


@router.get("/pages/{page_id}/children.json")
def page_children_json(
    page_id: int, db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """위젯 '하위 페이지' — 자식 목록 JSON."""
    page = page_or_404(db, page_id)
    space = page.space
    if role_of(db, user, space) is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    kids = list(
        db.execute(
            select(Page).where(Page.parent_id == page_id).order_by(Page.rank, Page.id)
        ).scalars()
    )
    return JSONResponse([
        {"id": p.id, "title": p.title, "icon": p.icon} for p in kids
    ])


@router.get("/pages/{page_id}")
def page_view(request: Request, page_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    page = page_or_404(db, page_id)
    space = page.space
    role = role_of(db, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    cv, ce = page_access(db, page, user)
    if not cv:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    ctx = _page_context(db, page, user)
    access_rows = list(db.execute(
        select(PageAccess).where(PageAccess.page_id == page.id)
    ).scalars())
    members = list(db.execute(
        select(SpaceMember).where(SpaceMember.space_id == space.id)
    ).scalars())
    ctx.update({
        "role_label": ROLE_LABEL, "flashes": pop_flash(request),
        "can_edit": ce, "access_rows": access_rows, "members": members,
        "watched_page": db.execute(select(PageWatch).where(
            PageWatch.page_id == page.id, PageWatch.user_id == user.id)).scalar_one_or_none() is not None,
    })
    return templates.TemplateResponse(request, "page_view.html", ctx)


@router.get("/pages/{page_id}/edit")
def page_edit(request: Request, page_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    page = page_or_404(db, page_id)
    space = page.space
    role = ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    pages = list(
        db.execute(select(Page).where(Page.space_id == space.id).order_by(Page.rank, Page.id)).scalars()
    )
    banned = descendant_ids(db, page) | {page.id}
    parent_choices = [(p, len(ancestors(db, p))) for p in pages if p.id not in banned]
    label_names = ",".join(
        lb.name for lb in db.execute(select(Label).where(Label.page_id == page.id)).scalars()
    )
    return templates.TemplateResponse(
        request,
        "page_edit.html",
        {
            "user": user, "page": page, "space": space, "role": role,
            "parent_choices": parent_choices, "label_names": label_names,
            "members": [
                {"id": m.user.id, "name": m.user.display_name}
                for m in db.execute(
                    select(SpaceMember).where(SpaceMember.space_id == space.id)
                ).scalars()
            ],
            "role_label": ROLE_LABEL, "flashes": pop_flash(request),
            "version_count": db.execute(
                select(func.count(PageVersion.id)).where(PageVersion.page_id == page.id)
            ).scalar_one(),
        },
    )


@router.post("/pages/{page_id}/edit")
async def page_edit_save(
    request: Request,
    page_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    title: str = Form(""),
    body_html: str = Form(""),
    parent_id: str = Form(""),
    icon: str = Form("📄"),
    labels: str = Form(""),
    comment: str = Form(""),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    title = title.strip()
    if not title:
        flash(request, "제목을 입력해 주세요.", "error")
        return RedirectResponse(f"/pages/{page_id}/edit", status_code=303)

    old_title, old_text = page.title, page.body_text
    clean = fill_toc(ensure_heading_ids(sanitize_html(body_html)))
    text = html_to_text(clean)
    pid = _opt_int(parent_id)
    parent = db.get(Page, pid) if pid else None
    if parent is not None:
        if parent.space_id != space.id or parent.id in descendant_ids(db, page) | {page.id}:
            parent = None

    changed = (title != page.title) or (clean != page.body_html)
    old_parent = page.parent_id
    page.title = title
    page.body_html = clean
    page.body_text = text
    page.icon = icon.strip()[:16] or "📄"
    page.parent_id = parent.id if parent else None
    if changed:
        num = db.execute(
            select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
        ).scalar_one()
        parts = []
        if title != old_title:
            parts.append("제목")
        dw = words(text) - words(old_text)
        if dw:
            parts.append(f"본문 {'+' if dw > 0 else ''}{dw}단어")
        summary = comment.strip() or " · ".join(parts) or "수정"
        db.add(PageVersion(page_id=page.id, number=num + 1, title=title, body_html=clean,
                           body_text=text, summary=summary, action="update", author_id=user.id))
    if old_parent != page.parent_id:
        # 형제 사이 위치 갱신 (바뀐 형제 끝으로)
        page.rank = _next_rank(db, space.id, page.parent_id)
    if changed:
        notify_page(db, page, user, "페이지 수정")

    # 라벨 교체
    wanted = {x.strip()[:50] for x in labels.split(",") if x.strip()}
    existing = list(db.execute(select(Label).where(Label.page_id == page.id)).scalars())
    have = {lb.name: lb for lb in existing}
    for name in wanted - set(have):
        db.add(Label(page_id=page.id, name=name))
    for name, lb in have.items():
        if name not in wanted:
            db.delete(lb)

    db.commit()
    flash(request, "페이지를 저장했어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)


@router.post("/pages/{page_id}/reorder")
def page_reorder(
    request: Request,
    page_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    direction: str = Form("up"),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    siblings = list(
        db.execute(
            select(Page)
            .where(Page.space_id == space.id, Page.parent_id.is_(None) if page.parent_id is None else Page.parent_id == page.parent_id)
            .order_by(Page.rank, Page.id)
        ).scalars()
    )
    idx = next((i for i, p in enumerate(siblings) if p.id == page.id), None)
    if idx is not None:
        j = idx - 1 if direction == "up" else idx + 1
        if 0 <= j < len(siblings):
            page.rank, siblings[j].rank = siblings[j].rank, page.rank
            if page.rank == siblings[j].rank:  # 동률이면 위치 스왑
                page.rank, siblings[j].rank = j + 1, idx + 1
            db.commit()
    return RedirectResponse(f"/spaces/{space.key}", status_code=303)


@router.post("/pages/{page_id}/delete")
def page_delete(
    request: Request,
    page_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    subtree = descendant_ids(db, page)
    # 첨부파일 디스크 정리
    atts = list(db.execute(select(Attachment).where(Attachment.page_id.in_(subtree))).scalars())
    for a in atts:
        p = UPLOAD_DIR / a.storage_name
        if p.exists():
            try:
                os.remove(p)
            except OSError:
                pass
    parent_id, rank = page.parent_id, page.rank
    db.delete(page)  # cascade: versions/comments/labels/attachments/children
    db.commit()
    flash(request, f"'{page.title}' 와(과) 하위 페이지 {len(subtree) - 1}개를 지웠어요.", "ok")
    return RedirectResponse(f"/spaces/{space.key}", status_code=303)


@router.get("/pages/{page_id}/history")
def page_history(request: Request, page_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    page = page_or_404(db, page_id)
    space = page.space
    role = role_of(db, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    cv, ce = page_access(db, page, user)
    if not cv:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    versions = list(
        db.execute(
            select(PageVersion).where(PageVersion.page_id == page.id).order_by(PageVersion.number.desc())
        ).scalars()
    )
    ctx = _page_context(db, page, user)
    ctx.update({"versions": versions, "role_label": ROLE_LABEL, "flashes": pop_flash(request)})
    return templates.TemplateResponse(request, "history.html", ctx)


@router.get("/pages/{page_id}/versions/{number}")
def page_version(
    request: Request, page_id: int, number: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    page = page_or_404(db, page_id)
    space = page.space
    role = role_of(db, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    cv, ce = page_access(db, page, user)
    if not cv:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    v = db.execute(
        select(PageVersion).where(PageVersion.page_id == page.id, PageVersion.number == number)
    ).scalar_one_or_none()
    if v is None:
        raise HTTPException(404, detail="버전을 찾을 수 없어요.")
    ctx = _page_context(db, page, user)
    ctx.update({"version": v, "role_label": ROLE_LABEL, "flashes": pop_flash(request)})
    return templates.TemplateResponse(request, "version.html", ctx)


@router.get("/pages/{page_id}/diff/{number}")
def page_diff(
    request: Request, page_id: int, number: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    page = page_or_404(db, page_id)
    space = page.space
    role = role_of(db, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    cv, ce = page_access(db, page, user)
    if not cv:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    versions = list(
        db.execute(
            select(PageVersion).where(PageVersion.page_id == page.id).order_by(PageVersion.number)
        ).scalars()
    )
    idx = next((i for i, v in enumerate(versions) if v.number == number), None)
    if idx is None:
        raise HTTPException(404, detail="버전을 찾을 수 없어요.")
    cur = versions[idx]
    prev = versions[idx - 1] if idx > 0 else None
    from ..text_utils import diff_lines
    ctx = _page_context(db, page, user)
    ctx.update({
        "cur": cur, "prev": prev, "diff_html": diff_lines(prev.body_text if prev else "", cur.body_text),
        "title_changed": (prev.title != cur.title) if prev else True,
        "role_label": ROLE_LABEL, "flashes": pop_flash(request),
    })
    return templates.TemplateResponse(request, "diff.html", ctx)


@router.post("/pages/{page_id}/restore/{number}")
def page_restore(
    request: Request, page_id: int, number: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
    comment: str = Form(""),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    v = db.execute(
        select(PageVersion).where(PageVersion.page_id == page.id, PageVersion.number == number)
    ).scalar_one_or_none()
    if v is None:
        raise HTTPException(404, detail="버전을 찾을 수 없어요.")
    num = db.execute(
        select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
    ).scalar_one()
    page.title, page.body_html, page.body_text = v.title, v.body_html, v.body_text
    summary = comment.strip() or f"v{number} 복원"
    db.add(PageVersion(page_id=page.id, number=num + 1, title=v.title, body_html=v.body_html,
                       body_text=v.body_text, summary=summary, action="restore", author_id=user.id))
    notify_page(db, page, user, "버전 복원")
    db.commit()
    flash(request, f"버전 {number} 을(를) 복원했어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)


@router.post("/pages/{page_id}/versions/{number}/delete")
def version_delete(
    request: Request, page_id: int, number: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """버전 삭제 — 뒤 번호들 재번등 (컨플루언스 동일)."""
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    vs = list(db.execute(
        select(PageVersion).where(PageVersion.page_id == page.id).order_by(PageVersion.number)
    ).scalars())
    target = next((v for v in vs if v.number == number), None)
    if target is None:
        raise HTTPException(404, detail="버전을 찾을 수 없어요.")
    if len(vs) <= 1:
        flash(request, "마지막 버전은 지울 수 없어요.", "error")
        return RedirectResponse(f"/pages/{page_id}/history", status_code=303)
    db.delete(target)
    db.flush()  # 먼저 빼야 재번등 unique 충돌 없음
    for v in vs:
        if v.number > number:
            v.number -= 1
    db.commit()
    flash(request, f"버전 {number} 을(를) 지웠어요 — 나머지를 재번등했어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}/history", status_code=303)


@router.post("/pages/{page_id}/move")
def page_move_to(
    request: Request, page_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
    space_id: int = Form(...), parent_id: str = Form(""),
):
    """이동 — 스페이스/상위 변경 (트리 드래그앤드롭과 동일 효과)."""
    page = page_or_404(db, page_id)
    src = page.space
    ensure_role(db, user, src, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    dst = db.get(Space, space_id)
    if dst is None:
        raise HTTPException(404, detail="스페이스를 찾을 수 없어요.")
    if dst.id != src.id:
        role = role_of(db, user, dst)
        if role is None:
            raise HTTPException(403, detail="이동할 스페이스의 구성원이 아니예요.")
    pid = _opt_int(parent_id)
    parent = db.get(Page, pid) if pid else None
    if parent is not None:
        if parent.space_id != dst.id or parent.id in descendant_ids(db, page) | {page.id}:
            parent = None
    old_space = page.space_id
    page.space_id = dst.id
    page.parent_id = parent.id if parent else None
    page.rank = _next_rank(db, dst.id, page.parent_id)
    num = db.execute(
        select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
    ).scalar_one()
    where = f"{dst.key}" + (f" › {parent.title}" if parent else "")
    summary = f"이동 → {where}" if dst.id != old_space or (parent.id if parent else None) != page.parent_id else "정렬"
    db.add(PageVersion(page_id=page.id, number=num + 1, title=page.title,
                       body_html=page.body_html, body_text=page.body_text,
                       summary=summary, action="move", author_id=user.id))
    notify_page(db, page, user, "페이지 이동")
    if dst.id != old_space:
        notify_space(db, dst, user, f"페이지 이동: {page.title}")
    db.commit()
    flash(request, f"‘{page.title}’ 을(를) {where}(으)로 이동했어요.", "ok")
    return RedirectResponse(f"/pages/{page.id}", status_code=303)


@router.post("/pages/{page_id}/reorder-to")
def page_reorder_to(
    request: Request, page_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
    sibling_id: int = Form(...), pos: str = Form("inside"),
):
    """트리 드롭: before/after/inside — 재번등."""
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    sib = db.get(Page, sibling_id)
    if sib is None or sib.space_id != space.id:
        raise HTTPException(404, detail="위치를 찾을 수 없어요.")
    if sib.id in descendant_ids(db, page) | {page.id}:
        flash(request, "자기 위/속에 둘 수는 없어요.", "error")
        return RedirectResponse(f"/spaces/{space.key}", status_code=303)
    parent_changed = False
    if pos == "inside":
        page.parent_id = sib.id
        parent_changed = True
    else:
        page.parent_id = sib.parent_id
        siblings = list(db.execute(
            select(Page).where(Page.space_id == space.id,
                               Page.parent_id.is_(None) if page.parent_id is None
                               else Page.parent_id == page.parent_id)
            .order_by(Page.rank, Page.id)
        ).scalars())
        siblings = [p for p in siblings if p.id != page.id]
        idx = next((i for i, p in enumerate(siblings) if p.id == sib.id), len(siblings))
        siblings.insert(idx if pos == "after" else idx, page)
        for i, p in enumerate(siblings, start=1):
            p.rank = i
        parent_changed = page.parent_id != (sib.parent_id if pos != "inside" else None)
    page.rank = _next_rank(db, space.id, page.parent_id) if pos == "inside" else page.rank
    if parent_changed:
        num = db.execute(
            select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
        ).scalar_one()
        db.add(PageVersion(page_id=page.id, number=num + 1, title=page.title,
                           body_html=page.body_html, body_text=page.body_text,
                           summary="트리 이동", action="move", author_id=user.id))
    db.commit()
    return RedirectResponse(f"/spaces/{space.key}", status_code=303)


@router.post("/pages/{page_id}/rename")
def page_rename(
    request: Request, page_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
    title: str = Form(""),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    title = title.strip()
    if title and title != page.title:
        old_title = page.title
        page.title = title
        num = db.execute(
            select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
        ).scalar_one()
        db.add(PageVersion(page_id=page.id, number=num + 1, title=title,
                           body_html=page.body_html, body_text=page.body_text,
                           summary=f"제목 ({old_title} →)", action="update", author_id=user.id))
        notify_page(db, page, user, "이름 변경")
        db.commit()
        flash(request, "이름을 바꿨어요.", "ok")
    return RedirectResponse(request.headers.get("referer") or f"/pages/{page_id}", status_code=303)


@router.post("/pages/{page_id}/copy")
def page_copy(
    request: Request, page_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    clone = Page(
        space_id=space.id, parent_id=page.parent_id, title=page.title, icon=page.icon,
        body_html=page.body_html, body_text=page.body_text,
        rank=_next_rank(db, space.id, page.parent_id), created_by=user.id,
    )
    db.add(clone)
    db.flush()
    for lb in page.labels:
        db.add(Label(page_id=clone.id, name=lb.name))
    db.add(PageVersion(page_id=clone.id, number=1, title=clone.title, body_html=clone.body_html,
                       body_text=clone.body_text, summary="복사", action="copy", author_id=user.id))
    db.commit()
    flash(request, f"‘{page.title}’ 복사했어요.", "ok")
    return RedirectResponse(f"/pages/{clone.id}/edit", status_code=303)


@router.post("/pages/{page_id}/inline-comments")
def inline_comment_add(
    request: Request, page_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
    anchor_before: str = Form(""), anchor_after: str = Form(""),
    anchor_selected: str = Form(""), body: str = Form(""),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "viewer")
    cv, ce = page_access(db, page, user)
    if not cv:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    anchor_selected = anchor_selected.strip()[:400]
    body = body.strip()[:1000]
    if not anchor_selected or not body:
        return JSONResponse({"detail": "선택 텍스트와 코멘트가 필요해요."}, status_code=400)
    ic = InlineComment(page_id=page.id, author_id=user.id,
                       anchor_before=anchor_before[-80:], anchor_after=anchor_after[:80],
                       anchor_selected=anchor_selected, body=body)
    db.add(ic)
    notify_page(db, page, user, "인라인 코멘트")
    db.commit()
    return JSONResponse({"id": ic.id, "sel": anchor_selected, "ok": True})


@router.post("/inline-comments/{cid}/resolve")
def inline_comment_resolve(
    request: Request, cid: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    ic = db.get(InlineComment, cid)
    if ic is None:
        raise HTTPException(404, detail="코멘트를 찾을 수 없어요.")
    page = ic.page
    role = role_of(db, user, page.space)
    if role is None:
        raise HTTPException(403, detail="구성원만.")
    if ic.author_id != user.id and role != "admin":
        raise HTTPException(403, detail="단 사람(또는 관리자)만.")
    ic.resolved = not ic.resolved
    db.commit()
    notify_inline_author(db, ic, user)
    db.commit()
    return RedirectResponse(f"/pages/{page.id}#inline", status_code=303)


@router.post("/inline-comments/{cid}/delete")
def inline_comment_delete(
    request: Request, cid: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    ic = db.get(InlineComment, cid)
    if ic is None:
        raise HTTPException(404, detail="코멘트를 찾을 수 없어요.")
    page = ic.page
    role = role_of(db, user, page.space)
    if role is None or (ic.author_id != user.id and role != "admin"):
        raise HTTPException(403, detail="단 사람(또는 관리자)만.")
    db.delete(ic)
    db.commit()
    return RedirectResponse(f"/pages/{page.id}#inline", status_code=303)


@router.post("/pages/{page_id}/restrictions")
async def page_restrict(
    request: Request, page_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    """페이지 단위 제한 — 보기/편집 잠금 + 역할/구성원 허용 행."""
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    form = await request.form()
    vl = form.get("view_locked") == "1"
    el = form.get("edit_locked") == "1"
    for rw in db.execute(select(PageAccess).where(PageAccess.page_id == page.id)).scalars():
        db.delete(rw)
    for r in ("viewer", "editor", "admin"):
        rv = form.get(f"role_view_{r}") == "1"
        re_ = form.get(f"role_edit_{r}") == "1"
        if rv or re_:
            db.add(PageAccess(page_id=page.id, role=r, can_view=rv, can_edit=re_))
    for m in db.execute(select(SpaceMember).where(SpaceMember.space_id == space.id)).scalars():
        ucv = form.get(f"user_view_{m.user_id}") == "1"
        uce = form.get(f"user_edit_{m.user_id}") == "1"
        if ucv or uce:
            db.add(PageAccess(page_id=page.id, user_id=m.user_id, can_view=ucv, can_edit=uce))
    page.view_locked = vl
    page.edit_locked = el
    db.commit()
    flash(request, "제한을 저장했어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)


@router.post("/watch/toggle")
def watch_toggle(
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    kind: str = Form(""),
    target_id: int = Form(...),
):
    if kind == "page":
        w = db.execute(select(PageWatch).where(
            PageWatch.page_id == target_id, PageWatch.user_id == user.id)).scalar_one_or_none()
        if w:
            db.delete(w)
        else:
            db.add(PageWatch(page_id=target_id, user_id=user.id))
    elif kind == "space":
        w = db.execute(select(SpaceWatch).where(
            SpaceWatch.space_id == target_id, SpaceWatch.user_id == user.id)).scalar_one_or_none()
        if w:
            db.delete(w)
        else:
            db.add(SpaceWatch(space_id=target_id, user_id=user.id))
    db.commit()
    return RedirectResponse(request.headers.get("referer") or "/", status_code=303)


@router.post("/notifications/read")
def notif_read(
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    nid: str = Form(""),
    all: str = Form(""),
):
    if all == "1" or nid == "all":
        for n in db.execute(select(Notification).where(
            Notification.user_id == user.id, Notification.read_at.is_(None))).scalars():
            n.read_at = utcnow()
    elif nid:
        n = db.get(Notification, _opt_int(nid))
        if n is not None and n.user_id == user.id:
            n.read_at = utcnow()
    db.commit()
    return RedirectResponse(request.headers.get("referer") or "/", status_code=303)


@router.post("/pages/{page_id}/comments")
def add_comment(
    request: Request, page_id: int, db: Session = Depends(get_db),
    user: User = Depends(current_user), body: str = Form(""), parent_id: str = Form(""),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "viewer")
    cv, ce = page_access(db, page, user)
    if not cv:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    body = body.strip()[:2000]
    if body:
        pid = _opt_int(parent_id)
        parent = db.get(Comment, pid) if pid else None
        if parent is not None and parent.page_id != page.id:
            parent = None
        db.add(Comment(page_id=page.id, author_id=user.id, body=body,
                       parent_id=parent.id if parent else None))
        notify_page(db, page, user, "코멘트" if not parent else "코멘트 대답")
        db.commit()
        flash(request, "대답을 달았어요." if parent else "코멘트를 달았어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}#comments", status_code=303)


@router.post("/comments/{comment_id}/delete")
def delete_comment(
    request: Request, comment_id: int, db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    c = db.get(Comment, comment_id)
    if c is None:
        raise HTTPException(404, detail="코멘트를 찾을 수 없어요.")
    page = c.page
    space = page.space
    role = role_of(db, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 지울 수 있어요.")
    if c.author_id != user.id and role != "admin":
        raise HTTPException(403, detail="본인 코멘트(또는 스페이스 관리자)만 지울 수 있어요.")
    db.delete(c)
    db.commit()
    flash(request, "코멘트를 지웠어요.", "ok")
    return RedirectResponse(f"/pages/{page.id}#comments", status_code=303)


@router.post("/pages/{page_id}/labels")
def add_label(
    request: Request, page_id: int, db: Session = Depends(get_db),
    user: User = Depends(current_user), name: str = Form(""),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    name = name.strip()[:50]
    if name:
        dup = db.execute(
            select(Label).where(Label.page_id == page.id, Label.name == name)
        ).scalar_one_or_none()
        if dup is None:
            db.add(Label(page_id=page.id, name=name))
            db.commit()
            flash(request, f"라벨 {name} 을(를) 붙였어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)


@router.post("/pages/{page_id}/labels/{label_id}/delete")
def delete_label(
    request: Request, page_id: int, label_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user),
):
    page = page_or_404(db, page_id)
    space = page.space
    ensure_role(db, user, space, "editor")
    cv, ce = page_access(db, page, user)
    if not ce:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    lb = db.get(Label, label_id)
    if lb is not None and lb.page_id == page.id:
        db.delete(lb)
        db.commit()
        flash(request, "라벨을 지웠어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)
