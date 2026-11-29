"""Project CRUD. Every endpoint only sees projects owned by the current user."""

from datetime import UTC, datetime

from fastapi import APIRouter, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import CurrentUser, DbSession, OwnedProject
from app.models import Message, Project, Requirement, Task, TraceLink
from app.schemas.project import ProjectCreate, ProjectOut, ProjectSummary, ProjectUpdate

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("", response_model=list[ProjectOut])
def list_projects(db: DbSession, user: CurrentUser) -> list[Project]:
    return list(db.scalars(select(Project).where(Project.owner_id == user.id).order_by(Project.id.desc())))


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectCreate, db: DbSession, user: CurrentUser) -> Project:
    project = Project(**body.model_dump(), owner_id=user.id)
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(project: OwnedProject) -> Project:
    return project


@router.get("/{project_id}/summary", response_model=ProjectSummary)
def project_summary(project: OwnedProject, db: DbSession) -> ProjectSummary:
    return build_summary(db, project)


def _aware(value: datetime | None) -> datetime | None:
    # SQLite gives naive datetimes; they are stored as UTC
    return value.replace(tzinfo=UTC) if value is not None and value.tzinfo is None else value


def build_summary(db: Session, project: Project) -> ProjectSummary:
    """Read-only counts along the lifecycle: messages, requirements, approved, tasks, traced."""
    pid = project.id

    def count(model) -> int:
        return db.scalar(select(func.count()).select_from(model).where(model.project_id == pid)) or 0

    def latest(model, column) -> datetime | None:
        return _aware(db.scalar(select(func.max(column)).where(model.project_id == pid)))

    requirements = db.scalars(
        select(Requirement)
        .where(Requirement.project_id == pid)
        .options(selectinload(Requirement.versions), selectinload(Requirement.approvals))
    ).all()
    approved_ids = {r.id for r in requirements if r.approval is not None}
    linked_ids = set(
        db.scalars(
            select(TraceLink.requirement_id).where(
                TraceLink.project_id == pid,
                or_(
                    TraceLink.status == "accepted",
                    (TraceLink.origin == "explicit") & (TraceLink.status == "suggested"),
                ),
            )
        )
    )
    moments = [
        _aware(project.updated_at),
        latest(Message, Message.imported_at),
        latest(Requirement, Requirement.updated_at),
        latest(Task, Task.updated_at),
        latest(TraceLink, TraceLink.updated_at),
    ]
    return ProjectSummary(
        project_id=pid,
        messages=count(Message),
        requirements=sum(1 for r in requirements if r.status not in ("rejected", "merged")),
        approved=len(approved_ids),
        tasks=count(Task),
        traced=len(approved_ids & linked_ids),
        last_activity=max(m for m in moments if m is not None),
    )


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(body: ProjectUpdate, project: OwnedProject, db: DbSession) -> Project:
    for field, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        if field == "jira_task_project_key" and value == "":
            value = None
        setattr(project, field, value)
    db.commit()
    db.refresh(project)
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project: OwnedProject, db: DbSession) -> Response:
    db.delete(project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
