"""Schemas for change impact, drift and risk findings (Step 11)."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.common import UtcDatetime
from app.schemas.trace import RepoOut

Severity = Literal["low", "medium", "high"]
FindingStatus = Literal["open", "acknowledged", "dismissed"]
FindingCategory = Literal[
    "requirement_drift",
    "code_drift",
    "test_gap",
    "broken_link",
    "dependency_change",
    "wide_impact",
    "critical_change",
    "traceability_gap",
]
RuleId = Literal[
    "requirement_drift",
    "code_drift",
    "test_gap",
    "broken_link",
    "untested_change",
    "critical_path",
    "wide_impact",
    "approved_requirement",
    "dependency_change",
    "unlinked_change",
]
Sha = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9a-f]{40}$")]


# ---------- evidence ----------


class EvidenceRequirement(BaseModel):
    id: int
    code: str
    version: int
    statement: str


class EvidenceFile(BaseModel):
    path: str
    change: str  # added | modified | deleted | renamed | unchanged | missing | source
    kind: str | None = None
    old_path: str | None = None
    content_changed: bool | None = None


class EvidenceFunction(BaseModel):
    path: str
    qualname: str
    kind: str
    change: str
    old_qualname: str | None = None
    old_path: str | None = None
    line: int | None = None


class EvidenceLink(BaseModel):
    id: int
    target_type: str
    key: str


class EvidenceTest(BaseModel):
    key: str
    changed: bool


class AffectedOut(BaseModel):
    path: str
    module: str
    kind: str
    depth: int
    via: str
    source: str


class Evidence(BaseModel):
    requirement: EvidenceRequirement | None = None
    base_sha: str | None = None
    head_sha: str | None = None
    files: list[EvidenceFile] = Field(default_factory=list)
    functions: list[EvidenceFunction] = Field(default_factory=list)
    commits: list[str] = Field(default_factory=list)
    links: list[EvidenceLink] = Field(default_factory=list)
    tests: list[EvidenceTest] = Field(default_factory=list)
    affected: list[AffectedOut] = Field(default_factory=list)
    affected_count: int | None = None
    renamed_to: str | None = None
    requirement_changed_at: str | None = None
    code_last_changed_at: str | None = None


class FindingOut(BaseModel):
    id: int
    run_id: int
    category: FindingCategory
    rule: str
    severity: Severity
    risk_rules: list[str]
    title: str
    message: str
    recommended_check: str
    requirement_id: int | None
    evidence: Evidence
    origin: str
    status: FindingStatus
    note: str | None
    evidence_changed: bool
    decided_by: str | None
    decided_at: UtcDatetime | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


# ---------- impact and runs ----------


class ImpactRequirement(BaseModel):
    id: int
    code: str
    direct: bool
    paths: list[str]


class ImpactOut(BaseModel):
    depth: int = 2
    files: list[EvidenceFile] = Field(default_factory=list)
    functions: list[EvidenceFunction] = Field(default_factory=list)
    affected: list[AffectedOut] = Field(default_factory=list)
    requirements: list[ImpactRequirement] = Field(default_factory=list)
    dependency_files: list[str] = Field(default_factory=list)
    counts: dict[str, int] = Field(default_factory=dict)


class RunOut(BaseModel):
    id: int
    base_sha: str | None
    head_sha: str
    base_title: str | None
    head_title: str | None
    trigger: Literal["analyze", "manual"]
    created_at: UtcDatetime
    updated_at: UtcDatetime
    repo_url: str
    impact: ImpactOut
    summary: dict
    notices: list[str]
    findings: list[FindingOut]


class SnapshotRef(BaseModel):
    sha: str
    title: str | None
    committed_at: UtcDatetime | None
    analyzed_at: UtcDatetime
    # Made by the current parser (has hashes); an older one is read again from GitHub when compared
    current_parser: bool
    is_head: bool


# ---------- settings ----------


class RuleOut(BaseModel):
    id: RuleId
    kind: Literal["drift", "severity", "finding", "both"]
    label: str
    description: str
    severity: Severity | None


class AnalysisSettingsIn(BaseModel):
    disabled: list[RuleId] = Field(default_factory=list, max_length=20)
    impact_depth: int = Field(default=2, ge=1, le=5)
    wide_impact_threshold: int = Field(default=5, ge=1, le=1000)
    critical_paths: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]] = (
        Field(default_factory=list, max_length=30)
    )


class AnalysisSettingsOut(AnalysisSettingsIn):
    rules: list[RuleOut]


class AnalysisOverview(BaseModel):
    repo: RepoOut | None
    snapshots: list[SnapshotRef]
    run: RunOut | None
    settings: AnalysisSettingsOut


class RunRequest(BaseModel):
    """Both default: the default base (previous analysis) and the analysed head."""

    base_sha: Sha | None = None
    head_sha: Sha | None = None


class DecisionIn(BaseModel):
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None
