"""Regression: Jira issues pushed for tasks must not come back as client messages and requirements.

A task of the project was pushed as SCRUM-7 (before the label existed); SCRUM-8 carries the "reqguard-task" label;
SCRUM-1 is a real client issue. The Jira source imports the same project. All HTTP is mocked with respx.
"""

from datetime import datetime, timezone

import pytest
import respx
from sqlalchemy import func, select

from app.connectors import sync
from app.core.config import settings
from app.models import Message, Project, RequirementSource, Source
from app.models.task import Task
from app.nlp.extraction import extract_requirements
from tests.case_helpers import call
from tests.clarify_helpers import make_project
from tests.tasks_helpers import PAY, approved, run_grouping, set_modules

BASE = "https://acme-dev.atlassian.net"
SENT = datetime(2026, 11, 20, 9, 0, tzinfo=timezone.utc)


@pytest.fixture
def jira_env(monkeypatch):
    monkeypatch.setattr(settings, "jira_base_url", BASE)
    monkeypatch.setattr(settings, "jira_email", "lead@example.com")
    monkeypatch.setattr(settings, "jira_api_token", "secret-token")


@pytest.fixture
def project(client, make_user, db_session_factory):
    """A project whose only task was pushed to Jira as SCRUM-7."""
    project = make_project(client, make_user)
    set_modules(client, project)
    approved(client, project, db_session_factory, PAY)
    run_grouping(client, project)
    with db_session_factory() as db:
        task = db.scalars(select(Task).where(Task.project_id == project[2])).one()
        task.jira_issue_key = "SCRUM-7"
        db.commit()
    return project


def _issue(issue_id: str, key: str, summary: str, labels: list[str] | None = None) -> dict:
    return {
        "id": issue_id,
        "key": key,
        "fields": {"summary": summary, "created": "2026-11-20T09:00:00.000+0000", "labels": labels or []},
    }


def _mock_jira(router: respx.Router):
    issues = [
        _issue("1", "SCRUM-1", "Client: the admin must export the sales report as PDF."),
        _issue("7", "SCRUM-7", f"REQ-001: {PAY}"),
        _issue("8", "SCRUM-8", "REQ-002: The customer shall get a refund by bKash.", labels=["reqguard-task"]),
    ]
    router.get(f"{BASE}/rest/api/3/search/jql").respond(json={"issues": issues, "isLast": True})
    router.get(url__regex=rf"{BASE}/rest/api/3/issue/SCRUM-\d+/comment").respond(json={"comments": [], "total": 0})


def _jira_source(db_session_factory, project_id: int) -> int:
    with db_session_factory() as db:
        source = Source(
            project_id=project_id,
            type="jira",
            display_name="SCRUM",
            config={"origin": "api", "settings": {"project_key": "SCRUM"}, "state": {}},
        )
        db.add(source)
        db.commit()
        return source.id


def _stored_channels(db_session_factory, project_id: int) -> list[str]:
    with db_session_factory() as db:
        return list(db.scalars(select(Message.channel).where(Message.project_id == project_id, Message.source == "jira")))


# ---------- 1. sync ----------


@respx.mock
def test_sync_button_skips_pushed_task_issues(client, project, db_session_factory, jira_env):
    _mock_jira(respx.mock)
    source_id = _jira_source(db_session_factory, project[2])
    res = call(client, project, "POST", f"/sources/{source_id}/sync")
    assert res.status_code == 200, res.text
    assert res.json()["imported"] == 1
    assert _stored_channels(db_session_factory, project[2]) == ["SCRUM-1"]


@respx.mock
def test_auto_sync_skips_pushed_task_issues(project, db_session_factory, jira_env):
    """The scheduler runs the same `run_sync` as the button."""
    _mock_jira(respx.mock)
    source_id = _jira_source(db_session_factory, project[2])
    with db_session_factory() as db:
        outcome = sync.run_sync(db, db.get(Source, source_id))
    assert outcome.status == "ok" and outcome.imported == 1
    assert _stored_channels(db_session_factory, project[2]) == ["SCRUM-1"]


# ---------- 2. messages imported before the fix ----------


@pytest.fixture
def imported(project, db_session_factory):
    """SCRUM-7 (issue and a comment) imported before the sync skipped it, and a real client message."""
    with db_session_factory() as db:
        db.add_all(
            [
                Message(project_id=project[2], source="jira", external_id="issue:7", channel="SCRUM-7",
                        author="Lead", sent_at=SENT, text=f"REQ-001: {PAY}"),
                Message(project_id=project[2], source="jira", external_id="comment:70", channel="SCRUM-7",
                        author="Dev", sent_at=SENT, text="The payment page must use the new bKash API."),
                Message(project_id=project[2], source="jira", external_id="issue:1", channel="SCRUM-1",
                        author="Client", sent_at=SENT, text="The admin must export the sales report as PDF."),
            ]
        )  # fmt: skip
        db.commit()
    return project


def test_extraction_skips_pushed_task_messages(imported, db_session_factory):
    with db_session_factory() as db:
        project = db.get(Project, imported[2])
        result = extract_requirements(db, project, None, llm_unavailable_reason="no AI in tests")
        # SCRUM-1 and the seeded requirement's own message; SCRUM-7 is neither read nor left waiting
        assert result.messages_processed == 2 and result.messages_remaining == 0

        sources = db.scalars(select(RequirementSource)).all()
        channels = {db.get(Message, s.message_id).channel for s in sources}
        assert "SCRUM-1" in channels and "SCRUM-7" not in channels
        pushed = db.scalars(select(Message).where(Message.channel == "SCRUM-7")).all()
        assert all(m.requirements_extracted_at is None for m in pushed)

        # Reading everything again does not pick them up either
        again = extract_requirements(db, project, None, force=True, llm_unavailable_reason="no AI in tests")
        assert again.messages_processed == 2
        assert "SCRUM-7" not in {db.get(Message, s.message_id).channel for s in db.scalars(select(RequirementSource))}


def test_messages_page_hides_pushed_task_messages(client, imported, db_session_factory):
    headers, base, project_id = imported
    body = client.get(f"{base}/messages", headers=headers).json()
    assert "SCRUM-7" not in [m["channel"] for m in body["items"]]
    assert body["total"] == len(body["items"])  # the count leaves them out too
    jira = client.get(f"{base}/messages?source=jira", headers=headers).json()
    assert jira["total"] == 1 and [m["channel"] for m in jira["items"]] == ["SCRUM-1"]

    with db_session_factory() as db:  # hidden, not deleted
        assert db.scalar(select(func.count()).select_from(Message).where(Message.project_id == project_id, Message.source == "jira")) == 3
