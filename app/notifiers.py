"""워치 → 알림 생성 헬퍼."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Notification, PageWatch, SpaceWatch, User


def notify_page(db: Session, page, actor: User, text: str) -> None:
    """페이지 워처 + 스페이스 워처(제외: 행한 사람)에게 알림."""
    users = {w.user_id for w in db.execute(
        select(PageWatch).where(PageWatch.page_id == page.id)).scalars()}
    users |= {w.user_id for w in db.execute(
        select(SpaceWatch).where(SpaceWatch.space_id == page.space_id)).scalars()}
    for uid in users - {actor.id}:
        db.add(Notification(user_id=uid, actor_id=actor.id, kind="page",
                     page_id=page.id, space_id=page.space_id, text=text))


def notify_space(db: Session, space, actor: User, text: str) -> None:
    users = {w.user_id for w in db.execute(
        select(SpaceWatch).where(SpaceWatch.space_id == space.id)).scalars()}
    for uid in users - {actor.id}:
        db.add(Notification(user_id=uid, actor_id=actor.id, kind="space",
                     space_id=space.id, text=text))


def notify_inline_author(db: Session, ic, actor: User) -> None:
    if ic.author_id != actor.id:
        db.add(Notification(user_id=ic.author_id, actor_id=actor.id, kind="inline",
                     page_id=ic.page_id, space_id=ic.page.space_id,
                     text="인라인 코멘트 " + ("해결" if ic.resolved else "달림")))
