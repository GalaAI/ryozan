"""Keep uploads in the studio's own database when no object storage is connected.

A new install has no Cloudflare R2 bucket, so every photo, waiver ID and signature upload failed. Those
files now go to this table, and app.services.storage serves them from /files/. Installs with R2 set up
never write here.

Revision ID: 20261228_stored_files
Revises: 20261110_scroll_pdf_pending
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261228_stored_files"
down_revision: str | None = "20261110_scroll_pdf_pending"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "ryozan_stored_files"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("key", sa.String(512), primary_key=True, nullable=False),
        sa.Column("mime_type", sa.String(127), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table(TABLE)
