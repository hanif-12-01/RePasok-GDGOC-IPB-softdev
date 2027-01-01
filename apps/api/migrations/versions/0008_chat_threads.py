"""Pisahkan riwayat chat per akun dan percakapan tanpa menghapus pesan lama."""
from alembic import op
import sqlalchemy as sa

revision = "0008_chat_threads"
down_revision = "0007_discarded_proposals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("agent_batches", sa.Column("chat_user_id", sa.String(64)))
    op.add_column("agent_batches", sa.Column("thread_id", sa.String(36)))
    op.create_index(
        "ix_agent_batches_chat", "agent_batches",
        ["distributor_id", "chat_user_id", "thread_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_agent_batches_chat", table_name="agent_batches")
    op.drop_column("agent_batches", "thread_id")
    op.drop_column("agent_batches", "chat_user_id")
