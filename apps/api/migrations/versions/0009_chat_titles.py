"""Judul dan penghapusan percakapan: tabel `chat_threads`. Pesan boleh sampai 500 karakter.

Revision ID: 0009_chat_titles
Revises: 0008_chat_threads

Baris hanya ada bila pengguna mengganti judul atau menghapus percakapan. Menghapus berarti
menyembunyikan dari riwayat; perintah di `agent_batches` tetap ada karena menjadi asal usulan.
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0009_chat_titles"
down_revision = "0008_chat_threads"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "chat_threads",
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("thread_id", sa.String(36), primary_key=True),
        sa.Column("title", sa.String(80), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute("GRANT SELECT, INSERT, UPDATE ON chat_threads TO repasok_api")
    op.alter_column("agent_batches", "instruction", type_=sa.String(500), existing_nullable=False)


def downgrade() -> None:
    op.alter_column(
        "agent_batches",
        "instruction",
        type_=sa.String(128),
        existing_nullable=False,
        postgresql_using="left(instruction, 128)",
    )
    op.drop_table("chat_threads")
