"""Change impact, drift and risk findings between two analysed commits (Step 11).

`AnalysisRun`: one comparison of two snapshots of the repository (base -> head) with its change impact (changed
files and functions, affected components and requirements). There is one run per (repository, base, head):
running the same pair again updates it in place.

`AnalysisFinding`: what a drift or risk rule found in a run (app/rules/). Rule-based, so `origin` is "rule".
A person can acknowledge or dismiss a finding with a note. The decision is kept by `fingerprint` (rule +
requirement + what it is about) and `evidence_hash` (the evidence's content): a later run that finds the same
thing with the same evidence keeps the decision; with different evidence the finding is open again and
`evidence_changed` is set.
"""

from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, JsonType

RUN_TRIGGERS = ("analyze", "manual")
SEVERITIES = ("low", "medium", "high")
FINDING_STATUSES = ("open", "acknowledged", "dismissed")
FINDING_CATEGORIES = (
    "requirement_drift",
    "code_drift",
    "test_gap",
    "broken_link",
    "dependency_change",
    "wide_impact",
    "critical_change",
    "traceability_gap",
)


class AnalysisRun(Base):
    __tablename__ = "analysis_runs"
    __table_args__ = (CheckConstraint(f"trigger IN {RUN_TRIGGERS}", name="trigger"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    repository_id: Mapped[int] = mapped_column(ForeignKey("repositories.id", ondelete="CASCADE"), index=True)
    # None for the first analysis: there is nothing to compare with yet
    base_snapshot_id: Mapped[int | None] = mapped_column(ForeignKey("repo_snapshots.id", ondelete="SET NULL"))
    head_snapshot_id: Mapped[int | None] = mapped_column(ForeignKey("repo_snapshots.id", ondelete="SET NULL"))
    base_sha: Mapped[str | None] = mapped_column(String(40))
    head_sha: Mapped[str] = mapped_column(String(40))
    trigger: Mapped[str] = mapped_column(String(10))
    # Change impact (app/rules/detect.py ImpactData as a dict)
    impact: Mapped[dict] = mapped_column(JsonType, default=dict, server_default="{}")
    # Counts by severity, category and status at the time of the run
    summary: Mapped[dict] = mapped_column(JsonType, default=dict, server_default="{}")
    notices: Mapped[list[str]] = mapped_column(JsonType, default=list, server_default="[]")
    # The rule settings the run used
    settings: Mapped[dict] = mapped_column(JsonType, default=dict, server_default="{}")
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    findings: Mapped[list["AnalysisFinding"]] = relationship(
        back_populates="run", cascade="all, delete-orphan", passive_deletes=True, order_by="AnalysisFinding.id"
    )


class AnalysisFinding(Base):
    __tablename__ = "analysis_findings"
    __table_args__ = (
        UniqueConstraint("run_id", "fingerprint"),
        CheckConstraint(f"category IN {FINDING_CATEGORIES}", name="category"),
        CheckConstraint(f"severity IN {SEVERITIES}", name="severity"),
        CheckConstraint(f"status IN {FINDING_STATUSES}", name="status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    requirement_id: Mapped[int | None] = mapped_column(
        ForeignKey("requirements.id", ondelete="CASCADE"), index=True
    )
    category: Mapped[str] = mapped_column(String(30))
    # The drift or risk rule that made the finding (app/rules/)
    rule: Mapped[str] = mapped_column(String(40))
    severity: Mapped[str] = mapped_column(String(10))
    # Risk rules that set the severity: ["untested_change", ...]
    risk_rules: Mapped[list[str]] = mapped_column(JsonType, default=list, server_default="[]")
    title: Mapped[str] = mapped_column(Text)
    message: Mapped[str] = mapped_column(Text)
    recommended_check: Mapped[str] = mapped_column(Text)
    # {requirement, base_sha, head_sha, commits, files, functions, tests, links, affected, ...} (app/rules/drift.py)
    evidence: Mapped[dict] = mapped_column(JsonType, default=dict, server_default="{}")
    origin: Mapped[str] = mapped_column(String(10), default="rule", server_default="rule")
    fingerprint: Mapped[str] = mapped_column(String(64), index=True)
    evidence_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(20), default="open", server_default="open")
    note: Mapped[str | None] = mapped_column(Text)
    # Open again because the evidence changed after a person acknowledged or dismissed it
    evidence_changed: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    decided_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    run: Mapped[AnalysisRun] = relationship(back_populates="findings")
    decided_by: Mapped["User | None"] = relationship()  # noqa: F821
