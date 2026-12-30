"""Masuk dengan Google: tabel `google_accounts`.

Revision ID: 0006_google_accounts
Revises: 0005_agent_batches

Pendaftar Gmail menunggu persetujuan admin gudang, yang menautkannya ke akun toko yang sudah
ada. Role `repasok_api` tetap tidak bisa membuat atau mengubah akun (`users`, `memberships`).
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0006_google_accounts"
down_revision = "0005_agent_batches"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "google_accounts",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("google_sub", sa.String(255), nullable=False),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("full_name", sa.String(128), nullable=True),
        sa.Column("distributor_id", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("store_id", sa.String(64), nullable=True),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decided_by", sa.String(64), nullable=True),
        sa.UniqueConstraint("google_sub", name="uq_google_accounts_google_sub"),
        sa.CheckConstraint("status IN ('PENDING', 'APPROVED', 'REJECTED')", name="valid_status"),
        sa.CheckConstraint(
            "status <> 'APPROVED' OR (user_id IS NOT NULL AND store_id IS NOT NULL)",
            name="approved_has_store",
        ),
    )
    op.create_index("ix_google_accounts_distributor_id", "google_accounts", ["distributor_id"])
    op.execute("GRANT SELECT, INSERT, UPDATE ON google_accounts TO repasok_api")


def downgrade() -> None:
    op.drop_table("google_accounts")
