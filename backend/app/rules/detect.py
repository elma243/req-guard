"""Change detection between two analysed snapshots (Step 11): impact, drift and risk findings, stored as a run.

`run_detection()` uses only what is stored (snapshots, commits, trace links, requirements), so it makes no GitHub
request; app/code/analyze.py reads an older snapshot again first when it lacks hashes (parser version 1).

1. Diff of the two snapshots (app/code/diff.py) and the components the change affects (app/code/imports.py).
2. Requirements with live links -> drift rules (drift.py); risk findings and severities (risk.py).
3. The run for (base, head) is made or updated in place. Each finding keeps a person's earlier decision on the same
   fingerprint when the evidence is the same; with other evidence it is open again (`evidence_changed`).

Which comparison is the default: when the head moved, the previous head against the new one; when it did not, the
current run's base again (so re-running sees requirement edits); else the newest other snapshot.
"""

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.code.diff import FileState, SnapshotDiff, diff_snapshots
from app.code.imports import affected, build_graph, reverse
from app.code.parser import PARSER_VERSION
from app.models import (
    AnalysisFinding,
    AnalysisRun,
    RepoCommit,
    RepoSnapshot,
    Repository,
    Requirement,
    TraceLink,
)
from app.rules.drift import LinkFact, RequirementFacts, Window, detect_drift
from app.rules.findings import SEVERITY_ORDER, FindingDraft
from app.rules.risk import RiskContext, RuleSettings, apply_severity, is_dependency_file, risk_findings

FILE_TARGETS = ("file", "test_file", "test_function")
CLOSED_STATUSES = ("rejected", "merged")


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=UTC)


# ---------- snapshots and runs ----------


def snapshot_by_sha(db: Session, repo: Repository, sha: str) -> RepoSnapshot | None:
    return db.scalar(
        select(RepoSnapshot)
        .where(RepoSnapshot.repository_id == repo.id, RepoSnapshot.commit_sha == sha)
        .options(selectinload(RepoSnapshot.files))
    )


def list_snapshots(db: Session, repo: Repository) -> list[RepoSnapshot]:
    """Analysed snapshots, newest first."""
    return list(
        db.scalars(
            select(RepoSnapshot)
            .where(RepoSnapshot.repository_id == repo.id)
            .order_by(RepoSnapshot.created_at.desc(), RepoSnapshot.id.desc())
        )
    )


def is_outdated(snapshot: RepoSnapshot | None) -> bool:
    return snapshot is not None and snapshot.parser_version < PARSER_VERSION


def find_run(db: Session, repo: Repository, base_sha: str | None, head_sha: str) -> AnalysisRun | None:
    base_match = AnalysisRun.base_sha.is_(None) if base_sha is None else AnalysisRun.base_sha == base_sha
    return db.scalar(
        select(AnalysisRun)
        .where(AnalysisRun.repository_id == repo.id, AnalysisRun.head_sha == head_sha, base_match)
        .options(selectinload(AnalysisRun.findings))
    )


def current_run(db: Session, repo: Repository | None) -> AnalysisRun | None:
    """The newest run whose head is the repository's analysed head (else the newest run)."""
    if repo is None:
        return None
    query = select(AnalysisRun).where(AnalysisRun.repository_id == repo.id)
    order = (AnalysisRun.updated_at.desc(), AnalysisRun.id.desc())
    run = None
    if repo.head_sha:
        run = db.scalar(query.where(AnalysisRun.head_sha == repo.head_sha).order_by(*order).limit(1))
    return run or db.scalar(query.order_by(*order).limit(1))


def default_base(
    db: Session, repo: Repository, head: RepoSnapshot, previous_head: str | None = None
) -> RepoSnapshot | None:
    if previous_head and previous_head != head.commit_sha:
        base = snapshot_by_sha(db, repo, previous_head)
        if base is not None:
            return base
    run = current_run(db, repo)
    if run is not None and run.head_sha == head.commit_sha and run.base_sha:
        base = snapshot_by_sha(db, repo, run.base_sha)
        if base is not None:
            return base
    # The newest snapshot analysed before the head
    older = [s for s in list_snapshots(db, repo) if s.id != head.id and s.id < head.id]
    return snapshot_by_sha(db, repo, older[0].commit_sha) if older else None


# ---------- facts for the rules ----------


def file_states(snapshot: RepoSnapshot | None) -> list[FileState]:
    if snapshot is None:
        return []
    return [
        FileState(f.path, f.kind, f.content_hash, tuple(f.symbols or ()), tuple(f.imports or ()))
        for f in snapshot.files
    ]


def requirement_facts(db: Session, project_id: int, repo: Repository) -> list[RequirementFacts]:
    """Open requirements that have live links to files or tests."""
    links = db.scalars(
        select(TraceLink).where(TraceLink.repository_id == repo.id, TraceLink.target_type.in_(FILE_TARGETS))
    ).all()
    by_requirement: dict[int, list[LinkFact]] = {}
    for link in links:
        if link.live:
            by_requirement.setdefault(link.requirement_id, []).append(
                LinkFact(link.id, link.target_type, link.target_key)
            )
    if not by_requirement:
        return []
    requirements = db.scalars(
        select(Requirement)
        .where(Requirement.project_id == project_id, Requirement.id.in_(by_requirement))
        .order_by(Requirement.number)
        .options(selectinload(Requirement.versions), selectinload(Requirement.approvals))
    ).all()
    facts = []
    for r in requirements:
        if r.status in CLOSED_STATUSES:
            continue
        approval = r.approval
        facts.append(
            RequirementFacts(
                id=r.id,
                code=r.code,
                statement=r.current.statement,
                version=r.current.version,
                version_created_at=r.current.created_at,
                approved=approval is not None,
                approved_at=approval.approved_at if approval else None,
                links=sorted(by_requirement[r.id], key=lambda link: (link.target_type, link.key)),
            )
        )
    return facts


def _commit_times(db: Session, repo: Repository, sha: str | None, snapshot: RepoSnapshot | None) -> datetime | None:
    if sha is None:
        return None
    when = db.scalar(select(RepoCommit.committed_at).where(RepoCommit.repository_id == repo.id, RepoCommit.sha == sha))
    return _aware(when) or _aware(snapshot.created_at if snapshot else None)


def _history(
    db: Session, repo: Repository, base_time: datetime | None, head_time: datetime | None
) -> tuple[dict[str, datetime], dict[str, list[str]]]:
    """(newest change per path up to the head, commits per path inside the window, newest first)."""
    commits = db.scalars(
        select(RepoCommit)
        .where(RepoCommit.repository_id == repo.id, RepoCommit.files_fetched.is_(True))
        .order_by(RepoCommit.committed_at.desc())
    ).all()
    last: dict[str, datetime] = {}
    inside: dict[str, list[str]] = {}
    for c in commits:
        when = _aware(c.committed_at)
        if when is None or (head_time is not None and when > head_time):
            continue
        in_window = base_time is not None and when > base_time
        for path in c.files or []:
            if path not in last or when > last[path]:
                last[path] = when
            if in_window:
                inside.setdefault(path, []).append(c.sha)
    return last, inside


def _impact(
    diff: SnapshotDiff,
    base_states: list[FileState],
    head_states: list[FileState],
    depth: int,
) -> tuple[list[dict], dict[str, set[str]]]:
    """(affected components of the whole change, changed path -> the components it affects)."""
    head_py = {f.path: f for f in head_states if f.kind != "other"}
    importers = reverse(build_graph({path: list(f.imports) for path, f in head_py.items()}))
    # Who imported a deleted or renamed-away module: from the base snapshot, if those files still exist
    gone = [f.old_path or f.path for f in diff.files if f.change in ("deleted", "renamed") and f.is_python]
    if gone:
        base_importers = reverse(build_graph({f.path: list(f.imports) for f in base_states if f.kind != "other"}))
        for path in gone:
            importers.setdefault(path, set()).update(p for p in base_importers.get(path, ()) if p in head_py)
    # Changed modules: added, modified and deleted ones, and both names of a renamed one
    starts = sorted(
        {f.path for f in diff.files if f.is_python} | {f.old_path for f in diff.files if f.is_python and f.old_path}
    )
    kinds = {p: f.kind for p, f in head_py.items()}
    found = affected(importers, starts, depth)
    by_path = {p: {a.path for a in affected(importers, [p], depth)} for p in starts}
    # A renamed file is reported under its new path
    for f in diff.files:
        if f.change == "renamed" and f.old_path in by_path:
            by_path[f.path] = by_path.get(f.path, set()) | by_path[f.old_path]
    return [a.as_dict(kinds.get(a.path, "code")) for a in found], by_path


def _affected_requirements(facts: list[RequirementFacts], diff: SnapshotDiff, affected_paths: set[str]) -> list[dict]:
    changed = {f.path for f in diff.files} | {f.old_path for f in diff.files if f.old_path}
    out = []
    for r in facts:
        paths = sorted({link.path for link in r.links})
        direct = [p for p in paths if p in changed]
        indirect = [p for p in paths if p in affected_paths and p not in direct]
        if direct or indirect:
            out.append({"id": r.id, "code": r.code, "direct": bool(direct), "paths": direct or indirect})
    return out


# ---------- the run ----------


def _summary(findings: list[AnalysisFinding]) -> dict:
    shown = [f for f in findings if f.status != "dismissed"]
    return {
        "total": len(findings),
        "by_severity": {s: sum(1 for f in shown if f.severity == s) for s in SEVERITY_ORDER},
        "by_status": {s: sum(1 for f in findings if f.status == s) for s in ("open", "acknowledged", "dismissed")},
        "by_category": {c: sum(1 for f in shown if f.category == c) for c in sorted({f.category for f in shown})},
    }


def _previous_decision(db: Session, project_id: int, fingerprint: str, run_id: int | None) -> AnalysisFinding | None:
    """The newest decision (acknowledge, dismiss or reopen) on this fingerprint in another run."""
    query = select(AnalysisFinding).where(
        AnalysisFinding.project_id == project_id,
        AnalysisFinding.fingerprint == fingerprint,
        AnalysisFinding.decided_at.is_not(None),
    )
    if run_id is not None:
        query = query.where(AnalysisFinding.run_id != run_id)
    return db.scalar(query.order_by(AnalysisFinding.decided_at.desc(), AnalysisFinding.id.desc()).limit(1))


def _apply_draft(row: AnalysisFinding, d: FindingDraft) -> None:
    row.category, row.rule, row.severity, row.risk_rules = d.category, d.rule, d.severity, list(d.risk_rules)
    row.title, row.message, row.recommended_check = d.title, d.message, d.recommended_check
    row.requirement_id, row.evidence = d.requirement_id, d.evidence


def _store_findings(db: Session, project_id: int, run: AnalysisRun, drafts: list[FindingDraft]) -> None:
    existing = {f.fingerprint: f for f in run.findings}
    for d in drafts:
        fingerprint, evidence_hash = d.fingerprint, d.evidence_hash
        row = existing.pop(fingerprint, None)
        if row is not None:
            if row.evidence_hash != evidence_hash and row.status != "open":
                row.status, row.evidence_changed = "open", True
                row.decided_by_id, row.decided_at = None, None
            row.evidence_hash = evidence_hash
            _apply_draft(row, d)
            continue
        row = AnalysisFinding(project_id=project_id, fingerprint=fingerprint, evidence_hash=evidence_hash, origin="rule")
        _apply_draft(row, d)
        prior = _previous_decision(db, project_id, fingerprint, run.id)
        if prior is not None and prior.status != "open":
            if prior.evidence_hash == evidence_hash:
                row.status, row.note = prior.status, prior.note
                row.decided_by_id, row.decided_at = prior.decided_by_id, prior.decided_at
            else:
                row.status, row.note, row.evidence_changed = "open", prior.note, True
        run.findings.append(row)
    for stale in existing.values():
        run.findings.remove(stale)


def run_detection(
    db: Session,
    project_id: int,
    repo: Repository,
    base: RepoSnapshot | None,
    head: RepoSnapshot,
    trigger: str,
    user_id: int | None = None,
    extra_notices: list[str] | None = None,
) -> AnalysisRun:
    """Compare `base` with `head` (both current-parser snapshots) and store the run. The caller commits."""
    settings = RuleSettings.from_dict(repo.rule_settings)
    notices: list[str] = list(extra_notices or [])
    base_states = file_states(base)
    head_states = file_states(head)
    diff = diff_snapshots(base_states, head_states) if base is not None else SnapshotDiff()
    affected_all, affected_by = _impact(diff, base_states, head_states, settings.impact_depth)
    if base is None:
        notices.append(
            "This is the first analysed commit, so there is nothing to compare yet. Changes show after the next "
            "analysis; only links to missing files are checked now."
        )

    head_time = _commit_times(db, repo, head.commit_sha, head)
    base_time = _commit_times(db, repo, base.commit_sha if base else None, base)
    last_changed, window_commits = _history(db, repo, base_time, head_time)
    head_files = {s.path: s for s in head_states}
    window = Window(
        base_sha=base.commit_sha if base else None,
        head_sha=head.commit_sha,
        base_time=base_time,
        head_time=head_time,
        diff=diff,
        head_files=head_files,
        last_changed=last_changed,
        commits=window_commits,
    )
    facts = requirement_facts(db, project_id, repo)
    if not facts:
        notices.append("No requirement has live links to files or tests yet, so the drift rules had nothing to check.")
    drafts = detect_drift(facts, window, settings.enabled)

    linked_paths = {link.path for r in facts for link in r.links}
    ctx = RiskContext(
        base_sha=window.base_sha,
        head_sha=window.head_sha,
        diff=diff,
        head_files=head_files,
        affected_by=affected_by,
        affected_all=affected_all,
        linked_paths=linked_paths,
        commits=window_commits,
    )
    drafts += risk_findings(ctx, settings)
    apply_severity(drafts, ctx, settings)

    impact = {
        "depth": settings.impact_depth,
        "files": [f.as_dict() for f in diff.files],
        "functions": [fn.as_dict() for fn in diff.functions],
        "affected": affected_all,
        "requirements": _affected_requirements(facts, diff, {a["path"] for a in affected_all}),
        "dependency_files": [f.path for f in diff.files if is_dependency_file(f.path)],
    }
    impact["counts"] = {
        **{c: sum(1 for f in diff.files if f.change == c) for c in ("added", "modified", "deleted", "renamed")},
        "functions": len(diff.functions),
        "affected": len(affected_all),
        "requirements": len(impact["requirements"]),
    }

    run = find_run(db, repo, window.base_sha, head.commit_sha)
    if run is None:
        run = AnalysisRun(
            project_id=project_id,
            repository_id=repo.id,
            base_sha=window.base_sha,
            head_sha=head.commit_sha,
            trigger=trigger,
            created_by_id=user_id,
        )
        db.add(run)
        db.flush()
    run.base_snapshot_id = base.id if base else None
    run.head_snapshot_id = head.id
    run.trigger = trigger
    run.impact, run.notices, run.settings = impact, notices, settings.to_dict()
    run.updated_at = datetime.now(UTC)
    _store_findings(db, project_id, run, drafts)
    db.flush()
    run.summary = _summary(run.findings)
    db.flush()
    return run


def refresh_summary(run: AnalysisRun) -> None:
    run.summary = _summary(run.findings)


# ---------- for the matrix and the requirement panel ----------


def drift_badges(db: Session, repo: Repository | None) -> dict[int, dict]:
    """requirement id -> {count, severity, finding_id} of its findings in the current run that are not dismissed."""
    run = current_run(db, repo)
    if run is None:
        return {}
    findings = db.scalars(
        select(AnalysisFinding).where(
            AnalysisFinding.run_id == run.id,
            AnalysisFinding.requirement_id.is_not(None),
            AnalysisFinding.status != "dismissed",
        )
    ).all()
    badges: dict[int, dict] = {}
    for f in sorted(findings, key=lambda f: (-SEVERITY_ORDER[f.severity], f.id)):
        badge = badges.setdefault(
            f.requirement_id, {"count": 0, "severity": f.severity, "finding_id": f.id, "open": 0}
        )
        badge["count"] += 1
        badge["open"] += f.status == "open"
    return badges
