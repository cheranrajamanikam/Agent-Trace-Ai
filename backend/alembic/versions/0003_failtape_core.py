"""FailTape core tables: tapes, reruns, failure families, reviews, tool contracts, stream tickets, jobs

Revision ID: 0003_failtape_core
Revises: 0002_release2_release3
Create Date: 2026-12-23
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_failtape_core"
down_revision: str | None = "0002_release2_release3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("workspaces") as batch_op:
        batch_op.add_column(
            sa.Column("retention_days", sa.Integer(), nullable=False, server_default="90")
        )

    op.create_table(
        "tapes",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("trace_id", sa.String(length=36), nullable=True),
        sa.Column("parent_tape_id", sa.String(length=36), nullable=True),
        sa.Column("fork_step_index", sa.Integer(), nullable=True),
        sa.Column("agent_name", sa.String(length=160), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("error_type", sa.String(length=160), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("input_data", sa.JSON(), nullable=True),
        sa.Column("output_data", sa.JSON(), nullable=True),
        sa.Column("steps_json", sa.JSON(), nullable=False),
        sa.Column("metadata_json", sa.JSON(), nullable=False),
        sa.Column("total_duration_ms", sa.Float(), nullable=False),
        sa.Column("total_tokens", sa.Integer(), nullable=False),
        sa.Column("total_cost_usd", sa.Float(), nullable=False),
        sa.Column("schema_version", sa.String(length=16), nullable=False),
        sa.Column("digest", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["trace_id"], ["traces.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_tapes_agent_name"), "tapes", ["agent_name"])
    op.create_index(op.f("ix_tapes_parent_tape_id"), "tapes", ["parent_tape_id"])
    op.create_index(op.f("ix_tapes_project_id"), "tapes", ["project_id"])
    op.create_index(op.f("ix_tapes_status"), "tapes", ["status"])
    op.create_index(op.f("ix_tapes_trace_id"), "tapes", ["trace_id"])
    op.create_index(op.f("ix_tapes_workspace_id"), "tapes", ["workspace_id"])
    op.create_index("ix_tapes_ws_created", "tapes", ["workspace_id", "created_at"])

    op.create_table(
        "tape_reruns",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("tape_id", sa.String(length=36), nullable=False),
        sa.Column("passed", sa.Boolean(), nullable=False),
        sa.Column("mismatch_step_index", sa.Integer(), nullable=True),
        sa.Column("error_type", sa.String(length=160), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("diff_json", sa.JSON(), nullable=False),
        sa.Column("steps_replayed", sa.Integer(), nullable=False),
        sa.Column("steps_live", sa.Integer(), nullable=False),
        sa.Column("fork_step_index", sa.Integer(), nullable=True),
        sa.Column("allow_live_after_fork", sa.Boolean(), nullable=False),
        sa.Column("duration_ms", sa.Float(), nullable=False),
        sa.Column("cost_usd", sa.Float(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["tape_id"], ["tapes.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_tape_reruns_tape_id"), "tape_reruns", ["tape_id"])
    op.create_index(op.f("ix_tape_reruns_workspace_id"), "tape_reruns", ["workspace_id"])

    op.create_table(
        "failure_families",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=True),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("error_type", sa.String(length=160), nullable=False),
        sa.Column("tool_name", sa.String(length=120), nullable=True),
        sa.Column("sample_message", sa.Text(), nullable=True),
        sa.Column("sample_trace_id", sa.String(length=36), nullable=True),
        sa.Column("occurrence_count", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("workspace_id", "fingerprint", name="uq_family_ws_fp"),
    )
    op.create_index(op.f("ix_failure_families_fingerprint"), "failure_families", ["fingerprint"])
    op.create_index(op.f("ix_failure_families_project_id"), "failure_families", ["project_id"])
    op.create_index(op.f("ix_failure_families_workspace_id"), "failure_families", ["workspace_id"])

    op.create_table(
        "review_items",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("trace_id", sa.String(length=36), nullable=False),
        sa.Column("tape_id", sa.String(length=36), nullable=True),
        sa.Column("regression_test_id", sa.String(length=36), nullable=True),
        sa.Column("label", sa.String(length=48), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("reviewer_email", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["trace_id"], ["traces.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_review_items_project_id"), "review_items", ["project_id"])
    op.create_index(op.f("ix_review_items_trace_id"), "review_items", ["trace_id"])
    op.create_index(op.f("ix_review_items_workspace_id"), "review_items", ["workspace_id"])

    op.create_table(
        "tool_contracts",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("tool_name", sa.String(length=120), nullable=False),
        sa.Column("input_schema_json", sa.JSON(), nullable=False),
        sa.Column("output_schema_json", sa.JSON(), nullable=False),
        sa.Column("violation_count", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "tool_name", name="uq_contract_proj_tool"),
    )
    op.create_index(op.f("ix_tool_contracts_project_id"), "tool_contracts", ["project_id"])
    op.create_index(op.f("ix_tool_contracts_workspace_id"), "tool_contracts", ["workspace_id"])

    op.create_table(
        "stream_tickets",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("ticket_hash", sa.String(length=128), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("ticket_hash"),
    )
    op.create_index(op.f("ix_stream_tickets_expires_at"), "stream_tickets", ["expires_at"])
    op.create_index(op.f("ix_stream_tickets_ticket_hash"), "stream_tickets", ["ticket_hash"])
    op.create_index(op.f("ix_stream_tickets_workspace_id"), "stream_tickets", ["workspace_id"])

    op.create_table(
        "background_jobs",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=True),
        sa.Column("job_type", sa.String(length=64), nullable=False),
        sa.Column("payload_json", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("result_json", sa.JSON(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("run_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_background_jobs_job_type"), "background_jobs", ["job_type"])
    op.create_index(op.f("ix_background_jobs_status"), "background_jobs", ["status"])
    op.create_index(op.f("ix_background_jobs_workspace_id"), "background_jobs", ["workspace_id"])
    op.create_index("ix_jobs_status_run_at", "background_jobs", ["status", "run_at"])


def downgrade() -> None:
    op.drop_table("background_jobs")
    op.drop_table("stream_tickets")
    op.drop_table("tool_contracts")
    op.drop_table("review_items")
    op.drop_table("failure_families")
    op.drop_table("tape_reruns")
    op.drop_table("tapes")
    with op.batch_alter_table("workspaces") as batch_op:
        batch_op.drop_column("retention_days")
