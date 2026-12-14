"""워치 → 알림 생성 헬퍼."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Notification, PageWatch, SpaceWatch, User


def notify_page(session: Session, page, actor: User, text: str) -> None:
    """페이지 워처 + 스페이스 워처(제외: 행한 사람)에게 알림."""
    users = {watch.user_id for watch in session.execute(
 select(PageWatch).where(PageWatch.page_id == page.id)).scalars()}
    users |= {watch.user_id for watch in session.execute(
 select(SpaceWatch).where(SpaceWatch.space_id == page.space_id)).scalars()}
    for user_id in users - {actor.id}:
        session.add(Notification(user_id=user_id, actor_id=actor.id, kind="page",
                     page_id=page.id, space_id=page.space_id, text=text))


def notify_space(session: Session, space, actor: User, text: str) -> None:
    users = {watch.user_id for watch in session.execute(
 select(SpaceWatch).where(SpaceWatch.space_id == space.id)).scalars()}
    for user_id in users - {actor.id}:
        session.add(Notification(user_id=user_id, actor_id=actor.id, kind="space",
                     space_id=space.id, text=text))


def notify_inline_author(session: Session, inline_comment, actor: User) -> None:
    if inline_comment.author_id != actor.id:
        session.add(Notification(user_id=inline_comment.author_id, actor_id=actor.id, kind="inline",
                     page_id=inline_comment.page_id, space_id=inline_comment.page.space_id,
                     text="인라인 코멘트 " + ("해결" if inline_comment.resolved else "달림")))
