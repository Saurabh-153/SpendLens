"""Expenses sent to the Telegram bot: every message received, what became of it, and the words learned from the
category picks. See telegram_bot.py."""
from typing import Optional

from sqlalchemy import BigInteger, ForeignKey, Index, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..base import Base, utc_now_text


class TelegramInbox(Base):
    """One Telegram message. `update_id` is Telegram's own id for it and is unique, so a message that arrives twice
    (a restart, or once from Telegram and once from the safety net) is stored and added once."""
    __tablename__ = "telegram_inbox"
    __table_args__ = (UniqueConstraint("update_id"), Index("ix_telegram_inbox_user_status", "user_id", "status"))

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(default=1)
    update_id: Mapped[int] = mapped_column(BigInteger)
    kind: Mapped[str] = mapped_column(default="message")     # message / callback (a button tap; `text` is its data)
    chat_id: Mapped[int] = mapped_column(BigInteger)
    message_id: Mapped[int] = mapped_column(BigInteger, default=0)
    sent_at: Mapped[str]                     # 'YYYY-MM-DD HH:MM:SS' local time the message was sent
    text: Mapped[str] = mapped_column(default="")
    status: Mapped[str] = mapped_column(default="pending")   # pending / added / needs_category / failed / undone / done
    expense_id: Mapped[Optional[int]] = mapped_column(nullable=True)   # the expense it became (no FK: it may be deleted in the app)
    error: Mapped[str] = mapped_column(default="")
    created_at: Mapped[str] = mapped_column(default=utc_now_text)


class TelegramKeyword(Base):
    """A word that means a category ("swiggy" -> Eat Out), learned when a category is picked for a message."""
    __tablename__ = "telegram_keywords"
    __table_args__ = (UniqueConstraint("user_id", "keyword"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(default=1)
    keyword: Mapped[str]
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"))
    subcategory_id: Mapped[Optional[int]] = mapped_column(ForeignKey("subcategories.id"), nullable=True)
