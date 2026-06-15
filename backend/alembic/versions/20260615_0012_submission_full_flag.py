"""Track full submissions separately from public runs."""

import sqlalchemy as sa
from alembic import op

revision = "20260615_0012"
down_revision = "20260608_0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "submissions",
        sa.Column("is_full_submission", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.alter_column("submissions", "is_full_submission", server_default=None)


def downgrade() -> None:
    op.drop_column("submissions", "is_full_submission")
