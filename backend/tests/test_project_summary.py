"""GET /projects/{id}/summary: the counts behind the lifecycle strip and the project cards."""

import pytest

from app.models import Repository, Requirement, Task, TaskGroup, TraceLink
from tests.case_helpers import approve, call
from tests.clarify_helpers import CLEAN, make_project, seed_requirement


@pytest.fixture
def project(client, make_user):
    return make_project(client, make_user)


def summary(client, project) -> dict:
    res = call(client, project, "GET", "/summary")
    assert res.status_code == 200, res.text
    return res.json()


def add_task(db_session_factory, project_id: int, requirement_id: int, number: int) -> None:
    with db_session_factory() as db:
        group = TaskGroup(project_id=project_id, name="Auth", kind="module")
        db.add(group)
        db.flush()
        db.add(
            Task(project_id=project_id, group_id=group.id, requirement_id=requirement_id, number=number, requirement_version=1)
        )
        db.commit()


def add_link(db_session_factory, project_id: int, requirement_id: int, key: str, origin: str, status: str) -> None:
    with db_session_factory() as db:
        repo = db.query(Repository).filter_by(project_id=project_id).first()
        if repo is None:
            repo = Repository(project_id=project_id, owner="acme", name="shop", default_branch="main")
            db.add(repo)
            db.flush()
        db.add(
            TraceLink(
                project_id=project_id,
                repository_id=repo.id,
                requirement_id=requirement_id,
                link_type="implements",
                target_type="file",
                target_key=key,
                origin=origin,
                status=status,
                requirement_version=1,
            )
        )
        db.commit()


def test_empty_project(client, project):
    data = summary(client, project)

    assert data["project_id"] == project[2]
    assert {k: data[k] for k in ("messages", "requirements", "approved", "tasks", "traced")} == {
        "messages": 0,
        "requirements": 0,
        "approved": 0,
        "tasks": 0,
        "traced": 0,
    }
    assert data["last_activity"]


def test_counts_along_the_lifecycle(client, project, db_session_factory):
    pid = project[2]
    approved_traced = seed_requirement(db_session_factory, pid, CLEAN)
    approved_ai_only = seed_requirement(db_session_factory, pid, "The admin shall export the monthly sales report.")
    seed_requirement(db_session_factory, pid, "The customer shall reset the password by email.")  # accepted only
    rejected = seed_requirement(db_session_factory, pid, "The site shall be fast.", status="rejected")
    approve(client, project, approved_traced)
    approve(client, project, approved_ai_only)
    add_task(db_session_factory, pid, approved_traced, 1)
    add_link(db_session_factory, pid, approved_traced, "app/auth.py", "explicit", "suggested")
    # An AI suggestion nobody confirmed does not count, nor does a link of a requirement that is not approved
    add_link(db_session_factory, pid, approved_ai_only, "app/reports.py", "ai", "suggested")
    add_link(db_session_factory, pid, rejected, "app/speed.py", "user", "accepted")

    data = summary(client, project)

    assert data["messages"] == 4  # one source message per seeded requirement
    assert data["requirements"] == 3  # rejected is left out
    assert data["approved"] == 2
    assert data["tasks"] == 1
    assert data["traced"] == 1


def test_approval_revoked_by_a_new_version_no_longer_counts(client, project, db_session_factory):
    rid = seed_requirement(db_session_factory, project[2], CLEAN)
    approve(client, project, rid)
    assert summary(client, project)["approved"] == 1

    res = call(client, project, "PATCH", f"/requirements/{rid}", {"statement": "The customer shall sign in with a phone number."})
    assert res.status_code == 200, res.text

    assert summary(client, project)["approved"] == 0


def test_other_user_cannot_read_summary(client, make_user, project):
    _, bob = make_user()
    assert client.get(f"{project[1]}/summary", headers=bob).status_code == 404
    assert client.get(f"{project[1]}/summary").status_code == 401


def test_merged_requirement_is_not_counted(client, project, db_session_factory):
    seed_requirement(db_session_factory, project[2], CLEAN, status="merged")
    with db_session_factory() as db:
        assert db.query(Requirement).count() == 1
    assert summary(client, project)["requirements"] == 0
