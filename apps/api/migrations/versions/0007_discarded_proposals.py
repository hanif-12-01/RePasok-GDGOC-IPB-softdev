"""Draf yang dibuang admin gudang: status usulan `DISCARDED`.

Revision ID: 0007_discarded_proposals
Revises: 0006_google_accounts

Status sendiri, bukan `REJECTED`: penolakan toko membuat pasangan itu tidak diusulkan lagi,
sedangkan draf yang dibuang boleh disusun ulang oleh perintah berikutnya.
"""

from __future__ import annotations

from alembic import op

revision = "0007_discarded_proposals"
down_revision = "0006_google_accounts"
branch_labels = None
depends_on = None

_NAME = "ck_proposals_valid_proposal_state"
_OLD = "'DRAFT', 'PENDING', 'READY', 'COMMITTED', 'REJECTED', 'EXPIRED', 'STALE'"


def _replace(states: str) -> None:
    op.drop_constraint(op.f(_NAME), "proposals", type_="check")
    op.create_check_constraint(op.f(_NAME), "proposals", f"state IN ({states})")


def upgrade() -> None:
    _replace(f"{_OLD}, 'DISCARDED'")


def downgrade() -> None:
    # Versi lama tidak mengenal DISCARDED; draf yang dibuang menjadi usulan yang tidak berlaku.
    op.execute("UPDATE proposals SET state = 'STALE' WHERE state = 'DISCARDED'")
    _replace(_OLD)
