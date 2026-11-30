"""The requirement flow on real PostgreSQL. Skipped unless TEST_DATABASE_URL points to a PostgreSQL database
migrated to head (alembic upgrade head):

    TEST_DATABASE_URL=postgresql+psycopg://... pytest tests/test_postgresql.py

SQLite misses PostgreSQL-only errors, such as comparing json values (SELECT DISTINCT over requirements failed with
"could not identify an equality operator for type json"). Everything runs inside one transaction that is rolled
back at the end; the app's own commits only release savepoints, so nothing is left in the database.
"""

import os
import uuid
from contextlib import nullcontext
from datetime import timedelta

import pytest
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import Session

from app.api.deps import get_optional_llm_client
from app.core.db import get_db
from app.main import app
from app.connectors import sync
from app.connectors.scheduler import AutoSyncScheduler
from app.models import Project, Requirement, RequirementEmbedding, Source, User

pytestmark = pytest.mark.skipif(
    not os.getenv("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set (PostgreSQL check)"
)

# Rule-based extraction keeps each sentence; the first two are near-duplicates for the pair checks
CHAT = (
    "20/10/26, 10:05 - Karim: Order list lagbe.\n"
    "20/10/26, 10:06 - Karim: Order list lagbe please.\n"
    "21/10/26, 09:00 - Karim: Report taratari lagbe.\n"
)
JSON_COLUMNS = {
    ("messages", "raw"),
    ("projects", "modules"),
    ("requirements", "quality_failed"),
    ("sources", "config"),
    ("team_members", "skills"),
    ("tasks", "rejected_member_ids"),
    ("repositories", "last_result"),
    ("repositories", "branches"),
    ("repo_files", "symbols"),
    ("repo_files", "mentions"),
    ("repo_commits", "files"),
    ("repo_files", "imports"),
    ("repositories", "rule_settings"),
    ("analysis_runs", "impact"),
    ("analysis_runs", "summary"),
    ("analysis_findings", "evidence"),
    ("analysis_findings", "risk_rules"),
}


@pytest.fixture
def pg():
    engine = create_engine(os.environ["TEST_DATABASE_URL"])
    connection = engine.connect()
    assert connection.dialect.name == "postgresql"
    outer = connection.begin()
    db = Session(bind=connection, join_transaction_mode="create_savepoint", autoflush=False, expire_on_commit=False)

    def use_pg():
        yield db

    app.dependency_overrides[get_db] = use_pg
    try:
        yield db
    finally:
        db.close()
        outer.rollback()
        connection.close()
        engine.dispose()


def test_json_columns_are_jsonb(pg):
    rows = pg.execute(
        text(
            "SELECT table_name, column_name, data_type FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND data_type IN ('json', 'jsonb')"
        )
    ).all()
    types = {(table, column): data_type for table, column, data_type in rows}
    assert {key: types.get(key) for key in JSON_COLUMNS} == {key: "jsonb" for key in JSON_COLUMNS}


def test_extract_validate_and_extract_again(pg, client, outbox):
    email = f"pg-check-{uuid.uuid4().hex[:12]}@example.com"
    body = {"name": "PG check", "email": email, "password": "password123", "confirm_password": "password123"}
    assert client.post("/auth/register", json=body).status_code == 201
    code = outbox.code_for(email)
    assert client.post("/auth/verify-email", json={"email": email, "code": code}).status_code == 200
    token = client.post("/auth/login", json={"email": email, "password": "password123"}).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    modules = [{"name": "Orders", "description": "order list report"}]
    project = client.post("/projects", json={"name": "PG check"}, headers=headers).json()
    base = f"/projects/{project['id']}"
    assert client.patch(base, json={"modules": modules, "scope_text": "orders and reports"}, headers=headers).status_code == 200

    app.dependency_overrides[get_optional_llm_client] = lambda: None
    files = [("files", ("WhatsApp Chat with Karim.txt", CHAT.encode(), "text/plain"))]
    assert client.post(f"{base}/uploads", files=files, headers=headers).status_code == 200

    first = client.post(f"{base}/requirements/extract", headers=headers)
    assert first.status_code == 200, first.text
    assert first.json()["requirements_created"] == 3

    validated = client.post(f"{base}/requirements/validate", headers=headers)
    assert validated.status_code == 200, validated.text
    assert validated.json()["similarity_unavailable_reason"] is None
    listed = client.get(f"{base}/requirements", headers=headers).json()
    assert all(r["quality_score"] is not None for r in listed)
    assert any(r["quality_failed"] for r in listed)  # the jsonb column holds data, as in the bug
    findings = client.get(f"{base}/requirements/findings", headers=headers).json()
    assert any(f["category"] == "duplicate" for f in findings)
    # One pgvector embedding per requirement version
    assert pg.scalar(select(func.count()).select_from(RequirementEmbedding)) >= 3

    # Extracting the same messages again deletes the untouched suggestions first (_delete_replaceable)
    again = client.post(f"{base}/requirements/extract", json={"force": True}, headers=headers)
    assert again.status_code == 200, again.text
    assert again.json()["requirements_created"] == 3
    codes = pg.scalars(
        select(Requirement.code).where(Requirement.project_id == project["id"]).order_by(Requirement.number)
    ).all()
    assert codes == ["REQ-004", "REQ-005", "REQ-006"]
    assert client.post(f"{base}/requirements/validate", headers=headers).status_code == 200


class _SharedSession:
    """Session factory for the scheduler that hands out the test's session and leaves closing to the fixture."""

    def __init__(self, db: Session):
        self.db = db

    def __call__(self):
        return nullcontext(self.db)


def test_auto_sync_tick_on_postgresql(pg, monkeypatch):
    """The lock UPDATE, the scheduler, the badge count and auto-extract on real PostgreSQL."""
    from tests.test_auto_sync import T0, FakeClock, FakeConnector, Script, msg

    user = User(name="PG", email=f"pg-sync-{uuid.uuid4().hex[:12]}@example.com", password_hash="x")
    pg.add(user)
    pg.flush()
    project = Project(name="PG auto-sync", owner_id=user.id, auto_extract=True)
    pg.add(project)
    pg.flush()
    source = Source(
        project_id=project.id,
        type="slack",
        display_name="Acme Slack",
        config={"origin": "api", "settings": {}, "state": {}},
        auto_sync=True,
        next_sync_at=T0,
    )
    pg.add(source)
    pg.commit()

    # The lock: a second taker waits, a stale lock is taken over
    assert sync.acquire_lock(pg, source.id, T0)
    assert not sync.acquire_lock(pg, source.id, T0 + timedelta(minutes=1))
    assert sync.acquire_lock(pg, source.id, T0 + sync.LOCK_TIMEOUT + timedelta(seconds=1))
    pg.execute(text("UPDATE sources SET sync_started_at = NULL WHERE id = :id"), {"id": source.id})
    pg.commit()

    script = Script().then([msg("pg-1", "The dashboard must show the order list.")])
    monkeypatch.setattr(sync, "build_connector", lambda s: FakeConnector(script))
    scheduler = AutoSyncScheduler(_SharedSession(pg), FakeClock(), llm_factory=lambda: None)
    assert scheduler.tick() == 1

    pg.expire_all()
    source = pg.get(Source, source.id)
    assert source.sync_status == "ok" and source.sync_started_at is None
    assert source.next_sync_at == T0 + timedelta(minutes=5)
    assert pg.get(Project, project.id).unseen_auto_messages == 1
    assert pg.scalar(select(func.count()).select_from(Requirement).where(Requirement.project_id == project.id)) == 1


def test_voice_audio_has_row_level_security(pg):
    enabled = pg.scalar(text("SELECT relrowsecurity FROM pg_class WHERE relname = 'voice_audio'"))
    assert enabled is True


def test_voice_note_transcription_on_postgresql(pg, monkeypatch):
    """Storing a voice note with its audio (bytea), the claim UPDATE, transcription and auto-extract on PostgreSQL."""
    import httpx
    import respx

    from app.ai import speech
    from app.ai.speech import GROQ_URL, GroqWhisper, TranscriptionWorker
    from app.connectors.base import AudioAttachment, voice_message
    from app.connectors.importer import import_messages
    from app.models import Message, VoiceAudio
    from tests.test_auto_sync import T0

    monkeypatch.setattr(speech, "sleep", lambda seconds: None)
    user = User(name="PG", email=f"pg-voice-{uuid.uuid4().hex[:12]}@example.com", password_hash="x")
    pg.add(user)
    pg.flush()
    project = Project(name="PG voice", owner_id=user.id, auto_extract=True, voice_language="bn")
    pg.add(project)
    pg.commit()

    attachment = AudioAttachment(file_id="v1", filename="v1.opus", mime_type="audio/ogg", data=b"\x00fake-opus")
    note = voice_message(
        source="whatsapp", parent_id="pg-voice", channel="Acme", author="Karim", sent_at=T0,
        attachment=attachment, raw={},
    )
    counts = import_messages(pg, project.id, None, [note])
    pg.commit()
    message_id = counts.new_ids[0]
    assert pg.get(VoiceAudio, message_id).data == b"\x00fake-opus"

    # The claim: a second claimer finds nothing while it is being transcribed
    claimed = speech.claim_next(pg, T0)
    assert claimed.id == message_id
    assert speech.claim_next(pg, T0 + timedelta(minutes=1)) is None
    pg.execute(text("UPDATE messages SET transcript_status = 'pending' WHERE id = :id"), {"id": message_id})
    pg.commit()

    with respx.mock:
        respx.post(GROQ_URL).mock(
            return_value=httpx.Response(200, json={"text": "The dashboard must show the order list.",
                                                   "language": "bengali", "duration": 3.0})
        )
        worker = TranscriptionWorker(
            _SharedSession(pg), lambda: T0,
            transcriber_factory=lambda: GroqWhisper("gsk-test", ["whisper-large-v3"]),
            llm_factory=lambda: None,
        )
        assert worker.tick() == 1

    pg.expire_all()
    message = pg.get(Message, message_id)
    assert (message.transcript_status, message.raw["voice"]["language"]) == ("done", "bangla")
    assert message.raw["voice"]["detected_language"] == "bengali"
    assert pg.get(VoiceAudio, message_id) is None
    assert pg.scalar(select(func.count()).select_from(Requirement).where(Requirement.project_id == project.id)) == 1


def test_retranscribe_then_validate_on_postgresql(pg, client, make_user, monkeypatch):
    """Regression: re-transcribe deletes the message's unreviewed AI requirements, extracts it again and validates.
    Embeddings must only be written for versions that still exist (a 500 with a foreign key error on Supabase)."""
    import httpx
    import respx

    from app.ai import speech
    from app.ai.speech import GROQ_URL, TranscriptionWorker
    from app.core.config import settings
    from app.models import Message, RequirementEmbedding, RequirementVersion

    monkeypatch.setattr(settings, "groq_api_key", "gsk-test")
    monkeypatch.setattr(settings, "keep_audio", True)
    monkeypatch.setattr(speech, "sleep", lambda seconds: None)
    _, headers = make_user()
    project_id = client.post("/projects", json={"name": "PG re-transcribe"}, headers=headers).json()["id"]
    base = f"/projects/{project_id}"

    def groq(text: str):
        return httpx.Response(200, json={"text": text, "language": "English", "duration": 3.0})

    first = "The admin must export the report. The dashboard must show orders. Users must log in with OTP."
    # Another note and a chat file that were never extracted: re-transcribing one note must not read them
    files = [("files", ("note.m4a", b"fake-m4a", "audio/mp4")), ("files", ("notes.md", b"The app must send SMS."))]
    assert client.post(f"{base}/uploads", files=files, headers=headers).status_code == 200
    with respx.mock:
        respx.post(GROQ_URL).mock(return_value=groq(first))
        TranscriptionWorker(_SharedSession(pg), llm_factory=lambda: None).tick()
    note = pg.scalar(select(Message).where(Message.project_id == project_id, Message.kind == "voice"))
    # Extract only the note, validate (stores embeddings for its requirements)
    res = client.post(f"{base}/requirements/extract", json={"message_ids": [note.id]}, headers=headers)
    assert res.status_code == 200, res.text
    assert (res.json()["messages_processed"], res.json()["requirements_created"]) == (1, 3)  # not notes.md
    before = pg.scalars(
        select(RequirementVersion.id).join(Requirement).where(Requirement.project_id == note.project_id)
    ).all()
    assert len(before) == 3

    with respx.mock:
        respx.post(GROQ_URL).mock(return_value=groq("The admin must export the report as PDF. Users must log in."))
        res = client.post(f"{base}/messages/{note.id}/retranscribe", json={"language": "en"}, headers=headers)
    assert res.status_code == 200, res.text
    extraction = res.json()["extraction"]
    assert extraction["messages_processed"] == 1  # only this note, not the other unread messages
    assert extraction["requirements_created"] == 2

    pg.expire_all()
    versions = set(
        pg.scalars(select(RequirementVersion.id).join(Requirement).where(Requirement.project_id == project_id)).all()
    )
    embedded = set(
        pg.scalars(
            select(RequirementEmbedding.version_id)
            .join(RequirementVersion)
            .join(Requirement)
            .where(Requirement.project_id == project_id)
        ).all()
    )
    assert versions == embedded and len(versions) == 2
    assert not set(before) & versions  # the old suggestions were replaced
    notes = pg.scalar(select(Message).where(Message.project_id == project_id, Message.source == "meeting_notes"))
    assert notes.requirements_extracted_at is None


def test_embeddings_skip_versions_deleted_meanwhile_on_postgresql(pg):
    """A version deleted after it was loaded (by another extraction) gets no embedding and no foreign key error."""
    from app.models import RequirementEmbedding, RequirementVersion
    from app.nlp.similarity import ensure_embeddings
    from tests.fake_models import FakeEmbedder

    user = User(name="PG", email=f"pg-stale-{uuid.uuid4().hex[:12]}@example.com", password_hash="x")
    pg.add(user)
    pg.flush()
    project = Project(name="PG stale", owner_id=user.id)
    pg.add(project)
    pg.flush()
    requirements = [
        Requirement(
            project_id=project.id, number=n, code=f"REQ-{n:03d}", origin="ai", status="suggested",
            versions=[RequirementVersion(version=1, statement=f"Statement {n}", type="functional", actor="",
                                         origin="ai")],
        )
        for n in (1, 2)
    ]
    pg.add_all(requirements)
    pg.commit()
    kept, gone = (r.current for r in requirements)
    pg.execute(text("DELETE FROM requirements WHERE id = :id"), {"id": requirements[1].id})

    vectors = ensure_embeddings(pg, FakeEmbedder(), [kept, gone])
    pg.flush()
    assert set(vectors) == {kept.id}
    stored = pg.scalars(
        select(RequirementEmbedding.version_id).where(RequirementEmbedding.version_id.in_([kept.id, gone.id]))
    ).all()
    assert stored == [kept.id]


CLARIFICATION_TABLES = (
    "clarification_questions",
    "clarification_links",
    "clarification_link_questions",
    "clarification_answers",
    "clarification_proposals",
    "requirement_approvals",
)


def test_clarification_tables_have_row_level_security(pg):
    rows = pg.execute(
        text("SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY(:names)"),
        {"names": list(CLARIFICATION_TABLES)},
    ).all()
    assert dict(rows) == {name: True for name in CLARIFICATION_TABLES}


def test_clarification_flow_on_postgresql(pg, client, make_user):
    """Questions, a link, the client's Banglish answer, the accepted proposal and an approval over a High finding."""
    from tests.clarify_helpers import use_llm

    _, headers = make_user()
    project = client.post("/projects", json={"name": "PG clarify"}, headers=headers).json()
    base = f"/projects/{project['id']}"
    app.dependency_overrides[get_optional_llm_client] = lambda: None
    chat = "20/10/26, 10:05 - Karim: Report taratari load hote hobe.\n"
    files = [("files", ("WhatsApp Chat with Karim.txt", chat.encode(), "text/plain"))]
    assert client.post(f"{base}/uploads", files=files, headers=headers).status_code == 200
    assert client.post(f"{base}/requirements/extract", headers=headers).status_code == 200
    rid = client.get(f"{base}/requirements", headers=headers).json()[0]["id"]
    assert client.post(f"{base}/requirements/{rid}/accept", headers=headers).status_code == 200

    fake = use_llm()
    generated = client.post(f"{base}/requirements/{rid}/questions/generate", headers=headers)
    assert generated.status_code == 200, generated.text
    assert generated.json()["created"] >= 1
    qids = [q["id"] for q in client.get(f"{base}/clarifications/questions", headers=headers).json()]
    link = client.post(f"{base}/clarifications/links", json={"question_ids": qids}, headers=headers)
    assert link.status_code == 201, link.text
    token = link.json()["url"].rsplit("/", 1)[1]
    assert client.get(f"/public/clarify/{token}").status_code == 200
    answer = {"answers": [{"question_id": qids[0], "text": "2 second er moddhe, রিপোর্ট"}]}
    assert client.post(f"/public/clarify/{token}/answers", json=answer).status_code == 200
    assert client.post(f"/public/clarify/{token}/answers", json=answer).status_code == 410
    assert client.get(f"{base}/clarifications/unseen", headers=headers).json() == {"count": 1}

    fake.proposal = {"statement": "The system shall load the report within 2 seconds.", "reason": "Adds 2 seconds."}
    proposal = client.post(f"{base}/requirements/{rid}/proposals", headers=headers)
    assert proposal.status_code == 200, proposal.text
    pid = proposal.json()["proposals"][-1]["id"]
    accepted = client.post(f"{base}/requirements/{rid}/proposals/{pid}/accept", headers=headers)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["version_count"] == 2 and accepted.json()["answers"][0]["text"] == answer["answers"][0]["text"]

    approved = client.post(
        f"{base}/requirements/{rid}/approve", json={"override_reason": "Checked with the client."}, headers=headers
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["approval"]["version"] == 2


TEST_CASE_TABLES = ("acceptance_criteria", "acceptance_criterion_versions", "test_cases", "test_case_versions")


def test_test_case_tables_have_row_level_security(pg):
    rows = pg.execute(
        text("SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY(:names)"),
        {"names": list(TEST_CASE_TABLES)},
    ).all()
    assert dict(rows) == {name: True for name in TEST_CASE_TABLES}


def test_test_case_flow_on_postgresql(pg, client, make_user):
    """Approve, generate, edit (a new version), accept, regenerate, needs review after an edit, and export."""
    from tests.clarify_helpers import use_llm

    _, headers = make_user()
    project = client.post("/projects", json={"name": "PG tests"}, headers=headers).json()
    base = f"/projects/{project['id']}"
    app.dependency_overrides[get_optional_llm_client] = lambda: None
    chat = "20/10/26, 10:05 - Karim: Admin order list CSV export korte parbe.\n"
    files = [("files", ("WhatsApp Chat with Karim.txt", chat.encode(), "text/plain"))]
    assert client.post(f"{base}/uploads", files=files, headers=headers).status_code == 200
    assert client.post(f"{base}/requirements/extract", headers=headers).status_code == 200
    rid = client.get(f"{base}/requirements", headers=headers).json()[0]["id"]
    assert client.post(f"{base}/requirements/{rid}/accept", headers=headers).status_code == 200
    approved = client.post(f"{base}/requirements/{rid}/approve", json={"override_reason": "Demo."}, headers=headers)
    assert approved.status_code == 200, approved.text

    use_llm()
    generated = client.post(f"{base}/requirements/{rid}/test-cases/generate", headers=headers)
    assert generated.status_code == 200, generated.text
    assert generated.json()["created_test_cases"] == 3
    group = client.get(f"{base}/test-cases?requirement_id={rid}", headers=headers).json()[0]
    tc1, tc2 = group["test_cases"][0], group["test_cases"][1]
    edit = {k: tc2[k] for k in ("title", "type", "given", "when", "then", "criterion_id")} | {"title": "Edited title"}
    edited = client.patch(f"{base}/test-cases/{tc2['id']}", json=edit, headers=headers)
    assert edited.status_code == 200, edited.text
    assert client.post(f"{base}/test-cases/{tc1['id']}/accept", headers=headers).status_code == 200
    regenerated = client.post(f"{base}/requirements/{rid}/test-cases/generate", headers=headers)
    assert regenerated.status_code == 200, regenerated.text
    group = client.get(f"{base}/test-cases?requirement_id={rid}", headers=headers).json()[0]
    assert [t["code"] for t in group["test_cases"]] == ["TC-1", "TC-2", "TC-4", "TC-5", "TC-6"]

    csv_res = client.get(f"{base}/test-cases/export.csv", headers=headers)
    assert csv_res.status_code == 200 and "Edited title" in csv_res.content.decode("utf-8-sig")
    assert client.get(f"{base}/test-cases/export.pdf", headers=headers).content.startswith(b"%PDF")

    statement = client.get(f"{base}/requirements/{rid}", headers=headers).json()["current"]["statement"]
    patched = client.patch(f"{base}/requirements/{rid}", json={"statement": statement + " (v2)"}, headers=headers)
    assert patched.status_code == 200, patched.text
    assert patched.json()["test_cases_need_review"] == 5


TASK_TABLES = ("task_groups", "tasks")


def test_task_tables_have_row_level_security(pg):
    rows = pg.execute(
        text("SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY(:names)"),
        {"names": list(TASK_TABLES)},
    ).all()
    assert dict(rows) == {name: True for name in TASK_TABLES}


def test_task_flow_on_postgresql(pg, client, make_user):
    """Approve, group (module + rule-named cluster), suggest, reject, accept all, status, needs review, export."""
    _, headers = make_user()
    project = client.post(
        "/projects",
        json={"name": "PG tasks", "modules": [{"name": "Orders", "description": "order list csv"}]},
        headers=headers,
    ).json()
    base = f"/projects/{project['id']}"
    app.dependency_overrides[get_optional_llm_client] = lambda: None
    chat = (
        "20/10/26, 10:05 - Karim: Admin order list CSV export korte parbe.\n"
        "20/10/26, 10:06 - Karim: Admin sales report PDF download korte parbe.\n"
    )
    files = [("files", ("WhatsApp Chat with Karim.txt", chat.encode(), "text/plain"))]
    assert client.post(f"{base}/uploads", files=files, headers=headers).status_code == 200
    assert client.post(f"{base}/requirements/extract", headers=headers).status_code == 200
    rids = [r["id"] for r in client.get(f"{base}/requirements", headers=headers).json()]
    assert len(rids) >= 1
    for rid in rids:
        assert client.post(f"{base}/requirements/{rid}/accept", headers=headers).status_code == 200
        res = client.post(f"{base}/requirements/{rid}/approve", json={"override_reason": "Demo."}, headers=headers)
        assert res.status_code == 200, res.text
    for name, skills in (("Rahim", ["CSV", "Python"]), ("Karim", ["PDF"])):
        member = {"name": name, "email": f"{name.lower()}@example.com", "skills": skills, "role": "developer"}
        assert client.post(f"{base}/team", json=member, headers=headers).status_code == 201

    grouped = client.post(f"{base}/tasks/group", headers=headers)
    assert grouped.status_code == 200, grouped.text
    assert grouped.json()["created_tasks"] == len(rids)
    assert grouped.json()["suggested"] == len(rids)
    first = client.get(f"{base}/tasks", headers=headers).json()["groups"][0]["tasks"][0]
    rejected = client.post(f"{base}/tasks/{first['id']}/suggestion/reject", headers=headers)
    assert rejected.status_code == 200, rejected.text
    assert client.post(f"{base}/tasks/{first['id']}/suggest", headers=headers).status_code == 200
    accepted = client.post(f"{base}/tasks/accept-suggestions", headers=headers).json()
    assert accepted["accepted"] == len(rids)
    moved = client.patch(f"{base}/tasks/{first['id']}", json={"status": "in_progress"}, headers=headers)
    assert moved.status_code == 200 and moved.json()["status"] == "in_progress"

    assert client.post(f"{base}/requirements/{first['requirement']['id']}/unapprove", headers=headers).status_code == 200
    data = client.get(f"{base}/tasks?needs_review=true", headers=headers).json()
    assert [t["id"] for g in data["groups"] for t in g["tasks"]] == [first["id"]]
    assert sum(w["in_progress"] for w in data["workload"]) == 1

    csv_res = client.get(f"{base}/tasks/export.csv", headers=headers)
    assert csv_res.status_code == 200 and "Approval removed" in csv_res.content.decode("utf-8-sig")


TRACE_TABLES = (
    "repositories",
    "repo_snapshots",
    "repo_files",
    "repo_commits",
    "repo_pulls",
    "trace_target_embeddings",
    "trace_links",
)


def test_trace_tables_have_row_level_security(pg):
    rows = pg.execute(
        text("SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY(:names)"),
        {"names": list(TRACE_TABLES)},
    ).all()
    assert dict(rows) == {name: True for name in TRACE_TABLES}


ANALYSIS_TABLES = ("analysis_runs", "analysis_findings")


def test_analysis_tables_have_row_level_security(pg):
    rows = pg.execute(
        text("SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY(:names)"),
        {"names": list(ANALYSIS_TABLES)},
    ).all()
    assert dict(rows) == {name: True for name in ANALYSIS_TABLES}


def test_drift_flow_on_postgresql(pg, client, make_user, fake_models):
    """Analyse, push a code change, get code drift findings, dismiss one, run again: the decision is kept."""
    import respx
    from sqlalchemy import update

    from app.models import RequirementApproval
    from tests.case_helpers import seed_approved
    from tests.repo_fixture import REPO_DIR
    from tests.trace_helpers import RESET, SALES, SIGN_IN, T0, FakeGitHub, embed_by_topic

    _, headers = make_user()
    project = client.post("/projects", json={"name": "PG drift"}, headers=headers).json()
    base = f"/projects/{project['id']}"
    app.dependency_overrides[get_optional_llm_client] = lambda: None
    embed_by_topic(fake_models)

    def session_factory():
        return nullcontext(pg)

    owner = (headers, base, project["id"])
    rids = [seed_approved(client, owner, session_factory, s) for s in (SIGN_IN, RESET, SALES)]
    # Approved before the fake commits, so a later code change counts as "after approval"
    pg.execute(
        update(RequirementApproval)
        .where(RequirementApproval.requirement_id.in_(rids))
        .values(approved_at=T0 - timedelta(days=1))
    )
    pg.flush()

    auth = (REPO_DIR / "app" / "auth.py").read_text(encoding="utf-8")
    with respx.mock(assert_all_called=False) as router:
        github = FakeGitHub(router)
        assert client.put(f"{base}/repo", json={"repository": "acme/shop"}, headers=headers).status_code == 200
        first = client.post(f"{base}/repo/analyze", headers=headers)
        assert first.status_code == 200, first.text
        github.push("Tidy up login", ["app/auth.py"], extra={"app/auth.py": auth.replace("email and password", "email")})
        second = client.post(f"{base}/repo/analyze", headers=headers)
        assert second.status_code == 200, second.text
        assert second.json()["drift_open"] == 2

    run = client.get(f"{base}/analysis", headers=headers).json()["run"]
    drift = {f["evidence"]["requirement"]["code"]: f for f in run["findings"] if f["rule"] == "code_drift"}
    assert set(drift) == {"REQ-001", "REQ-002"}
    assert drift["REQ-001"]["severity"] == "medium"
    assert [a["path"] for a in run["impact"]["affected"]] == ["tests/test_auth.py"]

    dismissed = client.post(
        f"{base}/analysis/findings/{drift['REQ-001']['id']}/dismiss", json={"note": "Refactor only"}, headers=headers
    )
    assert dismissed.status_code == 200 and dismissed.json()["status"] == "dismissed"

    again = client.post(f"{base}/analysis/run", json={}, headers=headers)
    assert again.status_code == 200, again.text
    assert again.json()["id"] == run["id"]
    statuses = {f["evidence"]["requirement"]["code"]: f["status"] for f in again.json()["findings"]}
    assert statuses == {"REQ-001": "dismissed", "REQ-002": "open"}

    rows = {r["requirement"]["code"]: r for r in client.get(f"{base}/trace", headers=headers).json()["rows"]}
    assert rows["REQ-001"]["drift"] is None and rows["REQ-002"]["drift"]["severity"] == "medium"


def test_trace_flow_on_postgresql(pg, client, make_user, fake_models):
    """Connect, analyse (fake GitHub), explicit + unchecked AI links with pgvector embeddings, confirm, CSV."""
    import respx

    from tests.case_helpers import seed_approved
    from tests.trace_helpers import RESET, SALES, SIGN_IN, FakeGitHub, embed_by_topic

    _, headers = make_user()
    project = client.post("/projects", json={"name": "PG trace"}, headers=headers).json()
    base = f"/projects/{project['id']}"
    app.dependency_overrides[get_optional_llm_client] = lambda: None
    embed_by_topic(fake_models)

    def session_factory():
        return nullcontext(pg)

    owner = (headers, base, project["id"])
    for statement in (SIGN_IN, RESET, SALES):
        seed_approved(client, owner, session_factory, statement)

    with respx.mock(assert_all_called=False) as router:
        github = FakeGitHub(router)
        assert client.put(f"{base}/repo", json={"repository": "acme/shop"}, headers=headers).status_code == 200
        result = client.post(f"{base}/repo/analyze", headers=headers)
        assert result.status_code == 200, result.text
        assert result.json()["explicit_added"] == 8 and result.json()["unchecked"] == 4
        again = client.post(f"{base}/repo/analyze", headers=headers).json()
        assert again["new_commits"] == 0 and github.tarball_route.call_count == 1

    rows = {r["requirement"]["code"]: r for r in client.get(f"{base}/trace", headers=headers).json()["rows"]}
    assert rows["REQ-003"]["coverage"] == "code_only"
    suggestion = next(link for link in rows["REQ-003"]["implements"] if link["target_key"] == "app/reports.py")
    confirmed = client.post(f"{base}/trace/links/{suggestion['id']}/confirm", headers=headers)
    assert confirmed.status_code == 200 and confirmed.json()["live"]
    assert pg.scalar(text("SELECT count(*) FROM trace_target_embeddings")) > 0

    csv_res = client.get(f"{base}/trace/export.csv", headers=headers)
    assert csv_res.status_code == 200 and "app/reports.py [AI suggestion, confirmed" in csv_res.content.decode("utf-8-sig")
