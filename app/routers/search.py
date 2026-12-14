"""검색 — 제목/본문 ILIKE + 라벨/스페이스 필터, 스니펫 하이라이트."""
from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..dependencies import current_user, pop_flash, role_of, viewable_filter
from ..models import Label, Page, Space, SpaceMember, User
from ..templating import templates
from ..text_utils import snippet

router = APIRouter()


def _my_spaces(session: Session, user: User) -> list[Space]:
    stmt = select(Space)
    if not user.is_admin:
        stmt = stmt.join(SpaceMember, SpaceMember.space_id == Space.id).where(SpaceMember.user_id == user.id)
    return list(session.execute(stmt.order_by(Space.name)).scalars())


@router.get("/search")
def search(
 request: Request,
 session: Session = Depends(get_db),
 user: User = Depends(current_user),
 query: str = Query("", alias="q"),
 label: str = "",
    space: str = "",
):
    query = query.strip()[:100]
    label = label.strip()[:50]
    rows: list[Page] = []
    if query or label:
        stmt = select(Page).join(Space, Page.space_id == Space.id)
        if space:
            selected_space = session.execute(select(Space).where(Space.key == space)).scalar_one_or_none()
            stmt = stmt.where(Page.space_id == (selected_space.id if selected_space else -1))
        if label:
            stmt = stmt.where(Page.id.in_(select(Label.page_id).where(Label.name.ilike(f"%{label}%"))))
        if query:
            like = f"%{query}%"
            stmt = stmt.where(or_(Page.title.ilike(like), Page.body_text.ilike(like)))
        stmt = stmt.order_by(Page.updated_at.desc()).limit(50)
        rows = viewable_filter(session, list(session.execute(stmt).scalars()), user)
    return templates.TemplateResponse(
        request,
        "search.html",
        {
            "user": user, "q": query, "label": label, "space": space, "rows": rows,
            "my_spaces": _my_spaces(session, user),
            "snippet_of": lambda page: snippet(page.body_text, query),
            "flashes": pop_flash(request),
        },
    )
