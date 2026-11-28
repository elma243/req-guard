"""Pair checks through the API: after extraction, on edit, accept / reject, merge and the Validate button."""

import pytest

from app.api.deps import get_optional_llm_client
from app.main import app
from app.models import RequirementEmbedding
from tests.fake_llm import FakeLLM
from tests.fake_models import BASE, vector_at

# Rule-based extraction keeps each client sentence as the statement. With the bag-of-words fake embedder the
# first two are 0.87 alike (a possible duplicate); the third is unrelated.
CHAT = (
    "20/10/26, 10:05 - Karim: Order list lagbe.\n"
    "20/10/26, 10:06 - Karim: Order list lagbe please.\n"
    "21/10/26, 09:00 - Karim: CSV export lagbe.\n"
)
OLD = "The shop shall deliver orders in 3 days."
NEW = "The shop shall deliver orders in 7 days."


@pytest.fixture
def owner(client, make_user):
    _, headers = make_user()
    project = client.post("/projects", json={"name": "Karim Traders"}, headers=headers).json()
    return headers, f"/projects/{project['id']}"


def extract(client, owner):
    headers, base = owner
    app.dependency_overrides[get_optional_llm_client] = lambda: None
    res = client.post(
        f"{base}/uploads", files=[("files", ("WhatsApp Chat with Karim.txt", CHAT.encode(), "text/plain"))], headers=headers
    )
    assert res.status_code == 200, res.text
    res = client.post(f"{base}/requirements/extract", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def listed(client, owner) -> dict[str, dict]:
    headers, base = owner
    return {r["code"]: r for r in client.get(f"{base}/requirements", headers=headers).json()}


def detail(client, owner, rid: int) -> dict:
    headers, base = owner
    return client.get(f"{base}/requirements/{rid}", headers=headers).json()


def pair_findings(client, owner, rid: int) -> list[tuple[str, str | None, str]]:
    return [
        (f["category"], f["related_code"], f["status"])
        for f in detail(client, owner, rid)["findings"]
        if f["category"] in ("duplicate", "conflict", "change_request")
    ]


def post(client, owner, path: str, body=None):
    headers, base = owner
    res = client.post(f"{base}/requirements{path}", json=body, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def edit(client, owner, rid: int, statement: str) -> dict:
    headers, base = owner
    res = client.patch(f"{base}/requirements/{rid}", json={"statement": statement}, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_extraction_finds_a_possible_duplicate(client, owner):
    result = extract(client, owner)
    assert result["requirements_created"] == 3
    assert result["similarity_unavailable_reason"] is None
    items = listed(client, owner)
    assert pair_findings(client, owner, items["REQ-001"]["id"]) == []
    assert pair_findings(client, owner, items["REQ-002"]["id"]) == [("duplicate", "REQ-001", "suggested")]
    finding = detail(client, owner, items["REQ-002"]["id"])["findings"][-1]
    assert finding["related_requirement_id"] == items["REQ-001"]["id"]
    assert finding["related_statement"] == finding["evidence"] == items["REQ-001"]["current"]["statement"]
    assert 0.85 <= finding["score"] < 1
    assert finding["reason"].startswith("Possible duplicate of REQ-001")
    assert items["REQ-002"]["has_issues"]


def test_unavailable_models_still_extract_and_validate(client, owner, fake_models):
    fake_models.unavailable = "The embedding model could not be loaded: no network"
    result = extract(client, owner)
    assert result["requirements_created"] == 3
    assert result["similarity_unavailable_reason"] == "The embedding model could not be loaded: no network"
    validated = post(client, owner, "/validate")
    assert validated["validated"] == 3
    assert validated["similarity_unavailable_reason"] == "The embedding model could not be loaded: no network"
    assert all(r["quality_score"] is not None for r in listed(client, owner).values())


def test_merge_from_a_duplicate_finding(client, owner):
    extract(client, owner)
    items = listed(client, owner)
    old, new = items["REQ-001"]["id"], items["REQ-002"]["id"]
    merged = post(client, owner, f"/{old}/merge", {"other_ids": [new]})
    assert len(merged["sources"]) == 2
    assert pair_findings(client, owner, new) == []  # merged: no longer compared
    assert listed(client, owner)["REQ-002"]["status"] == "merged"


def test_rejecting_the_older_one_clears_the_finding(client, owner):
    extract(client, owner)
    items = listed(client, owner)
    post(client, owner, f"/{items['REQ-001']['id']}/reject")
    assert pair_findings(client, owner, items["REQ-002"]["id"]) == []
    post(client, owner, f"/{items['REQ-001']['id']}/undo")
    assert pair_findings(client, owner, items["REQ-002"]["id"]) == [("duplicate", "REQ-001", "suggested")]


def test_an_edit_is_checked_again(client, owner):
    extract(client, owner)
    items = listed(client, owner)
    edit(client, owner, items["REQ-002"]["id"], "The admin shall see a monthly report.")
    assert pair_findings(client, owner, items["REQ-002"]["id"]) == []
    edit(client, owner, items["REQ-003"]["id"], "Order list lagbe.")
    assert pair_findings(client, owner, items["REQ-003"]["id"]) == [("duplicate", "REQ-001", "suggested")]


def test_accepting_the_older_one_makes_a_change_request(client, owner, fake_models):
    fake_models.embedder.vectors.update({OLD: BASE, NEW: vector_at(0.8)})
    fake_models.nli.contradict(NEW, OLD, 0.9)
    extract(client, owner)
    items = listed(client, owner)
    old, new = items["REQ-001"]["id"], items["REQ-003"]["id"]
    edit(client, owner, old, OLD)
    edit(client, owner, new, NEW)
    assert pair_findings(client, owner, new) == [("conflict", "REQ-001", "suggested")]
    assert listed(client, owner)["REQ-003"]["change_request_for"] is None

    post(client, owner, f"/{old}/accept")
    assert pair_findings(client, owner, new) == [("change_request", "REQ-001", "suggested")]
    assert listed(client, owner)["REQ-003"]["change_request_for"] == {"id": old, "code": "REQ-001"}

    post(client, owner, "/bulk", {"ids": [new], "action": "accept"})  # accepting the change keeps the record
    assert listed(client, owner)["REQ-003"]["change_request_for"] == {"id": old, "code": "REQ-001"}

    post(client, owner, f"/{new}/reject")
    assert listed(client, owner)["REQ-003"]["change_request_for"] is None


def test_validate_button_checks_every_pair(client, owner, fake_models, db_session_factory):
    extract(client, owner)
    items = listed(client, owner)
    statements = [items[c]["current"]["statement"] for c in ("REQ-001", "REQ-003")]
    fake_models.nli.contradict(*statements, 0.95)
    fake_models.embedder.vectors.update({statements[0]: BASE, statements[1]: vector_at(0.6)})
    with db_session_factory() as db:  # embeddings were stored at extraction: make them again with the new vectors
        db.query(RequirementEmbedding).delete()
        db.commit()

    result = post(client, owner, "/validate")
    assert result["similarity_unavailable_reason"] is None
    assert ("conflict", "REQ-001", "suggested") in pair_findings(client, owner, items["REQ-003"]["id"])


def test_the_llm_check_is_in_the_response(client, owner):
    extract(client, owner)
    items = listed(client, owner)
    old, new = (items[c]["current"]["statement"] for c in ("REQ-001", "REQ-002"))
    finding = detail(client, owner, items["REQ-002"]["id"])["findings"][-1]
    assert (finding["confirmation"], finding["explanation"]) == ("unconfirmed", None)  # extracted without an LLM

    llm = FakeLLM()
    llm.relate(old, new, "duplicate")
    app.dependency_overrides[get_optional_llm_client] = lambda: llm
    post(client, owner, "/validate")
    finding = detail(client, owner, items["REQ-002"]["id"])["findings"][-1]
    assert (finding["category"], finding["confirmation"], finding["explanation"]) == (
        "duplicate",
        "confirmed",
        "Fake reason: duplicate.",
    )

    llm.relations.clear()
    llm.default_relation = "unrelated"  # a new answer is only asked for new versions: this one is kept
    post(client, owner, "/validate")
    assert pair_findings(client, owner, items["REQ-002"]["id"]) == [("duplicate", "REQ-001", "suggested")]


def test_accept_answers_before_the_pair_checks(client, owner, fake_models, monkeypatch):
    """Accept changes only the status (kept for undo) and answers; models and LLM run after it, in a job that
    checks every requirement accepted meanwhile once."""
    from app.api.deps import get_optional_llm_client as llm_dependency
    from app.nlp import pair_check_jobs

    fake_models.embedder.vectors.update({OLD: BASE, NEW: vector_at(0.8)})
    fake_models.nli.contradict(NEW, OLD, 0.9)
    extract(client, owner)
    items = listed(client, owner)
    old, new, other = items["REQ-001"]["id"], items["REQ-003"]["id"], items["REQ-002"]["id"]
    edit(client, owner, old, OLD)
    edit(client, owner, new, NEW)
    llm = FakeLLM()
    app.dependency_overrides[llm_dependency] = lambda: llm

    jobs = []
    run_job = pair_check_jobs.run_pending_pair_checks
    monkeypatch.setattr(pair_check_jobs, "run_pending_pair_checks", lambda *args: jobs.append(args))
    nli_calls, embed_calls = len(fake_models.nli.calls), len(fake_models.embedder.calls)

    assert post(client, owner, f"/{old}/accept")["status"] == "accepted"
    assert post(client, owner, f"/{other}/accept")["status"] == "accepted"
    # Nothing heavy ran in the requests: no model, no LLM; the newer one is not checked again yet
    assert (len(fake_models.nli.calls), len(fake_models.embedder.calls)) == (nli_calls, embed_calls)
    assert llm.pair_calls == []
    assert pair_findings(client, owner, new) == [("conflict", "REQ-001", "suggested")]
    assert len(jobs) == 2 and pair_check_jobs.pending_pair_checks(jobs[0][1]) == {old, other}

    monkeypatch.setattr(pair_check_jobs, "run_pending_pair_checks", run_job)
    run_job(*jobs[0])  # checks both accepted requirements
    run_job(*jobs[1])  # nothing left: no second check
    assert len(fake_models.nli.calls) > nli_calls  # the fake models, in the job
    assert len(llm.pair_calls) == 1
    assert pair_findings(client, owner, new) == [("change_request", "REQ-001", "suggested")]
    assert pair_check_jobs.pending_pair_checks(jobs[0][1]) == set()

    assert post(client, owner, f"/{old}/undo")["status"] == "edited"  # the previous status was kept


def test_reject_undo_and_bulk_answer_before_the_pair_checks(client, owner, fake_models, monkeypatch):
    """Like accept: each review action answers without models or LLM, and the queued job updates the findings."""
    from app.nlp import pair_check_jobs

    fake_models.embedder.vectors.update({OLD: BASE, NEW: vector_at(0.8)})
    fake_models.nli.contradict(NEW, OLD, 0.9)
    extract(client, owner)
    items = listed(client, owner)
    old, new = items["REQ-001"]["id"], items["REQ-003"]["id"]
    edit(client, owner, old, OLD)
    edit(client, owner, new, NEW)
    run_job = pair_check_jobs.run_pending_pair_checks
    jobs = []
    monkeypatch.setattr(pair_check_jobs, "run_pending_pair_checks", lambda *args: jobs.append(args))

    def after(path, body=None, expected_status=None):
        """Do the action; nothing is checked in the request. Returns the finding after the queued job ran."""
        jobs.clear()
        before = pair_findings(client, owner, new)
        calls = (len(fake_models.nli.calls), len(fake_models.embedder.calls))
        res = post(client, owner, path, body)
        if expected_status:
            assert res["status"] == expected_status
        assert (len(fake_models.nli.calls), len(fake_models.embedder.calls)) == calls
        assert pair_findings(client, owner, new) == before
        assert len(jobs) == 1
        run_job(*jobs[0])
        return pair_findings(client, owner, new)

    assert after(f"/{old}/reject", {"reason": "Not needed"}, "rejected") == []  # no longer compared
    assert after(f"/{old}/undo", expected_status="edited") == [("conflict", "REQ-001", "suggested")]
    assert after("/bulk", {"ids": [old], "action": "accept"}) == [("change_request", "REQ-001", "suggested")]
    assert listed(client, owner)["REQ-001"]["status"] == "accepted"
    assert after("/bulk", {"ids": [old], "action": "undo"}) == [("conflict", "REQ-001", "suggested")]
