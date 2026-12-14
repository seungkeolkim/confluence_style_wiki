"""도메인 모델 — 스페이스/페이지/버전/코멘트/라벨/첨부파일."""
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(80))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    memberships: Mapped[list["SpaceMember"]] = relationship(back_populates="user")


class Space(Base):
    __tablename__ = "spaces"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str] = mapped_column(Text, default="")
    icon: Mapped[str] = mapped_column(String(16), default="📄")
    is_global: Mapped[bool] = mapped_column(Boolean, default=False)  # 전체 유저 가시(샘플/가이드)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    members: Mapped[list["SpaceMember"]] = relationship(
        back_populates="space", cascade="all, delete-orphan"
    )
    pages: Mapped[list["Page"]] = relationship(
        back_populates="space", cascade="all, delete-orphan"
    )


class SpaceMember(Base):
    __tablename__ = "space_members"
    __table_args__ = (UniqueConstraint("space_id", "user_id", name="uq_space_member"),)

    space_id: Mapped[int] = mapped_column(ForeignKey("spaces.id"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    role: Mapped[str] = mapped_column(String(10), default="viewer")  # viewer|editor|admin

    space: Mapped[Space] = relationship(back_populates="members")
    user: Mapped[User] = relationship(back_populates="memberships")


class Page(Base):
    __tablename__ = "pages"

    id: Mapped[int] = mapped_column(primary_key=True)
    space_id: Mapped[int] = mapped_column(ForeignKey("spaces.id"), index=True)
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("pages.id"), index=True, default=None
    )
    title: Mapped[str] = mapped_column(String(200))
    icon: Mapped[str] = mapped_column(String(16), default="📄")
    body_html: Mapped[str] = mapped_column(Text, default="")
    body_text: Mapped[str] = mapped_column(Text, default="")  # 검색/diff용 평문
    rank: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)

    space: Mapped[Space] = relationship(back_populates="pages")
    creator: Mapped[User] = relationship()
    parent: Mapped["Page | None"] = relationship(remote_side="Page.id")
    view_locked: Mapped[bool] = mapped_column(Boolean, default=False)
    edit_locked: Mapped[bool] = mapped_column(Boolean, default=False)
    children: Mapped[list["Page"]] = relationship(
        order_by="Page.rank", cascade="all, delete-orphan", overlaps="parent"
    )
    versions: Mapped[list["PageVersion"]] = relationship(
        back_populates="page", cascade="all, delete-orphan"
    )
    comments: Mapped[list["Comment"]] = relationship(
        back_populates="page", cascade="all, delete-orphan", order_by="Comment.created_at"
    )
    labels: Mapped[list["Label"]] = relationship(
        back_populates="page", cascade="all, delete-orphan"
    )
    attachments: Mapped[list["Attachment"]] = relationship(
        back_populates="page", cascade="all, delete-orphan", order_by="Attachment.created_at.desc()"
    )


class PageAccess(Base):
    """페이지 단위 제한 — 사용자별 또는 역할별 (보기/편집)."""

    __tablename__ = "page_access"

    id: Mapped[int] = mapped_column(primary_key=True)
    page_id: Mapped[int] = mapped_column(ForeignKey("pages.id"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), default=None)
    role: Mapped[str | None] = mapped_column(String(10), default=None)
    can_view: Mapped[bool] = mapped_column(Boolean, default=False)
    can_edit: Mapped[bool] = mapped_column(Boolean, default=False)


class PageVersion(Base):
    __tablename__ = "page_versions"
    __table_args__ = (UniqueConstraint("page_id", "number", name="uq_page_version"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    page_id: Mapped[int] = mapped_column(ForeignKey("pages.id"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(200))
    body_html: Mapped[str] = mapped_column(Text, default="")
    body_text: Mapped[str] = mapped_column(Text, default="")
    summary: Mapped[str] = mapped_column(Text, default="")  # 변경 메모(복원 메모 포함)
    action: Mapped[str] = mapped_column(String(10), default="create")  # create|update|restore|move|copy
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    page: Mapped[Page] = relationship(back_populates="versions")
    author: Mapped[User] = relationship()


class InlineComment(Base):
    """본문 텍스트에 박히는 인라인 코멘트 (앵커: 앞/뒤 텍스트 + 선택 텍스트)."""

    __tablename__ = "inline_comments"

    id: Mapped[int] = mapped_column(primary_key=True)
    page_id: Mapped[int] = mapped_column(ForeignKey("pages.id"), index=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    anchor_before: Mapped[str] = mapped_column(Text, default="")
    anchor_after: Mapped[str] = mapped_column(Text, default="")
    anchor_selected: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text)
    resolved: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    page: Mapped[Page] = relationship()
    author: Mapped[User] = relationship()


class PageWatch(Base):
    __tablename__ = "page_watches"
    __table_args__ = (UniqueConstraint("page_id", "user_id", name="uq_page_watch"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    page_id: Mapped[int] = mapped_column(ForeignKey("pages.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    page: Mapped[Page] = relationship()


class SpaceWatch(Base):
    __tablename__ = "space_watches"
    __table_args__ = (UniqueConstraint("space_id", "user_id", name="uq_space_watch"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    space_id: Mapped[int] = mapped_column(ForeignKey("spaces.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    space: Mapped[Space] = relationship()


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str] = mapped_column(String(10), default="page")
    page_id: Mapped[int | None] = mapped_column(ForeignKey("pages.id"), default=None)
    space_id: Mapped[int | None] = mapped_column(ForeignKey("spaces.id"), default=None)
    text: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    read_at: Mapped[datetime | None] = mapped_column(default=None)

    user: Mapped[User] = relationship(foreign_keys="Notification.user_id")
    actor: Mapped[User] = relationship(foreign_keys="Notification.actor_id")


class Comment(Base):
    __tablename__ = "comments"

    id: Mapped[int] = mapped_column(primary_key=True)
    page_id: Mapped[int] = mapped_column(ForeignKey("pages.id"), index=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("comments.id"), default=None)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    page: Mapped[Page] = relationship(back_populates="comments")
    author: Mapped[User] = relationship()
    parent: Mapped["Comment | None"] = relationship(remote_side="Comment.id")
    children: Mapped[list["Comment"]] = relationship(
        order_by="Comment.created_at", cascade="all, delete-orphan"
    )


class Label(Base):
    __tablename__ = "labels"
    __table_args__ = (UniqueConstraint("page_id", "name", name="uq_page_label"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    page_id: Mapped[int] = mapped_column(ForeignKey("pages.id"), index=True)
    name: Mapped[str] = mapped_column(String(50))

    page: Mapped[Page] = relationship(back_populates="labels")


class ActionItem(Base):
    """액션 항목(체크리스트) — 본문 위젯의 체크 상태."""

    __tablename__ = "action_items"
    __table_args__ = (UniqueConstraint("page_id", "key", name="uq_action_page_key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    page_id: Mapped[int] = mapped_column(ForeignKey("pages.id"), index=True)
    key: Mapped[str] = mapped_column(String(40))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    page: Mapped[Page] = relationship()
    user: Mapped[User] = relationship()


class LinkStyle(Base):
    """링크 표시 방식 — 카드/주소/글자 (페이지+href 단위)."""

    __tablename__ = "link_styles"
    __table_args__ = (UniqueConstraint("page_id", "href", name="uq_link_page_href"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    page_id: Mapped[int] = mapped_column(ForeignKey("pages.id"), index=True)
    href: Mapped[str] = mapped_column(String(300))
    style: Mapped[str] = mapped_column(String(8), default="card")

    page: Mapped[Page] = relationship()


class Attachment(Base):
    __tablename__ = "attachments"

    id: Mapped[int] = mapped_column(primary_key=True)
    page_id: Mapped[int | None] = mapped_column(ForeignKey("pages.id"), index=True, nullable=True)
    filename: Mapped[str] = mapped_column(String(255))
    storage_name: Mapped[str] = mapped_column(String(80), unique=True)
    size: Mapped[int] = mapped_column(Integer, default=0)
    content_type: Mapped[str] = mapped_column(String(120), default="application/octet-stream")
    uploaded_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    width: Mapped[int] = mapped_column(Integer, default=0)  # 이미지 폭 % (0=원본)
    align: Mapped[str] = mapped_column(String(8), default="")  # left|center|right
    caption: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    page: Mapped[Page] = relationship(back_populates="attachments")
    uploader: Mapped[User] = relationship()
