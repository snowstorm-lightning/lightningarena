"""Add problem visualization JSON fields.

Revision ID: 20260616_0013
Revises: 20260615_0012
Create Date: 2026-06-16
"""

import sqlalchemy as sa
from alembic import op

revision = "20260616_0013"
down_revision = "20260615_0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("problems", sa.Column("visualization_json", sa.Text(), nullable=True))
    op.add_column("problem_drafts", sa.Column("visualization_json", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("problem_drafts", "visualization_json")
    op.drop_column("problems", "visualization_json")
