"""검색 — 제목/본문 ILIKE + 라벨/스페이스 필터, 스니펫 하이라이트."""
from fastapi import APIRouter, Depends, Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..dependencies import current_user, pop_flash, role_of, viewable_filter
from ..models import Label, Page, Space, SpaceMember, User
from ..templating import templates
from ..text_utils import snippet

router = APIRouter()


def _my_spaces(db: Session, user: User) -> list[Space]:
    q = select(Space)
    if not user.is_admin:
        q = q.join(SpaceMember, SpaceMember.space_id == Space.id).where(SpaceMember.user_id == user.id)
    return list(db.execute(q.order_by(Space.name)).scalars())


@router.get("/search")
def search(
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    q: str = "",
    label: str = "",
    space: str = "",
):
    q = q.strip()[:100]
    label = label.strip()[:50]
    rows: list[Page] = []
    if q or label:
        stmt = select(Page).join(Space, Page.space_id == Space.id)
        if space:
            sp = db.execute(select(Space).where(Space.key == space)).scalar_one_or_none()
            stmt = stmt.where(Page.space_id == (sp.id if sp else -1))
        if label:
            stmt = stmt.where(Page.id.in_(select(Label.page_id).where(Label.name.ilike(f"%{label}%"))))
        if q:
            like = f"%{q}%"
            stmt = stmt.where(or_(Page.title.ilike(like), Page.body_text.ilike(like)))
        stmt = stmt.order_by(Page.updated_at.desc()).limit(50)
        rows = viewable_filter(db, list(db.execute(stmt).scalars()), user)
    return templates.TemplateResponse(
        request,
        "search.html",
        {
            "user": user, "q": q, "label": label, "space": space, "rows": rows,
            "my_spaces": _my_spaces(db, user),
            "snippet_of": lambda p: snippet(p.body_text, q),
            "flashes": pop_flash(request),
        },
    )
