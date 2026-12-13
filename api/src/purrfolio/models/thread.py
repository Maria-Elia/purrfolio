"""Question threads: one per adopter and cat, private to the adopter, the cat's
rescuer and the admins."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from purrfolio.db import Base

MAX_MESSAGE_LENGTH = 1000


class Thread(Base):
    __tablename__ = "threads"
    __table_args__ = (
        UniqueConstraint("cat_id", "adopter_id", name="threads_cat_id_adopter_id_key"),
    )
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cat_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cats.id", ondelete="CASCADE"))
    adopter_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    last_message_at: Mapped[datetime] = mapped_column(server_default=func.now())
    # When the adopter's current unanswered wait started. None = answered (or empty).
    waiting_since: Mapped[datetime | None]
    # When admins were reminded about the current wait. Cleared by an answer.
    reminded_at: Mapped[datetime | None]


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (
        CheckConstraint(
            f"char_length(body) BETWEEN 1 AND {MAX_MESSAGE_LENGTH}",
            name="ck_messages_body_length",
        ),
        Index("ix_messages_thread_id_created_at", "thread_id", "created_at"),
    )
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    thread_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("threads.id", ondelete="CASCADE"))
    # None once the author's account is deleted; the message stays in the thread.
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class ThreadRead(Base):
    """Up to when a user has read a thread. Messages by others after `read_at` are
    unread for that user. No row = nothing read yet."""

    __tablename__ = "thread_reads"

    thread_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("threads.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    read_at: Mapped[datetime]
