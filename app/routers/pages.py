"""페이지 — 생성/조회/편집/삭제/정렬 + 히스토리/diff/복원 + 코멘트 + 라벨."""
import os
import re
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from datetime import datetime
from urllib.parse import urljoin, urlparse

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
    ActionItem, Attachment, Comment, InlineComment, Label, LinkStyle, Notification, Page, PageAccess, PageVersion,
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


def _opt_int(version) -> int | None:
    """폼/쿼리의 빈 문자열·잘못된 값 → None."""
    version = (version or "").strip() if isinstance(version, str) else version
    try:
        return int(version) if version not in (None, "") else None
    except (TypeError, ValueError):
        return None


def _iso_or_none(version: str) -> datetime | None:
    version = (version or "").strip()
    if not version:
        return None
    try:
        return datetime.fromisoformat(version)
    except ValueError:
        return None


def _next_rank(session: Session, space_id: int, parent_id: int | None) -> int:
    query = select(func.coalesce(func.max(Page.rank), 0)).where(
        Page.space_id == space_id,
        Page.parent_id.is_(None) if parent_id is None else Page.parent_id == parent_id,
    )
    return session.execute(query).scalar_one() + 1


def _page_context(session: Session, page: Page, user: User) -> dict:
    """페이지 뷰 공통 컨텍스트."""
    space = page.space
    role = role_of(session, user, space)
    chain = ancestors(session, page)
    children = list(session.execute(
        select(Page).where(Page.parent_id == page.id).order_by(Page.rank, Page.id)
    ).scalars())
    labels = list(session.execute(select(Label).where(Label.page_id == page.id).order_by(Label.id)).scalars())
    attachments = list(session.execute(
        select(Attachment).where(Attachment.page_id == page.id).order_by(Attachment.created_at.desc())
    ).scalars())
    comments_all = list(session.execute(
        select(Comment).where(Comment.page_id == page.id).order_by(Comment.created_at)
    ).scalars())
    comments = [comment for comment in comments_all if comment.parent_id is None]
    comment_total = sum(1 + len(comment.children) for comment in comments)
    versions = session.execute(
        select(func.count(PageVersion.id)).where(PageVersion.page_id == page.id)
    ).scalar_one()
    last_version = session.execute(
        select(PageVersion).where(PageVersion.page_id == page.id).order_by(PageVersion.number.desc()).limit(1)
    ).scalar_one_or_none()
    inline_comments = list(session.execute(
        select(InlineComment).where(InlineComment.page_id == page.id).order_by(InlineComment.created_at)
    ).scalars())
    all_pages = viewable_filter(session, list(session.execute(
        select(Page).where(Page.space_id == space.id).order_by(Page.rank, Page.id)
    ).scalars()), user)
    vis_ids = {each_page.id for each_page in all_pages}
    children = [child for child in children if child.id in vis_ids]
    by_parent: dict[int | None, list[Page]] = {}
    for each_page in all_pages:
        by_parent.setdefault(each_page.parent_id, []).append(each_page)
    ctx = {
        "user": user, "page": page, "space": space, "role": role,
        "chain": chain, "children": children, "labels": labels,
        "attachments": attachments, "comments": comments, "version_count": versions,
        "comment_total": comment_total,
        "last_editor": last_version.author if last_version else None,
        "inline_comments": inline_comments,
        "open_ics": sum(1 for comment in inline_comments if not comment.resolved),
        "body_view": wrap_inline(page.body_html, inline_comments),
        "word_count": words(page.body_text),
        "pages": all_pages,
        "by_parent": by_parent,
        "open_ids": {ancestor.id for ancestor in chain} | {page.id},
    }
    return ctx


@router.get("/spaces/{key}/pages/new")
def new_page_form(
    request: Request,
    key: str,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """드래프트 에디터 — 저장 전에는 페이지가 생기지 않는다 (컨플루언스식)."""
    space = space_or_404(session, key)
    role = ensure_role(session, user, space, "editor")
    pages = list(
        session.execute(select(Page).where(Page.space_id == space.id).order_by(Page.rank, Page.id)).scalars()
    )
    raw_parent = (request.query_params.get("parent") or "").strip()
    parent_id = _opt_int(raw_parent)
    parent_choices = [(candidate, len(ancestors(session, candidate))) for candidate in pages]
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
                {"id": member.user.id, "name": member.user.display_name}
                for member in session.execute(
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
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    title: str = Form(""),
    parent_id: str = Form(""),
    icon: str = Form("📄"),
    body_html: str = Form(""),
    labels: str = Form(""),
    draft_ts: str = Form(""),
):
    space = space_or_404(session, key)
    ensure_role(session, user, space, "editor")
    title = title.strip()
    if not title:
        flash(request, "제목을 입력해 주세요.", "error")
        return RedirectResponse(f"/spaces/{key}/pages/new?parent={parent_id or ''}", status_code=303)
    parent = session.get(Page, _opt_int(parent_id)) if _opt_int(parent_id) else None
    if parent is not None and parent.space_id != space.id:
        parent = None
    clean = fill_toc(ensure_heading_ids(sanitize_html(body_html)))
    text = html_to_text(clean)
    page = Page(
        space_id=space.id, parent_id=parent.id if parent else None,
        title=title, icon=icon.strip()[:16] or "📄",
        body_html=clean, body_text=text,
        rank=_next_rank(session, space.id, parent.id if parent else None),
        created_by=user.id,
    )
    session.add(page)
    session.flush()
    # 드래프트 중 심은 '하위 페이지' 위젯(data-parent=0)을 새 페이지로 걸기
    clean = clean.replace('data-parent="0"', f'data-parent="{page.id}"')
    text = html_to_text(clean)
    page.body_html = clean
    page.body_text = text
    session.add(PageVersion(page_id=page.id, number=1, title=title, body_html=clean, body_text=text,
                       action="create", author_id=user.id))
    for name in (notification.strip() for notification in labels.split(",")):
        if name:
            session.add(Label(page_id=page.id, name=name[:40]))
    # 드래프트 중 올린 첨부(page_id 없음)를 새 페이지로 걸기 — fs도 스페이스/페이지로 재배치
    draft_started_at = _iso_or_none(draft_ts)
    if draft_started_at is not None:
        draft_rows = list(session.execute(
            select(Attachment).where(
                Attachment.page_id.is_(None),
                Attachment.uploaded_by == user.id,
                Attachment.created_at >= draft_started_at,
            )
        ).scalars())
        for item in draft_rows:
            old_path = UPLOAD_DIR / item.storage_name
            new_relative = page.space.key + "/" + str(page.id) + "/" + os.path.basename(item.storage_name)
            new_path = UPLOAD_DIR / new_relative
            new_path.parent.mkdir(parents=True, exist_ok=True)
            if old_path.exists() and old_path != new_path:
                os.replace(old_path, new_path)
            item.storage_name = new_relative
            item.page_id = page.id
    session.commit()
    return RedirectResponse(f"/pages/{page.id}", status_code=303)


@router.get("/pages/{page_id}/children.json")
def page_children_json(
    page_id: int, session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """위젯 '하위 페이지' — 자식 목록 JSON."""
    page = page_or_404(session, page_id)
    space = page.space
    if role_of(session, user, space) is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    child_pages = list(
        session.execute(
            select(Page).where(Page.parent_id == page_id).order_by(Page.rank, Page.id)
        ).scalars()
    )
    return JSONResponse([
        {"id": page.id, "title": page.title, "icon": page.icon} for child in child_pages
    ])


@router.get("/api/widgets/labels.json")
def widget_labels_json(
    label: str = "", since: str = "", user_name: str = "", sort: str = "updated",
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """라벨 목록 위젯(결정보고서) — 라벨 달린 페이지를 필터해 나열."""
    label_name = label.strip()[:50]
    if not label_name:
        return JSONResponse([])
    stmt = select(Page).where(Page.labels.any(Label.name == label_name))
    since_at = None
    if since:
        try:
            since_at = datetime.fromisoformat(since)
        except ValueError:
            since_at = None
    if since_at:
        stmt = stmt.where(Page.updated_at >= since_at)
    candidates = list(session.execute(stmt.order_by(Page.updated_at.desc(), Page.id)).scalars())
    visible = viewable_filter(session, candidates, user)
    if user_name.strip():
        want = user_name.strip()
        kept = []
        for page in visible:
            actor_names = set(session.execute(
                select(User.display_name).join(PageVersion, PageVersion.author_id == User.id)
                .where(PageVersion.page_id == page.id)
            ).scalars())
            actor_names.add(page.creator.display_name)
            if want in actor_names:
                kept.append(page)
        visible = kept
    rows = []
    for page in visible:
        last_version = session.execute(
            select(PageVersion).where(PageVersion.page_id == page.id)
            .order_by(PageVersion.number.desc()).limit(1)
        ).scalar_one_or_none()
        rows.append({
            "id": page.id,
            "title": page.title,
            "icon": page.icon,
            "summary": (page.body_text or "").replace("\n", " ").strip()[:90],
            "actor": (last_version.author.display_name if last_version else page.creator.display_name),
            "updated": page.updated_at.strftime("%Y-%m-%d %H:%M"),
            "labels": [label.name for label in page.labels],
        })
    if sort == "old":
        rows.reverse()
    return JSONResponse(rows)


@router.get("/pages/{page_id}/actions.json")
def page_actions_json(
    page_id: int, session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """액션 위젯 — 체크 상태 JSON."""
    page = page_or_404(session, page_id)
    if role_of(session, user, page.space) is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    items = list(session.execute(
        select(ActionItem).where(ActionItem.page_id == page_id)
    ).scalars())
    return JSONResponse({item.key: {"done": item.done, "user": item.user.display_name} for item in items})


@router.post("/api/widgets/actions")
def widget_actions_post(
    request: Request,
    page_id: int = Form(...), key: str = Form(...), done: str = Form(""),
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """액션 위젯 — 체크 토글 저장."""
    page = page_or_404(session, page_id)
    ensure_role(session, user, page.space, "editor")
    item = session.execute(
        select(ActionItem).where(ActionItem.page_id == page_id, ActionItem.key == key[:40])
    ).scalar_one_or_none()
    if item is None:
        item = ActionItem(page_id=page_id, key=key[:40], user_id=user.id, done=done == "1")
        session.add(item)
    else:
        item.done = done == "1"
        item.user_id = user.id
    session.commit()
    return JSONResponse({"done": item.done})


_LINK_CARD_CACHE = {}


def _external_card(url: str) -> dict:
    cached = _LINK_CARD_CACHE.get(url)
    if cached:
        return cached
    parsed = urlparse(url)
    card = {"title": parsed.netloc or url, "desc": "", "host": parsed.netloc, "icon": "", "icon_text": "🔗"}
    try:
        request_obj = urllib.request.Request(url, headers={"User-Agent": "wiki-toy/0.1"})
        with urllib.request.urlopen(request_obj, timeout=2) as response:
            head = response.read(200000).decode("utf-8", "replace")
        title_match = re.search(r"(?is)<title[^>]*>(.*?)</title>", head)
        desc_match = re.search(r"(?is)<meta[^>]+name=[\"']description[\"'][^>]+content=[\"'](.*?)[\"']", head)
        icon_match = re.search(r"(?is)<link[^>]+rel=[\"'](?:shortcut )?icon[\"'][^>]+href=[\"'](.*?)[\"']", head)
        if title_match:
            card["title"] = title_match.group(1).strip()[:120] or card["title"]
        if desc_match:
            card["desc"] = desc_match.group(1).strip()[:120]
        if icon_match:
            card["icon"] = urljoin(url, icon_match.group(1))[:300]
    except Exception:
        pass
    _LINK_CARD_CACHE[url] = card
    return card


@router.get("/api/widgets/link-card.json")
def link_card_json(url: str = "", session: Session = Depends(get_db), user: User = Depends(current_user)):
    """링크 카드 정보 — 내부 페이지는 행에서, 외부 주소는 한 번 fetch해 캐시."""
    if not url.strip():
        return JSONResponse({})
    if url.startswith("/"):
        match = re.match(r"(?i)/pages/(\d+)", url)
        if match:
            page = session.get(Page, int(match.group(1)))
            if page is not None and role_of(session, user, page.space) is not None:
                return JSONResponse({
                    "title": page.icon + " " + page.title,
                    "desc": (page.body_text or "").replace("\n", " ").strip()[:90],
                    "host": "스타위 위키",
                    "icon": "",
                    "icon_text": page.icon,
                })
        return JSONResponse({"title": url, "desc": "", "host": "스타위 위키", "icon": "", "icon_text": "🔗"})
    return JSONResponse(_external_card(url.strip()))


@router.get("/pages/{page_id}/link-styles.json")
def link_styles_json(
    page_id: int, session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """링크 표시 방식 저장본 — {href: style}."""
    page = page_or_404(session, page_id)
    if role_of(session, user, page.space) is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    rows = list(session.execute(
        select(LinkStyle).where(LinkStyle.page_id == page_id)
    ).scalars())
    return JSONResponse({row.href: row.style for row in rows})


@router.post("/pages/{page_id}/link-style")
def link_style_post(
    request: Request,
    page_id: int,
    href: str = Form(...), style: str = Form(""),
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """링크 표시 방식 저장 — 카드/주소/글자."""
    page = page_or_404(session, page_id)
    ensure_role(session, user, page.space, "editor")
    clean_style = style if style in ("card", "url", "text") else "card"
    row = session.execute(
        select(LinkStyle).where(LinkStyle.page_id == page_id, LinkStyle.href == href[:300])
    ).scalar_one_or_none()
    if row is None:
        row = LinkStyle(page_id=page_id, href=href[:300], style=clean_style)
        session.add(row)
    else:
        row.style = clean_style
    session.commit()
    return JSONResponse({"style": clean_style})


@router.get("/pages/{page_id}")
def page_view(request: Request, page_id: int, session: Session = Depends(get_db), user: User = Depends(current_user)):
    page = page_or_404(session, page_id)
    space = page.space
    role = role_of(session, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    can_view, can_edit = page_access(session, page, user)
    if not can_view:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    ctx = _page_context(session, page, user)
    access_rows = list(session.execute(
        select(PageAccess).where(PageAccess.page_id == page.id)
    ).scalars())
    members = list(session.execute(
        select(SpaceMember).where(SpaceMember.space_id == space.id)
    ).scalars())
    ctx.update({
        "role_label": ROLE_LABEL, "flashes": pop_flash(request),
        "can_edit": can_edit, "access_rows": access_rows, "members": members,
        "watched_page": session.execute(select(PageWatch).where(
            PageWatch.page_id == page.id, PageWatch.user_id == user.id)).scalar_one_or_none() is not None,
    })
    return templates.TemplateResponse(request, "page_view.html", ctx)


@router.get("/pages/{page_id}/edit")
def page_edit(request: Request, page_id: int, session: Session = Depends(get_db), user: User = Depends(current_user)):
    page = page_or_404(session, page_id)
    space = page.space
    role = ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    pages = list(
        session.execute(select(Page).where(Page.space_id == space.id).order_by(Page.rank, Page.id)).scalars()
    )
    banned = descendant_ids(session, page) | {page.id}
    parent_choices = [(candidate, len(ancestors(session, candidate))) for candidate in pages if candidate.id not in banned]
    label_names = ",".join(
        label.name for label in session.execute(select(Label).where(Label.page_id == page.id)).scalars()
    )
    return templates.TemplateResponse(
        request,
        "page_edit.html",
        {
            "user": user, "page": page, "space": space, "role": role,
            "parent_choices": parent_choices, "label_names": label_names,
            "members": [
                {"id": member.user.id, "name": member.user.display_name}
                for member in session.execute(
                    select(SpaceMember).where(SpaceMember.space_id == space.id)
                ).scalars()
            ],
            "role_label": ROLE_LABEL, "flashes": pop_flash(request),
            "version_count": session.execute(
                select(func.count(PageVersion.id)).where(PageVersion.page_id == page.id)
            ).scalar_one(),
        },
    )


@router.post("/pages/{page_id}/edit")
async def page_edit_save(
    request: Request,
    page_id: int,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    title: str = Form(""),
    body_html: str = Form(""),
    parent_id: str = Form(""),
    icon: str = Form("📄"),
    labels: str = Form(""),
    comment: str = Form(""),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    title = title.strip()
    if not title:
        flash(request, "제목을 입력해 주세요.", "error")
        return RedirectResponse(f"/pages/{page_id}/edit", status_code=303)

    old_title, old_text = page.title, page.body_text
    clean = fill_toc(ensure_heading_ids(sanitize_html(body_html)))
    text = html_to_text(clean)
    parent_page_id = _opt_int(parent_id)
    parent = session.get(Page, parent_page_id) if parent_page_id else None
    if parent is not None:
        if parent.space_id != space.id or parent.id in descendant_ids(session, page) | {page.id}:
            parent = None

    changed = (title != page.title) or (clean != page.body_html)
    old_parent = page.parent_id
    page.title = title
    page.body_html = clean
    page.body_text = text
    page.icon = icon.strip()[:16] or "📄"
    page.parent_id = parent.id if parent else None
    if changed:
        num = session.execute(
            select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
        ).scalar_one()
        parts = []
        if title != old_title:
            parts.append("제목")
        word_delta = words(text) - words(old_text)
        if word_delta:
            parts.append(f"본문 {'+' if word_delta > 0 else ''}{word_delta}단어")
        summary = comment.strip() or " · ".join(parts) or "수정"
        session.add(PageVersion(page_id=page.id, number=num + 1, title=title, body_html=clean,
                           body_text=text, summary=summary, action="update", author_id=user.id))
    if old_parent != page.parent_id:
        # 형제 사이 위치 갱신 (바뀐 형제 끝으로)
        page.rank = _next_rank(session, space.id, page.parent_id)
    if changed:
        notify_page(session, page, user, "페이지 수정")

    # 라벨 교체
    wanted = {token.strip()[:50] for token in labels.split(",") if token.strip()}
    existing = list(session.execute(select(Label).where(Label.page_id == page.id)).scalars())
    have = {label.name: label for label in existing}
    for name in wanted - set(have):
        session.add(Label(page_id=page.id, name=name))
    for name, label in have.items():
        if name not in wanted:
            session.delete(label)

    session.commit()
    flash(request, "페이지를 저장했어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)


@router.post("/pages/{page_id}/reorder")
def page_reorder(
    request: Request,
    page_id: int,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    direction: str = Form("up"),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    siblings = list(
        session.execute(
            select(Page)
            .where(Page.space_id == space.id, Page.parent_id.is_(None) if page.parent_id is None else Page.parent_id == page.parent_id)
            .order_by(Page.rank, Page.id)
        ).scalars()
    )
    page_index = next((index for index, sibling in enumerate(siblings) if sibling.id == page.id), None)
    if page_index is not None:
        swap_index = page_index - 1 if direction == "up" else page_index + 1
        if 0 <= swap_index < len(siblings):
            page.rank, siblings[swap_index].rank = siblings[swap_index].rank, page.rank
            if page.rank == siblings[swap_index].rank:  # 동률이면 위치 스왑
                page.rank, siblings[swap_index].rank = swap_index + 1, page_index + 1
            session.commit()
    return RedirectResponse(f"/spaces/{space.key}", status_code=303)


@router.post("/pages/{page_id}/delete")
def page_delete(
    request: Request,
    page_id: int,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    subtree = descendant_ids(session, page)
    # 첨부파일 디스크 정리
    stored_attachments = list(session.execute(select(Attachment).where(Attachment.page_id.in_(subtree))).scalars())
    for attachment in stored_attachments:
        file_path = UPLOAD_DIR / attachment.storage_name
        if file_path.exists():
            try:
                os.remove(file_path)
            except OSError:
                pass
    parent_id, rank = page.parent_id, page.rank
    session.delete(page)  # cascade: versions/comments/labels/attachments/children
    session.commit()
    flash(request, f"'{page.title}' 와(과) 하위 페이지 {len(subtree) - 1}개를 지웠어요.", "ok")
    return RedirectResponse(f"/spaces/{space.key}", status_code=303)


@router.get("/pages/{page_id}/history")
def page_history(request: Request, page_id: int, session: Session = Depends(get_db), user: User = Depends(current_user)):
    page = page_or_404(session, page_id)
    space = page.space
    role = role_of(session, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    can_view, can_edit = page_access(session, page, user)
    if not can_view:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    versions = list(
        session.execute(
            select(PageVersion).where(PageVersion.page_id == page.id).order_by(PageVersion.number.desc())
        ).scalars()
    )
    ctx = _page_context(session, page, user)
    ctx.update({"versions": versions, "role_label": ROLE_LABEL, "flashes": pop_flash(request)})
    return templates.TemplateResponse(request, "history.html", ctx)


@router.get("/pages/{page_id}/versions/{number}")
def page_version(
    request: Request, page_id: int, number: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    page = page_or_404(session, page_id)
    space = page.space
    role = role_of(session, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    can_view, can_edit = page_access(session, page, user)
    if not can_view:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    version = session.execute(
        select(PageVersion).where(PageVersion.page_id == page.id, PageVersion.number == number)
    ).scalar_one_or_none()
    if version is None:
        raise HTTPException(404, detail="버전을 찾을 수 없어요.")
    ctx = _page_context(session, page, user)
    ctx.update({"version": version, "role_label": ROLE_LABEL, "flashes": pop_flash(request)})
    return templates.TemplateResponse(request, "version.html", ctx)


@router.get("/pages/{page_id}/diff/{number}")
def page_diff(
    request: Request, page_id: int, number: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    page = page_or_404(session, page_id)
    space = page.space
    role = role_of(session, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 볼 수 있는 스페이스예요.")
    can_view, can_edit = page_access(session, page, user)
    if not can_view:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    versions = list(
        session.execute(
            select(PageVersion).where(PageVersion.page_id == page.id).order_by(PageVersion.number)
        ).scalars()
    )
    version_index = next((index for index, version in enumerate(versions) if version.number == number), None)
    if version_index is None:
        raise HTTPException(404, detail="버전을 찾을 수 없어요.")
    cur = versions[version_index]
    prev = versions[version_index - 1] if version_index > 0 else None
    from ..text_utils import diff_lines
    ctx = _page_context(session, page, user)
    ctx.update({
        "cur": cur, "prev": prev, "diff_html": diff_lines(prev.body_text if prev else "", cur.body_text),
        "title_changed": (prev.title != cur.title) if prev else True,
        "role_label": ROLE_LABEL, "flashes": pop_flash(request),
    })
    return templates.TemplateResponse(request, "diff.html", ctx)


@router.post("/pages/{page_id}/restore/{number}")
def page_restore(
    request: Request, page_id: int, number: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
    comment: str = Form(""),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    version = session.execute(
        select(PageVersion).where(PageVersion.page_id == page.id, PageVersion.number == number)
    ).scalar_one_or_none()
    if version is None:
        raise HTTPException(404, detail="버전을 찾을 수 없어요.")
    num = session.execute(
        select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
    ).scalar_one()
    page.title, page.body_html, page.body_text = version.title, version.body_html, version.body_text
    summary = comment.strip() or f"v{number} 복원"
    session.add(PageVersion(page_id=page.id, number=num + 1, title=version.title, body_html=version.body_html,
 body_text=version.body_text, summary=summary, action="restore", author_id=user.id))
    notify_page(session, page, user, "버전 복원")
    session.commit()
    flash(request, f"버전 {number} 을(를) 복원했어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)


@router.post("/pages/{page_id}/versions/{number}/delete")
def version_delete(
    request: Request, page_id: int, number: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """버전 삭제 — 뒤 번호들 재번등 (컨플루언스 동일)."""
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    all_versions = list(session.execute(
        select(PageVersion).where(PageVersion.page_id == page.id).order_by(PageVersion.number)
    ).scalars())
    target = next((version for version in all_versions if version.number == number), None)
    if target is None:
        raise HTTPException(404, detail="버전을 찾을 수 없어요.")
    if len(all_versions) <= 1:
        flash(request, "마지막 버전은 지울 수 없어요.", "error")
        return RedirectResponse(f"/pages/{page_id}/history", status_code=303)
    session.delete(target)
    session.flush()  # 먼저 빼야 재번등 unique 충돌 없음
    for version in all_versions:
        if version.number > number:
            version.number -= 1
    session.commit()
    flash(request, f"버전 {number} 을(를) 지웠어요 — 나머지를 재번등했어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}/history", status_code=303)


@router.post("/pages/{page_id}/move")
def page_move_to(
    request: Request, page_id: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
    space_id: int = Form(...), parent_id: str = Form(""),
):
    """이동 — 스페이스/상위 변경 (트리 드래그앤드롭과 동일 효과)."""
    page = page_or_404(session, page_id)
    source_space = page.space
    ensure_role(session, user, source_space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    target_space = session.get(Space, space_id)
    if target_space is None:
        raise HTTPException(404, detail="스페이스를 찾을 수 없어요.")
    if target_space.id != source_space.id:
        role = role_of(session, user, target_space)
        if role is None:
            raise HTTPException(403, detail="이동할 스페이스의 구성원이 아니예요.")
    parent_page_id = _opt_int(parent_id)
    parent = session.get(Page, parent_page_id) if parent_page_id else None
    if parent is not None:
        if parent.space_id != target_space.id or parent.id in descendant_ids(session, page) | {page.id}:
            parent = None
    old_space = page.space_id
    page.space_id = target_space.id
    page.parent_id = parent.id if parent else None
    page.rank = _next_rank(session, target_space.id, page.parent_id)
    num = session.execute(
        select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
    ).scalar_one()
    where = f"{target_space.key}" + (f" › {parent.title}" if parent else "")
    summary = f"이동 → {where}" if target_space.id != old_space or (parent.id if parent else None) != page.parent_id else "정렬"
    session.add(PageVersion(page_id=page.id, number=num + 1, title=page.title,
                       body_html=page.body_html, body_text=page.body_text,
                       summary=summary, action="move", author_id=user.id))
    notify_page(session, page, user, "페이지 이동")
    if target_space.id != old_space:
        notify_space(session, target_space, user, f"페이지 이동: {page.title}")
    session.commit()
    flash(request, f"‘{page.title}’ 을(를) {where}(으)로 이동했어요.", "ok")
    return RedirectResponse(f"/pages/{page.id}", status_code=303)


@router.post("/pages/{page_id}/reorder-to")
def page_reorder_to(
    request: Request, page_id: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
    sibling_id: int = Form(...), pos: str = Form("inside"),
):
    """트리 드롭: before/after/inside — 재번등."""
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    sibling = session.get(Page, sibling_id)
    if sibling is None or sibling.space_id != space.id:
        raise HTTPException(404, detail="위치를 찾을 수 없어요.")
    if sibling.id in descendant_ids(session, page) | {page.id}:
        flash(request, "자기 위/속에 둘 수는 없어요.", "error")
        return RedirectResponse(f"/spaces/{space.key}", status_code=303)
    parent_changed = False
    if pos == "inside":
        page.parent_id = sibling.id
        parent_changed = True
    else:
        page.parent_id = sibling.parent_id
        siblings = list(session.execute(
            select(Page).where(Page.space_id == space.id,
                               Page.parent_id.is_(None) if page.parent_id is None
                               else Page.parent_id == page.parent_id)
            .order_by(Page.rank, Page.id)
        ).scalars())
        siblings = [sibling for sibling in siblings if sibling.id != page.id]
        insert_at = next((position for position, other in enumerate(siblings) if other.id == sibling.id), len(siblings))
        siblings.insert(insert_at if pos == "after" else insert_at, page)
        for position, sibling in enumerate(siblings, start=1):
            sibling.rank = position
        parent_changed = page.parent_id != (sibling.parent_id if pos != "inside" else None)
    page.rank = _next_rank(session, space.id, page.parent_id) if pos == "inside" else page.rank
    if parent_changed:
        num = session.execute(
            select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
        ).scalar_one()
        session.add(PageVersion(page_id=page.id, number=num + 1, title=page.title,
                           body_html=page.body_html, body_text=page.body_text,
                           summary="트리 이동", action="move", author_id=user.id))
    session.commit()
    return RedirectResponse(f"/spaces/{space.key}", status_code=303)


@router.post("/pages/{page_id}/rename")
def page_rename(
    request: Request, page_id: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
    title: str = Form(""),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    title = title.strip()
    if title and title != page.title:
        old_title = page.title
        page.title = title
        num = session.execute(
            select(func.coalesce(func.max(PageVersion.number), 1)).where(PageVersion.page_id == page.id)
        ).scalar_one()
        session.add(PageVersion(page_id=page.id, number=num + 1, title=title,
                           body_html=page.body_html, body_text=page.body_text,
                           summary=f"제목 ({old_title} →)", action="update", author_id=user.id))
        notify_page(session, page, user, "이름 변경")
        session.commit()
        flash(request, "이름을 바꿨어요.", "ok")
    return RedirectResponse(request.headers.get("referer") or f"/pages/{page_id}", status_code=303)


@router.post("/pages/{page_id}/copy")
def page_copy(
    request: Request, page_id: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    clone = Page(
        space_id=space.id, parent_id=page.parent_id, title=page.title, icon=page.icon,
        body_html=page.body_html, body_text=page.body_text,
        rank=_next_rank(session, space.id, page.parent_id), created_by=user.id,
    )
    session.add(clone)
    session.flush()
    for label in page.labels:
        session.add(Label(page_id=clone.id, name=label.name))
    session.add(PageVersion(page_id=clone.id, number=1, title=clone.title, body_html=clone.body_html,
                       body_text=clone.body_text, summary="복사", action="copy", author_id=user.id))
    session.commit()
    flash(request, f"‘{page.title}’ 복사했어요.", "ok")
    return RedirectResponse(f"/pages/{clone.id}/edit", status_code=303)


@router.post("/pages/{page_id}/inline-comments")
def inline_comment_add(
    request: Request, page_id: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
    anchor_before: str = Form(""), anchor_after: str = Form(""),
    anchor_selected: str = Form(""), body: str = Form(""),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "viewer")
    can_view, can_edit = page_access(session, page, user)
    if not can_view:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    anchor_selected = anchor_selected.strip()[:400]
    body = body.strip()[:1000]
    if not anchor_selected or not body:
        return JSONResponse({"detail": "선택 텍스트와 코멘트가 필요해요."}, status_code=400)
    inline_comment = InlineComment(page_id=page.id, author_id=user.id,
                       anchor_before=anchor_before[-80:], anchor_after=anchor_after[:80],
                       anchor_selected=anchor_selected, body=body)
    session.add(inline_comment)
    notify_page(session, page, user, "인라인 코멘트")
    session.commit()
    return JSONResponse({"id": inline_comment.id, "sel": anchor_selected, "ok": True})


@router.post("/inline-comments/{inline_comment_id}/resolve")
def inline_comment_resolve(
    request: Request, inline_comment_id: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    inline_comment = session.get(InlineComment, inline_comment_id)
    if inline_comment is None:
        raise HTTPException(404, detail="코멘트를 찾을 수 없어요.")
    page = inline_comment.page
    role = role_of(session, user, page.space)
    if role is None:
        raise HTTPException(403, detail="구성원만.")
    if inline_comment.author_id != user.id and role != "admin":
        raise HTTPException(403, detail="단 사람(또는 관리자)만.")
    inline_comment.resolved = not inline_comment.resolved
    session.commit()
    notify_inline_author(session, inline_comment, user)
    session.commit()
    return RedirectResponse(f"/pages/{page.id}#inline", status_code=303)


@router.post("/inline-comments/{inline_comment_id}/delete")
def inline_comment_delete(
    request: Request, inline_comment_id: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    inline_comment = session.get(InlineComment, inline_comment_id)
    if inline_comment is None:
        raise HTTPException(404, detail="코멘트를 찾을 수 없어요.")
    page = inline_comment.page
    role = role_of(session, user, page.space)
    if role is None or (inline_comment.author_id != user.id and role != "admin"):
        raise HTTPException(403, detail="단 사람(또는 관리자)만.")
    session.delete(inline_comment)
    session.commit()
    return RedirectResponse(f"/pages/{page.id}#inline", status_code=303)


@router.post("/pages/{page_id}/restrictions")
async def page_restrict(
    request: Request, page_id: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    """페이지 단위 제한 — 보기/편집 잠금 + 역할/구성원 허용 행."""
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    form = await request.form()
    view_lock_flag = form.get("view_locked") == "1"
    edit_lock_flag = form.get("edit_locked") == "1"
    for access_row in session.execute(select(PageAccess).where(PageAccess.page_id == page.id)).scalars():
        session.delete(access_row)
    for r in ("viewer", "editor", "admin"):
        role_view_ok = form.get(f"role_view_{r}") == "1"
        role_edit_ok = form.get(f"role_edit_{r}") == "1"
        if role_view_ok or role_edit_ok:
            session.add(PageAccess(page_id=page.id, role=role_key, can_view=role_view_ok, can_edit=role_edit_ok))
    for member in session.execute(select(SpaceMember).where(SpaceMember.space_id == space.id)).scalars():
        user_view_ok = form.get(f"user_view_{member.user_id}") == "1"
        user_edit_ok = form.get(f"user_edit_{member.user_id}") == "1"
        if user_view_ok or user_edit_ok:
            session.add(PageAccess(page_id=page.id, user_id=member.user_id, can_view=user_view_ok, can_edit=user_edit_ok))
    page.view_locked = view_lock_flag
    page.edit_locked = edit_lock_flag
    session.commit()
    flash(request, "제한을 저장했어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)


@router.post("/watch/toggle")
def watch_toggle(
    request: Request,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    kind: str = Form(""),
    target_id: int = Form(...),
):
    if kind == "page":
        watch = session.execute(select(PageWatch).where(
            PageWatch.page_id == target_id, PageWatch.user_id == user.id)).scalar_one_or_none()
        if watch:
            session.delete(watch)
        else:
            session.add(PageWatch(page_id=target_id, user_id=user.id))
    elif kind == "space":
        watch = session.execute(select(SpaceWatch).where(
            SpaceWatch.space_id == target_id, SpaceWatch.user_id == user.id)).scalar_one_or_none()
        if watch:
            session.delete(watch)
        else:
            session.add(SpaceWatch(space_id=target_id, user_id=user.id))
    session.commit()
    return RedirectResponse(request.headers.get("referer") or "/", status_code=303)


@router.post("/notifications/read")
def notif_read(
    request: Request,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
    nid: str = Form(""),
    all: str = Form(""),
):
    if all == "1" or nid == "all":
        for notification in session.execute(select(Notification).where(
            Notification.user_id == user.id, Notification.read_at.is_(None))).scalars():
            notification.read_at = utcnow()
    elif nid:
        notification = session.get(Notification, _opt_int(nid))
        if notification is not None and notification.user_id == user.id:
            notification.read_at = utcnow()
    session.commit()
    return RedirectResponse(request.headers.get("referer") or "/", status_code=303)


@router.post("/pages/{page_id}/comments")
def add_comment(
    request: Request, page_id: int, session: Session = Depends(get_db),
    user: User = Depends(current_user), body: str = Form(""), parent_id: str = Form(""),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "viewer")
    can_view, can_edit = page_access(session, page, user)
    if not can_view:
        raise HTTPException(403, detail="제한된 페이지 — 보기가 막혔어요.")
    body = body.strip()[:2000]
    if body:
        parent_page_id = _opt_int(parent_id)
        parent = session.get(Comment, parent_page_id) if parent_page_id else None
        if parent is not None and parent.page_id != page.id:
            parent = None
        session.add(Comment(page_id=page.id, author_id=user.id, body=body,
                       parent_id=parent.id if parent else None))
        notify_page(session, page, user, "코멘트" if not parent else "코멘트 대답")
        session.commit()
        flash(request, "대답을 달았어요." if parent else "코멘트를 달았어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}#comments", status_code=303)


@router.post("/comments/{comment_id}/delete")
def delete_comment(
    request: Request, comment_id: int, session: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    comment = session.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(404, detail="코멘트를 찾을 수 없어요.")
    page = comment.page
    space = page.space
    role = role_of(session, user, space)
    if role is None:
        raise HTTPException(403, detail="구성원만 지울 수 있어요.")
    if comment.author_id != user.id and role != "admin":
        raise HTTPException(403, detail="본인 코멘트(또는 스페이스 관리자)만 지울 수 있어요.")
    session.delete(comment)
    session.commit()
    flash(request, "코멘트를 지웠어요.", "ok")
    return RedirectResponse(f"/pages/{page.id}#comments", status_code=303)


@router.post("/pages/{page_id}/labels")
def add_label(
    request: Request, page_id: int, session: Session = Depends(get_db),
    user: User = Depends(current_user), name: str = Form(""),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    name = name.strip()[:50]
    if name:
        existing_label = session.execute(
            select(Label).where(Label.page_id == page.id, Label.name == name)
        ).scalar_one_or_none()
        if existing_label is None:
            session.add(Label(page_id=page.id, name=name))
            session.commit()
            flash(request, f"라벨 {name} 을(를) 붙였어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)


@router.post("/pages/{page_id}/labels/{label_id}/delete")
def delete_label(
    request: Request, page_id: int, label_id: int,
    session: Session = Depends(get_db), user: User = Depends(current_user),
):
    page = page_or_404(session, page_id)
    space = page.space
    ensure_role(session, user, space, "editor")
    can_view, can_edit = page_access(session, page, user)
    if not can_edit:
        raise HTTPException(403, detail="편집이 막힌 페이지예요.")
    label = session.get(Label, label_id)
    if label is not None and label.page_id == page.id:
        session.delete(label)
        session.commit()
        flash(request, "라벨을 지웠어요.", "ok")
    return RedirectResponse(f"/pages/{page_id}", status_code=303)
