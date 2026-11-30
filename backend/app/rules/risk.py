"""Risk rules (Step 11, FR-16): how serious a finding is, and a few findings of their own. Plain code (rule 4).

Every finding starts at **low**. The severity rules below can only raise it; each finding keeps the ids of the
rules that matched (`risk_rules`), so people can see why it is medium or high. The finding rules add findings
the drift rules do not make.

| Rule                 | Kind     | Effect                                                                         |
|----------------------|----------|--------------------------------------------------------------------------------|
| untested_change      | severity | high: an approved requirement has linked code but no linked test, and its code changed |
| critical_path        | both     | high: the finding touches a critical path (settings); a critical_change finding for each changed critical file |
| wide_impact          | both     | medium: the finding's changed files affect at least `wide_impact_threshold` components; one wide_impact finding when the whole change does |
| approved_requirement | severity | medium: a drift finding about a requirement that is approved now |
| dependency_change    | finding  | medium: a dependency file changed (requirements*.txt, pyproject.toml, setup.py, ...) |
| unlinked_change      | finding  | low: a changed code file (with functions or classes) no live link points at: possible traceability gap |

Settings (per project, `repositories.rule_settings`, edited on the Analysis page): rules that are off,
`impact_depth` (how many import steps count as affected, default 2), `wide_impact_threshold` (default 5) and
`critical_paths` (glob patterns such as `app/payments/*`; a pattern ending in / means the whole folder).
The drift rules (app/rules/drift.py) can be turned off the same way.
"""

import re
from dataclasses import dataclass, field
from fnmatch import fnmatch
from pathlib import PurePosixPath

from app.code.diff import FileState, SnapshotDiff
from app.code.imports import DEFAULT_DEPTH
from app.rules.drift import DRIFT_RULES
from app.rules.findings import FindingDraft


@dataclass(frozen=True)
class RuleInfo:
    id: str
    kind: str  # drift | severity | finding | both
    label: str
    description: str
    severity: str | None = None  # what the rule raises to, or its findings' severity


RISK_RULES: dict[str, RuleInfo] = {
    r.id: r
    for r in (
        RuleInfo(
            "untested_change",
            "severity",
            "Untested code change",
            "An approved requirement has linked code but no linked test, and its code changed.",
            "high",
        ),
        RuleInfo(
            "critical_path",
            "both",
            "Critical path",
            "A changed file matches a critical path from the settings.",
            "high",
        ),
        RuleInfo(
            "wide_impact",
            "both",
            "Wide impact",
            "The change affects at least the set number of components through imports.",
            "medium",
        ),
        RuleInfo(
            "approved_requirement",
            "severity",
            "Approved requirement",
            "A drift finding concerns a requirement that is approved now.",
            "medium",
        ),
        RuleInfo(
            "dependency_change",
            "finding",
            "Dependency change",
            "A dependency file changed (requirements*.txt, pyproject.toml, setup.py, Pipfile, lock files).",
            "medium",
        ),
        RuleInfo(
            "unlinked_change",
            "finding",
            "Unlinked change",
            "A changed code file has no live link to a requirement (possible traceability gap).",
            "low",
        ),
    )
}

ALL_RULES: dict[str, RuleInfo] = {
    **{rid: RuleInfo(rid, "drift", label, label + ".", "low") for rid, label in DRIFT_RULES.items()},
    **RISK_RULES,
}

DRIFT_CATEGORIES = ("requirement_drift", "code_drift", "test_gap", "broken_link")

DEPENDENCY_NAMES = {
    "pyproject.toml",
    "setup.py",
    "setup.cfg",
    "pipfile",
    "pipfile.lock",
    "poetry.lock",
    "uv.lock",
    "environment.yml",
    "environment.yaml",
}
_REQUIREMENTS_TXT = re.compile(r"^requirements[\w.-]*\.(txt|in)$", re.IGNORECASE)

MAX_LISTED = 20


@dataclass
class RuleSettings:
    disabled: list[str] = field(default_factory=list)
    impact_depth: int = DEFAULT_DEPTH
    wide_impact_threshold: int = 5
    critical_paths: list[str] = field(default_factory=list)

    def enabled(self, rule_id: str) -> bool:
        return rule_id not in self.disabled

    @classmethod
    def from_dict(cls, raw: dict | None) -> "RuleSettings":
        """Stored settings; unknown rules and bad values fall back to the defaults."""
        raw = raw or {}
        default = cls()

        def number(name: str, low: int, high: int) -> int:
            value = raw.get(name)
            return value if isinstance(value, int) and low <= value <= high else getattr(default, name)

        return cls(
            disabled=[r for r in raw.get("disabled") or [] if r in ALL_RULES],
            impact_depth=number("impact_depth", 1, 5),
            wide_impact_threshold=number("wide_impact_threshold", 1, 1000),
            critical_paths=[p.strip() for p in raw.get("critical_paths") or [] if isinstance(p, str) and p.strip()],
        )

    def to_dict(self) -> dict:
        return {
            "disabled": sorted(set(self.disabled)),
            "impact_depth": self.impact_depth,
            "wide_impact_threshold": self.wide_impact_threshold,
            "critical_paths": list(self.critical_paths),
        }


def is_dependency_file(path: str) -> bool:
    p = PurePosixPath(path)
    name = p.name.lower()
    if name in DEPENDENCY_NAMES or _REQUIREMENTS_TXT.match(p.name):
        return True
    return "requirements" in p.parts[:-1] and p.suffix in (".txt", ".in")


def is_critical(path: str, patterns: list[str]) -> bool:
    for pattern in patterns:
        if pattern.endswith("/"):
            if path.startswith(pattern) or path.startswith(pattern.lstrip("/")):
                return True
        elif fnmatch(path, pattern) or fnmatch(path, pattern.lstrip("/")):
            return True
    return False


@dataclass
class RiskContext:
    base_sha: str | None
    head_sha: str
    diff: SnapshotDiff
    head_files: dict[str, FileState]
    # changed path -> paths of the components it affects (import graph, up to impact_depth)
    affected_by: dict[str, set[str]]
    # Every affected component of the whole change
    affected_all: list[dict]
    # Paths some live link of any requirement points at
    linked_paths: set[str]
    commits: dict[str, list[str]] = field(default_factory=dict)


def _affected_count(ctx: RiskContext, paths: list[str]) -> int:
    found: set[str] = set()
    for p in paths:
        found |= ctx.affected_by.get(p, set())
    return len(found)


def apply_severity(drafts: list[FindingDraft], ctx: RiskContext, settings: RuleSettings) -> None:
    """Raise each finding's severity by the severity rules that are on."""
    for d in drafts:
        if d.category in DRIFT_CATEGORIES and settings.enabled("approved_requirement") and d.approved:
            d.raise_to("medium", "approved_requirement")
        if (
            settings.enabled("untested_change")
            and d.category in ("test_gap", "code_drift")
            and d.approved
            and d.has_code_links
            and not d.has_test_links
        ):
            d.raise_to("high", "untested_change")
        if settings.enabled("wide_impact") and _affected_count(ctx, d.paths) >= settings.wide_impact_threshold:
            d.raise_to("medium", "wide_impact")
        if settings.enabled("critical_path") and any(is_critical(p, settings.critical_paths) for p in d.paths):
            d.raise_to("high", "critical_path")


def _short(sha: str | None) -> str:
    return (sha or "")[:7]


def _window(ctx: RiskContext) -> str:
    return f"between {_short(ctx.base_sha)} and {_short(ctx.head_sha)}"


def _evidence(ctx: RiskContext, **extra) -> dict:
    return {"requirement": None, "base_sha": ctx.base_sha, "head_sha": ctx.head_sha} | extra


def risk_findings(ctx: RiskContext, settings: RuleSettings) -> list[FindingDraft]:
    """The findings the risk rules make on their own (no requirement)."""
    if ctx.base_sha is None:
        return []
    drafts: list[FindingDraft] = []
    changed = [f for f in ctx.diff.files if f.content_changed or f.change == "deleted"]

    if settings.enabled("dependency_change"):
        for f in changed:
            if not is_dependency_file(f.path):
                continue
            drafts.append(
                FindingDraft(
                    category="dependency_change",
                    rule="dependency_change",
                    subject=f.path,
                    severity="medium",
                    risk_rules=["dependency_change"],
                    title=f"Dependency file {f.path} changed",
                    message=f"{f.path} was {f.change} {_window(ctx)}. A changed dependency can change behaviour "
                    "that no linked code shows.",
                    recommended_check=f"Review the dependency changes in {f.path} and run the full test suite.",
                    evidence=_evidence(ctx, files=[f.as_dict()], commits=ctx.commits.get(f.path, [])),
                    evidence_key=["dependency_change", f.path, f.change, f.content_hash],
                    paths=[f.path],
                )
            )

    if settings.enabled("critical_path") and settings.critical_paths:
        for f in changed:
            if not is_critical(f.path, settings.critical_paths):
                continue
            drafts.append(
                FindingDraft(
                    category="critical_change",
                    rule="critical_path",
                    subject=f.path,
                    severity="high",
                    risk_rules=["critical_path"],
                    title=f"Critical file {f.path} changed",
                    message=f"{f.path} matches a critical path in the settings and was {f.change} {_window(ctx)}.",
                    recommended_check=f"Have someone review the change to {f.path} and its tests before release.",
                    evidence=_evidence(
                        ctx,
                        files=[f.as_dict()],
                        functions=[fn.as_dict() for fn in ctx.diff.functions_in(f.path)][:MAX_LISTED],
                        commits=ctx.commits.get(f.path, []),
                    ),
                    evidence_key=["critical_change", f.path, f.change, f.content_hash],
                    paths=[f.path],
                )
            )

    if settings.enabled("wide_impact") and len(ctx.affected_all) >= settings.wide_impact_threshold:
        sources = sorted({a["source"] for a in ctx.affected_all})
        drafts.append(
            FindingDraft(
                category="wide_impact",
                rule="wide_impact",
                subject="change",
                severity="medium",
                risk_rules=["wide_impact"],
                title=f"The change may affect {len(ctx.affected_all)} components",
                message=(
                    f"Changes to {len(sources)} module(s) {_window(ctx)} reach {len(ctx.affected_all)} other "
                    f"modules through imports (up to {settings.impact_depth} steps; threshold "
                    f"{settings.wide_impact_threshold})."
                ),
                recommended_check="Run the tests of the affected modules, not only those of the changed files.",
                evidence=_evidence(
                    ctx,
                    files=[{"path": p, "change": "source"} for p in sources][:MAX_LISTED],
                    affected=ctx.affected_all[:MAX_LISTED],
                    affected_count=len(ctx.affected_all),
                ),
                evidence_key=[
                    "wide_impact",
                    sorted((p, ctx.head_files[p].content_hash if p in ctx.head_files else None) for p in sources),
                ],
                paths=sources,
            )
        )

    if settings.enabled("unlinked_change"):
        for f in changed:
            if f.kind != "code" or f.change == "deleted" or f.path in ctx.linked_paths:
                continue
            if f.old_path and f.old_path in ctx.linked_paths:
                continue
            head = ctx.head_files.get(f.path)
            if head is None or not head.symbols:
                continue
            drafts.append(
                FindingDraft(
                    category="traceability_gap",
                    rule="unlinked_change",
                    subject=f.path,
                    severity="low",
                    risk_rules=["unlinked_change"],
                    title=f"{f.path} changed but is not linked to a requirement: possible traceability gap",
                    message=f"{f.path} was {f.change} {_window(ctx)}, and no requirement links to it yet.",
                    recommended_check=(
                        f"Check whether {f.path} belongs to an approved requirement and link it on the "
                        "Traceability page, or note why it needs no link."
                    ),
                    evidence=_evidence(
                        ctx,
                        files=[f.as_dict()],
                        functions=[fn.as_dict() for fn in ctx.diff.functions_in(f.path)][:MAX_LISTED],
                        commits=ctx.commits.get(f.path, []),
                    ),
                    evidence_key=["unlinked_change", f.path, f.content_hash],
                    paths=[f.path],
                )
            )
    return drafts
