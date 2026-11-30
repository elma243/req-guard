"""Change impact, drift and risk findings (Step 11). Owner only (the owner is the team lead).

Detection runs by itself after each repository analysis (app/code/analyze.py). Here it can also run on demand for
any two analysed commits, and people acknowledge or dismiss findings with a note (rule 2: the rules suggest,
people decide). A dismissed finding stays dismissed in later runs until its evidence changes.
"""

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import CurrentUser, DbSession, OwnedProject
from app.api.repos import _bad_gateway, github_client, project_repo, require_repo
from app.code.analyze import detect_changes, prepare_snapshot
from app.connectors.http import ConnectorError
from app.models import AnalysisFinding, AnalysisRun, Project, RepoCommit, Repository
from app.rules.detect import current_run, default_base, is_outdated, list_snapshots, refresh_summary, snapshot_by_sha
from app.rules.risk import ALL_RULES, RuleSettings
from app.schemas.analysis import (
    AnalysisOverview,
    AnalysisSettingsIn,
    AnalysisSettingsOut,
    DecisionIn,
    FindingOut,
    RuleOut,
    RunOut,
    RunRequest,
    SnapshotRef,
)
from app.trace.matrix import repo_out

router = APIRouter(prefix="/projects/{project_id}/analysis", tags=["analysis"])


# ---------- output ----------


def _commits(db: Session, repo: Repository, shas: list[str | None]) -> dict[str, RepoCommit]:
    wanted = [s for s in shas if s]
    if not wanted:
        return {}
    rows = db.scalars(select(RepoCommit).where(RepoCommit.repository_id == repo.id, RepoCommit.sha.in_(wanted)))
    return {c.sha: c for c in rows}


def finding_out(f: AnalysisFinding) -> FindingOut:
    return FindingOut(
        id=f.id,
        run_id=f.run_id,
        category=f.category,
        rule=f.rule,
        severity=f.severity,
        risk_rules=list(f.risk_rules or []),
        title=f.title,
        message=f.message,
        recommended_check=f.recommended_check,
        requirement_id=f.requirement_id,
        evidence=f.evidence or {},
        origin=f.origin,
        status=f.status,
        note=f.note,
        evidence_changed=f.evidence_changed,
        decided_by=f.decided_by.name if f.decided_by else None,
        decided_at=f.decided_at,
        created_at=f.created_at,
        updated_at=f.updated_at,
    )


_SEVERITY_RANK = {"high": 0, "medium": 1, "low": 2}
_STATUS_RANK = {"open": 0, "acknowledged": 1, "dismissed": 2}


def run_out(db: Session, repo: Repository, run: AnalysisRun) -> RunOut:
    commits = _commits(db, repo, [run.base_sha, run.head_sha])
    findings = db.scalars(
        select(AnalysisFinding)
        .where(AnalysisFinding.run_id == run.id)
        .options(selectinload(AnalysisFinding.decided_by))
    ).all()
    ordered = sorted(findings, key=lambda f: (_STATUS_RANK[f.status], _SEVERITY_RANK[f.severity], f.id))
    return RunOut(
        id=run.id,
        base_sha=run.base_sha,
        head_sha=run.head_sha,
        base_title=commits[run.base_sha].title if run.base_sha in commits else None,
        head_title=commits[run.head_sha].title if run.head_sha in commits else None,
        trigger=run.trigger,
        created_at=run.created_at,
        updated_at=run.updated_at,
        repo_url=repo.html_url,
        impact=run.impact or {},
        summary=run.summary or {},
        notices=list(run.notices or []),
        findings=[finding_out(f) for f in ordered],
    )


def _settings_out(repo: Repository | None) -> AnalysisSettingsOut:
    settings = RuleSettings.from_dict(repo.rule_settings if repo else None)
    return AnalysisSettingsOut(
        **settings.to_dict(),
        rules=[RuleOut(**vars(rule)) for rule in ALL_RULES.values()],
    )


def _snapshot_refs(db: Session, repo: Repository) -> list[SnapshotRef]:
    snapshots = list_snapshots(db, repo)
    commits = _commits(db, repo, [s.commit_sha for s in snapshots])
    return [
        SnapshotRef(
            sha=s.commit_sha,
            title=commits[s.commit_sha].title if s.commit_sha in commits else None,
            committed_at=commits[s.commit_sha].committed_at if s.commit_sha in commits else None,
            analyzed_at=s.created_at,
            current_parser=not is_outdated(s),
            is_head=s.commit_sha == repo.head_sha,
        )
        for s in snapshots
    ]


def _run(db: Session, project: Project, run_id: int) -> AnalysisRun:
    run = db.get(AnalysisRun, run_id)
    if run is None or run.project_id != project.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Analysis run not found")
    return run


def _finding(db: Session, project: Project, finding_id: int) -> AnalysisFinding:
    finding = db.scalar(
        select(AnalysisFinding)
        .where(AnalysisFinding.id == finding_id, AnalysisFinding.project_id == project.id)
        .options(selectinload(AnalysisFinding.decided_by), selectinload(AnalysisFinding.run))
    )
    if finding is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Finding not found")
    return finding


# ---------- endpoints ----------


@router.get("")
def get_analysis(project: OwnedProject, db: DbSession) -> AnalysisOverview:
    """The current run (the newest for the analysed head), the analysed commits to compare, and the settings."""
    repo = project_repo(db, project)
    run = current_run(db, repo)
    return AnalysisOverview(
        repo=repo_out(repo) if repo else None,
        snapshots=_snapshot_refs(db, repo) if repo else [],
        run=run_out(db, repo, run) if run and repo else None,
        settings=_settings_out(repo),
    )


@router.get("/runs/{run_id}")
def get_run(run_id: int, project: OwnedProject, db: DbSession) -> RunOut:
    repo = require_repo(db, project)
    return run_out(db, repo, _run(db, project, run_id))


@router.post("/run")
def run_analysis(body: RunRequest, project: OwnedProject, db: DbSession, user: CurrentUser) -> RunOut:
    """Compare two analysed commits (default: the previous analysis with the head). No GitHub request, except to
    read again a commit analysed before change detection existed."""
    repo = require_repo(db, project)
    if repo.head_sha is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Analyse the repository first.")
    head = snapshot_by_sha(db, repo, body.head_sha or repo.head_sha)
    if head is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Choose a commit that has been analysed.")
    if body.base_sha is not None:
        if body.base_sha == head.commit_sha:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Choose two different commits.")
        base = snapshot_by_sha(db, repo, body.base_sha)
        if base is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Choose a commit that has been analysed.")
    else:
        base = default_base(db, repo, head)

    def detect(gh) -> AnalysisRun:
        ready = prepare_snapshot(db, head, gh)
        return detect_changes(
            db,
            project.id,
            repo,
            ready,
            None,
            gh,
            [],
            base_sha=base.commit_sha if base else None,
            trigger="manual",
            user_id=user.id,
        )

    try:
        if is_outdated(head) or is_outdated(base):
            with github_client(repo.owner, repo.name) as gh:
                run = detect(gh)
        else:
            run = detect(None)
    except ConnectorError as exc:
        db.rollback()
        raise _bad_gateway(exc) from None
    db.commit()
    return run_out(db, repo, run)


def _decide(db: Session, project: Project, finding_id: int, user, new_status: str, body: DecisionIn | None) -> FindingOut:
    finding = _finding(db, project, finding_id)
    finding.status = new_status
    if body is not None and body.note is not None:
        finding.note = body.note or None
    finding.evidence_changed = False
    finding.decided_by_id = user.id
    finding.decided_at = datetime.now(UTC)
    db.flush()
    refresh_summary(finding.run)
    db.commit()
    db.refresh(finding)
    return finding_out(finding)


@router.post("/findings/{finding_id}/acknowledge")
def acknowledge_finding(
    finding_id: int, project: OwnedProject, db: DbSession, user: CurrentUser, body: DecisionIn | None = None
) -> FindingOut:
    """Seen and being checked. Kept in later runs while the evidence stays the same."""
    return _decide(db, project, finding_id, user, "acknowledged", body)


@router.post("/findings/{finding_id}/dismiss")
def dismiss_finding(
    finding_id: int, project: OwnedProject, db: DbSession, user: CurrentUser, body: DecisionIn | None = None
) -> FindingOut:
    """Not a problem (say why in the note). It does not come back unless its evidence changes."""
    return _decide(db, project, finding_id, user, "dismissed", body)


@router.post("/findings/{finding_id}/reopen")
def reopen_finding(
    finding_id: int, project: OwnedProject, db: DbSession, user: CurrentUser, body: DecisionIn | None = None
) -> FindingOut:
    return _decide(db, project, finding_id, user, "open", body)


@router.get("/settings")
def get_settings(project: OwnedProject, db: DbSession) -> AnalysisSettingsOut:
    return _settings_out(project_repo(db, project))


@router.put("/settings")
def put_settings(body: AnalysisSettingsIn, project: OwnedProject, db: DbSession) -> AnalysisSettingsOut:
    """Takes effect on the next run (the Analysis page runs the current comparison again after saving)."""
    repo = require_repo(db, project)
    repo.rule_settings = RuleSettings(
        disabled=list(body.disabled),
        impact_depth=body.impact_depth,
        wide_impact_threshold=body.wide_impact_threshold,
        critical_paths=list(dict.fromkeys(body.critical_paths)),
    ).to_dict()
    db.commit()
    return _settings_out(repo)
