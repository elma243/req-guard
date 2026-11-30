"""change impact, drift and risk findings

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-11-30 12:00:00.000000

Step 11: file content hashes and imports on repo_files, the parser version on repo_snapshots, per-project rule
settings on repositories, and two new tables: analysis_runs (one comparison of two snapshots with its change
impact) and analysis_findings (drift and risk findings a person can acknowledge or dismiss). Rule 12: both new
tables get row level security (PostgreSQL only).
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "c3d4e5f6a7b8"
down_revision: Union[str, Sequence[str], None] = "b2c3d4e5f6a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("analysis_runs", "analysis_findings")

JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def _fk(table: str, column: str, target: str, ondelete: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column], [f"{target}.id"], name=op.f(f"fk_{table}_{column}_{target}"), ondelete=ondelete
    )


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    ]


def upgrade() -> None:
    with op.batch_alter_table("repo_files") as batch:
        batch.add_column(sa.Column("content_hash", sa.String(length=40), nullable=True))
        batch.add_column(sa.Column("imports", JSON, server_default="[]", nullable=False))
    with op.batch_alter_table("repo_snapshots") as batch:
        batch.add_column(sa.Column("parser_version", sa.Integer(), server_default="1", nullable=False))
    with op.batch_alter_table("repositories") as batch:
        batch.add_column(sa.Column("rule_settings", JSON, nullable=True))

    t = "analysis_runs"
    op.create_table(
        t,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("repository_id", sa.Integer(), nullable=False),
        sa.Column("base_snapshot_id", sa.Integer(), nullable=True),
        sa.Column("head_snapshot_id", sa.Integer(), nullable=True),
        sa.Column("base_sha", sa.String(length=40), nullable=True),
        sa.Column("head_sha", sa.String(length=40), nullable=False),
        sa.Column("trigger", sa.String(length=10), nullable=False),
        sa.Column("impact", JSON, server_default="{}", nullable=False),
        sa.Column("summary", JSON, server_default="{}", nullable=False),
        sa.Column("notices", JSON, server_default="[]", nullable=False),
        sa.Column("settings", JSON, server_default="{}", nullable=False),
        sa.Column("created_by_id", sa.Integer(), nullable=True),
        *_timestamps(),
        sa.CheckConstraint("trigger IN ('analyze', 'manual')", name=op.f(f"ck_{t}_trigger")),
        _fk(t, "project_id", "projects", "CASCADE"),
        _fk(t, "repository_id", "repositories", "CASCADE"),
        _fk(t, "base_snapshot_id", "repo_snapshots", "SET NULL"),
        _fk(t, "head_snapshot_id", "repo_snapshots", "SET NULL"),
        _fk(t, "created_by_id", "users", "SET NULL"),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
    )
    op.create_index(op.f(f"ix_{t}_project_id"), t, ["project_id"])
    op.create_index(op.f(f"ix_{t}_repository_id"), t, ["repository_id"])

    t = "analysis_findings"
    op.create_table(
        t,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("run_id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("requirement_id", sa.Integer(), nullable=True),
        sa.Column("category", sa.String(length=30), nullable=False),
        sa.Column("rule", sa.String(length=40), nullable=False),
        sa.Column("severity", sa.String(length=10), nullable=False),
        sa.Column("risk_rules", JSON, server_default="[]", nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("recommended_check", sa.Text(), nullable=False),
        sa.Column("evidence", JSON, server_default="{}", nullable=False),
        sa.Column("origin", sa.String(length=10), server_default="rule", nullable=False),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("evidence_hash", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="open", nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("evidence_changed", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("decided_by_id", sa.Integer(), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        sa.CheckConstraint(
            "category IN ('requirement_drift', 'code_drift', 'test_gap', 'broken_link', 'dependency_change', "
            "'wide_impact', 'critical_change', 'traceability_gap')",
            name=op.f(f"ck_{t}_category"),
        ),
        sa.CheckConstraint("severity IN ('low', 'medium', 'high')", name=op.f(f"ck_{t}_severity")),
        sa.CheckConstraint("status IN ('open', 'acknowledged', 'dismissed')", name=op.f(f"ck_{t}_status")),
        _fk(t, "run_id", "analysis_runs", "CASCADE"),
        _fk(t, "project_id", "projects", "CASCADE"),
        _fk(t, "requirement_id", "requirements", "CASCADE"),
        _fk(t, "decided_by_id", "users", "SET NULL"),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("run_id", "fingerprint", name=op.f(f"uq_{t}_run_id_fingerprint")),
    )
    op.create_index(op.f(f"ix_{t}_run_id"), t, ["run_id"])
    op.create_index(op.f(f"ix_{t}_project_id"), t, ["project_id"])
    op.create_index(op.f(f"ix_{t}_requirement_id"), t, ["requirement_id"])
    op.create_index(op.f(f"ix_{t}_fingerprint"), t, ["fingerprint"])

    if op.get_bind().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    with op.batch_alter_table("repositories") as batch:
        batch.drop_column("rule_settings")
    with op.batch_alter_table("repo_snapshots") as batch:
        batch.drop_column("parser_version")
    with op.batch_alter_table("repo_files") as batch:
        batch.drop_column("imports")
        batch.drop_column("content_hash")
