"""add telegram_inbox and telegram_keywords: expenses sent to the Telegram bot

Revision ID: d4f6b8c0e2a3
Revises: c3e5a7b9d1f2
Create Date: 2026-11-15 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from db.ddl import now_text, table_names


# revision identifiers, used by Alembic.
revision: str = 'd4f6b8c0e2a3'
down_revision: Union[str, Sequence[str], None] = 'c3e5a7b9d1f2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    existing = table_names(bind)
    if "telegram_inbox" not in existing:
        op.create_table(
            "telegram_inbox",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("update_id", sa.BigInteger(), nullable=False),
            sa.Column("kind", sa.String(), nullable=False, server_default="message"),
            sa.Column("chat_id", sa.BigInteger(), nullable=False),
            sa.Column("message_id", sa.BigInteger(), nullable=False, server_default="0"),
            sa.Column("sent_at", sa.String(), nullable=False),
            sa.Column("text", sa.String(), nullable=False, server_default=""),
            sa.Column("status", sa.String(), nullable=False, server_default="pending"),
            sa.Column("expense_id", sa.Integer(), nullable=True),
            sa.Column("error", sa.String(), nullable=False, server_default=""),
            sa.Column("created_at", sa.String(), nullable=False, server_default=now_text(bind)),
            sa.UniqueConstraint("update_id"),
        )
        op.create_index("ix_telegram_inbox_user_status", "telegram_inbox", ["user_id", "status"])
    if "telegram_keywords" not in existing:
        op.create_table(
            "telegram_keywords",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("keyword", sa.String(), nullable=False),
            sa.Column("category_id", sa.Integer(), sa.ForeignKey("categories.id"), nullable=False),
            sa.Column("subcategory_id", sa.Integer(), sa.ForeignKey("subcategories.id"), nullable=True),
            sa.UniqueConstraint("user_id", "keyword"),
        )


def downgrade() -> None:
    existing = table_names(op.get_bind())
    if "telegram_keywords" in existing:
        op.drop_table("telegram_keywords")
    if "telegram_inbox" in existing:
        op.drop_index("ix_telegram_inbox_user_status", table_name="telegram_inbox")
        op.drop_table("telegram_inbox")
