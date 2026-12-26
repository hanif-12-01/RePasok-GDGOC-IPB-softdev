"""Satu perintah distributor untuk banyak pesanan: tabel `agent_batches`.

Revision ID: 0005_agent_batches
Revises: 0004_api_role

Sebuah perintah dipecah agen koordinator menjadi beberapa baris `agent_jobs` (`batch_id`,
`batch_seq`). Karena koordinator berjalan di pekerja, role `repasok_worker` mendapat hak
INSERT pada `agent_jobs`; hak tulisnya pada `orders` dan `slots` tetap tidak ada.
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005_agent_batches"
down_revision = "0004_api_role"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "agent_batches",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("distributor_id", sa.String(64), nullable=False),
        sa.Column("instruction", sa.String(128), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("result_code", sa.String(64), nullable=True),
        sa.Column("attempts", sa.Integer, nullable=False, server_default=sa.text("0")),
        sa.Column("lease_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("trace_id", sa.String(64), nullable=False),
        # Batasan yang dipahami, hasil pindaian (tanpa angka stok), dan pesanan yang dijadwalkan.
        sa.Column("plan", postgresql.JSONB, nullable=True),
        # Jejak alat koordinator.
        sa.Column("steps", postgresql.JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_agent_batches_distributor_id", "agent_batches", ["distributor_id"])
    op.add_column("agent_jobs", sa.Column("batch_id", sa.String(64), nullable=True))
    op.add_column("agent_jobs", sa.Column("batch_seq", sa.Integer, nullable=True))
    op.create_foreign_key(
        "fk_agent_jobs_batch_id_agent_batches", "agent_jobs", "agent_batches", ["batch_id"], ["id"]
    )
    op.create_index("ix_agent_jobs_batch_id", "agent_jobs", ["batch_id"])

    op.execute("GRANT SELECT, INSERT, UPDATE ON agent_batches TO repasok_api")
    op.execute(
        "GRANT SELECT, UPDATE (status, result_code, attempts, lease_until, plan, steps) "
        "ON agent_batches TO repasok_worker"
    )
    op.execute("GRANT INSERT ON agent_jobs TO repasok_worker")


def downgrade() -> None:
    op.execute("REVOKE INSERT ON agent_jobs FROM repasok_worker")
    op.drop_index("ix_agent_jobs_batch_id", table_name="agent_jobs")
    op.drop_constraint("fk_agent_jobs_batch_id_agent_batches", "agent_jobs", type_="foreignkey")
    op.drop_column("agent_jobs", "batch_seq")
    op.drop_column("agent_jobs", "batch_id")
    op.drop_table("agent_batches")
