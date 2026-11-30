"""Step 11 end to end: detection after Analyze, on-demand runs, findings and decisions, settings, the drift badge on
the traceability matrix, and reading an older snapshot again. GitHub is faked with respx; no network.

The sample repo's explicit links: REQ-001 and REQ-002 -> app/auth.py with one test function each; REQ-003 ->
app/broken.py with no test.
"""

from datetime import timedelta

import pytest
import respx
from sqlalchemy import select, update

from app.models import RepoFile, RepoSnapshot, RequirementApproval, RequirementVersion
from tests.case_helpers import approve, call
from tests.clarify_helpers import make_project, use_llm
from tests.repo_fixture import REPO_DIR, sample_tarball
from tests.trace_helpers import T0, FakeGitHub, analyze, connect, embed_by_topic, requirements, rows

AUTH = (REPO_DIR / "app" / "auth.py").read_text(encoding="utf-8")
AUTH_V2 = AUTH.replace("return bool(email and password)", "return bool(email) and bool(password)")
AUTH_V3 = AUTH.replace("return bool(email and password)", "return email is not None and bool(password)")


@pytest.fixture
def github():
    with respx.mock(assert_all_called=False) as router:
        yield FakeGitHub(router)


@pytest.fixture
def project(client, make_user):
    return make_project(client, make_user)


@pytest.fixture
def setup(client, project, github, db_session_factory, fake_models):
    """Three approved requirements (approved before the fake commits), the repo connected and analysed once."""
    embed_by_topic(fake_models)
    use_llm()
    ids = requirements(client, project, db_session_factory)
    with db_session_factory() as db:
        db.execute(update(RequirementApproval).values(approved_at=T0 - timedelta(days=1)))
        db.execute(update(RequirementVersion).values(created_at=T0 - timedelta(days=2)))
        db.commit()
    connect(client, project)
    result = analyze(client, project)
    return {"ids": ids, "result": result}


def overview(client, project) -> dict:
    res = call(client, project, "GET", "/analysis")
    assert res.status_code == 200, res.text
    return res.json()


def run(client, project, body: dict | None = None) -> dict:
    res = call(client, project, "POST", "/analysis/run", body or {})
    assert res.status_code == 200, res.text
    return res.json()


def findings(run_json: dict) -> dict[tuple[str, str | None], dict]:
    """(rule, requirement code or subject path) -> finding."""
    out = {}
    for f in run_json["findings"]:
        req = f["evidence"]["requirement"]
        key = req["code"] if req else (f["evidence"]["files"][0]["path"] if f["evidence"]["files"] else None)
        out[(f["rule"], key)] = f
    return out


def decide(client, project, finding_id: int, action: str, note: str | None = None) -> dict:
    res = call(client, project, "POST", f"/analysis/findings/{finding_id}/{action}", {"note": note})
    assert res.status_code == 200, res.text
    return res.json()


# ---------- runs ----------


def test_no_repository(client, project):
    data = overview(client, project)
    assert data["repo"] is None and data["run"] is None and data["snapshots"] == []
    assert data["settings"]["impact_depth"] == 2 and len(data["settings"]["rules"]) == 10
    assert call(client, project, "POST", "/analysis/run", {}).status_code == 409


def test_first_analysis_makes_a_run_without_a_base(client, project, setup, github):
    assert setup["result"]["drift_run_id"]
    data = overview(client, project)
    current = data["run"]
    assert current["id"] == setup["result"]["drift_run_id"]
    assert current["base_sha"] is None and current["head_sha"] == github.c3
    assert current["head_title"] == "Add password reset email (REQ-002)"
    assert current["trigger"] == "analyze"
    assert any("first analysed commit" in n for n in current["notices"])
    assert current["findings"] == [] and current["impact"]["files"] == []
    assert [s["sha"] for s in data["snapshots"]] == [github.c3]
    assert data["snapshots"][0]["is_head"] and data["snapshots"][0]["current_parser"]


def test_code_change_gives_code_drift_with_impact(client, project, setup, github):
    head = github.push("Tidy up login", ["app/auth.py"], extra={"app/auth.py": AUTH_V2})
    result = analyze(client, project)
    assert result["drift_open"] == 2 and result["drift_high"] == 0
    assert any("Change detection: 2 open finding(s)" in n for n in result["notices"])

    current = overview(client, project)["run"]
    assert (current["base_sha"], current["head_sha"]) == (github.c3, head)
    impact = current["impact"]
    assert impact["files"] == [
        {"path": "app/auth.py", "change": "modified", "kind": "code", "old_path": None, "content_changed": True}
    ]
    assert [(f["qualname"], f["change"]) for f in impact["functions"]] == [("login", "modified")]
    assert [(a["path"], a["depth"], a["via"]) for a in impact["affected"]] == [
        ("tests/test_auth.py", 1, "app/auth.py")
    ]
    assert {r["code"] for r in impact["requirements"]} == {"REQ-001", "REQ-002"}
    assert impact["counts"]["modified"] == 1

    found = findings(current)
    assert set(found) == {("code_drift", "REQ-001"), ("code_drift", "REQ-002")}
    drift = found[("code_drift", "REQ-001")]
    assert drift["severity"] == "medium" and drift["risk_rules"] == ["approved_requirement"]
    assert drift["status"] == "open" and drift["origin"] == "rule"
    assert "may be outdated" in drift["title"]
    assert drift["evidence"]["commits"] == [head]
    assert drift["evidence"]["head_sha"] == head and drift["evidence"]["base_sha"] == github.c3
    assert drift["evidence"]["tests"] == [
        {"key": "tests/test_auth.py::test_req_001_login_with_valid_password", "changed": False}
    ]


def test_dismissed_finding_stays_dismissed_until_the_evidence_changes(client, project, setup, github):
    first = github.push("Tidy up login", ["app/auth.py"], extra={"app/auth.py": AUTH_V2})
    analyze(client, project)
    found = findings(overview(client, project)["run"])
    dismissed = decide(client, project, found[("code_drift", "REQ-001")]["id"], "dismiss", "Refactor only")
    assert dismissed["status"] == "dismissed" and dismissed["note"] == "Refactor only" and dismissed["decided_by"]

    # The same comparison again: the row is updated in place and keeps the decision
    again = run(client, project)
    assert again["id"] == dismissed["run_id"]
    kept = findings(again)
    assert kept[("code_drift", "REQ-001")]["status"] == "dismissed"
    assert kept[("code_drift", "REQ-002")]["status"] == "open"
    assert again["summary"]["by_status"] == {"open": 1, "acknowledged": 0, "dismissed": 1}

    # A commit that does not touch the linked code: nothing to report in that window
    second = github.push("Docs", ["README.md"], extra={"app/auth.py": AUTH_V2, "README.md": "Shop\n"})
    analyze(client, project)
    assert [f["rule"] for f in overview(client, project)["run"]["findings"]] == []

    # Another run that sees the same change (same content, same requirement version): still dismissed
    wide = run(client, project, {"base_sha": github.c3, "head_sha": second})
    assert wide["id"] != again["id"]
    carried = findings(wide)[("code_drift", "REQ-001")]
    assert carried["status"] == "dismissed" and carried["note"] == "Refactor only"
    assert findings(wide)[("code_drift", "REQ-002")]["status"] == "open"

    # The linked code changes again: the evidence is new, so it is open again with a flag
    github.push("Change login again", ["app/auth.py"], extra={"app/auth.py": AUTH_V3})
    analyze(client, project)
    back = findings(overview(client, project)["run"])[("code_drift", "REQ-001")]
    assert back["status"] == "open" and back["evidence_changed"] and back["note"] == "Refactor only"
    assert back["evidence"]["base_sha"] == second and back["evidence"]["commits"] != [first]


def test_acknowledge_and_reopen(client, project, setup, github):
    github.push("Tidy up login", ["app/auth.py"], extra={"app/auth.py": AUTH_V2})
    analyze(client, project)
    finding = findings(overview(client, project)["run"])[("code_drift", "REQ-002")]
    seen = decide(client, project, finding["id"], "acknowledge", "Checking with the client")
    assert seen["status"] == "acknowledged" and seen["note"] == "Checking with the client"
    reopened = decide(client, project, finding["id"], "reopen")
    assert reopened["status"] == "open" and reopened["note"] == "Checking with the client"
    assert call(client, project, "POST", "/analysis/findings/999999/dismiss", {}).status_code == 404


def test_untested_code_change_is_high_and_shows_on_the_matrix(client, project, setup, github):
    github.push("Finish the export (REQ-003)", ["app/broken.py"], extra={"app/broken.py": "# REQ-003\ndef ok():\n    pass\n"})
    result = analyze(client, project)
    assert result["drift_high"] == 1
    current = overview(client, project)["run"]
    gap = findings(current)[("test_gap", "REQ-003")]
    assert gap["severity"] == "high"
    assert gap["risk_rules"] == ["approved_requirement", "untested_change"]
    assert "possible test gap" in gap["title"]
    assert [(f["qualname"], f["change"]) for f in gap["evidence"]["functions"]] == [("ok", "added")]

    matrix_rows = rows(client, project)
    assert matrix_rows["REQ-003"]["drift"] == {"count": 1, "open": 1, "severity": "high", "finding_id": gap["id"]}
    assert matrix_rows["REQ-001"]["drift"] is None
    rid = setup["ids"][2]
    assert call(client, project, "GET", f"/trace/requirements/{rid}").json()["drift"]["finding_id"] == gap["id"]

    decide(client, project, gap["id"], "dismiss")
    assert rows(client, project)["REQ-003"]["drift"] is None


def test_broken_links_and_dependency_change(client, project, setup, github):
    github.push("Move tests, pin httpx", ["tests/test_auth.py", "requirements.txt"])
    github.tarball = sample_tarball(drop=("tests/test_auth.py",), extra={"requirements.txt": "httpx==0.28\n"})
    analyze(client, project)
    found = findings(overview(client, project)["run"])
    broken = found[("broken_link", "REQ-001")]
    assert "was deleted" in broken["message"]
    assert broken["evidence"]["links"][0]["key"] == "tests/test_auth.py::test_req_001_login_with_valid_password"
    assert broken["severity"] == "medium"
    assert ("broken_link", "REQ-002") in found
    dep = found[("dependency_change", "requirements.txt")]
    assert dep["severity"] == "medium" and dep["requirement_id"] is None
    assert "requirements.txt" in overview(client, project)["run"]["impact"]["dependency_files"]


def test_requirement_drift_after_an_approved_update(client, project, setup, db_session_factory):
    rid = setup["ids"][0]
    with db_session_factory() as db:
        db.add(
            RequirementVersion(
                requirement_id=rid,
                version=2,
                statement="The customer shall sign in with an email address or a phone number.",
                type="functional",
                origin="user",
            )
        )
        db.commit()
    approve(client, project, rid)
    current = run(client, project)
    drift = findings(current)[("requirement_drift", "REQ-001")]
    assert drift["severity"] == "medium"
    assert "code may be outdated" in drift["title"]
    assert drift["evidence"]["requirement"]["version"] == 2
    assert drift["evidence"]["requirement"]["statement"].endswith("or a phone number.")
    assert drift["evidence"]["code_last_changed_at"].startswith("2026-11-10")


def test_settings(client, project, setup, github):
    res = call(client, project, "GET", "/analysis/settings")
    assert res.status_code == 200 and res.json()["critical_paths"] == []
    body = {"disabled": ["approved_requirement"], "impact_depth": 1, "wide_impact_threshold": 1,
            "critical_paths": ["app/auth.py", "app/auth.py"]}
    saved = call(client, project, "PUT", "/analysis/settings", body)
    assert saved.status_code == 200, saved.text
    assert saved.json()["critical_paths"] == ["app/auth.py"] and saved.json()["disabled"] == ["approved_requirement"]
    assert call(client, project, "PUT", "/analysis/settings", {"impact_depth": 9}).status_code == 422
    assert call(client, project, "PUT", "/analysis/settings", {"disabled": ["nope"]}).status_code == 422

    github.push("Tidy up login", ["app/auth.py"], extra={"app/auth.py": AUTH_V2})
    analyze(client, project)
    current = overview(client, project)["run"]
    found = findings(current)
    drift = found[("code_drift", "REQ-001")]
    assert drift["severity"] == "high" and drift["risk_rules"] == ["wide_impact", "critical_path"]
    assert found[("critical_path", "app/auth.py")]["category"] == "critical_change"
    assert found[("wide_impact", "app/auth.py")]["severity"] == "high"  # touches the critical file too
    assert current["impact"]["depth"] == 1


def test_manual_run_checks_the_commits(client, project, setup, github):
    head = github.c3
    assert call(client, project, "POST", "/analysis/run", {"base_sha": head}).status_code == 422
    assert call(client, project, "POST", "/analysis/run", {"base_sha": "a" * 40}).status_code == 422
    assert call(client, project, "POST", "/analysis/run", {"head_sha": "b" * 40}).status_code == 422
    assert call(client, project, "POST", "/analysis/run", {"base_sha": "not-a-sha"}).status_code == 422
    manual = run(client, project)
    assert manual["trigger"] == "manual" and manual["base_sha"] is None
    assert call(client, project, "GET", f"/analysis/runs/{manual['id']}").json()["id"] == manual["id"]
    assert call(client, project, "GET", "/analysis/runs/999999").status_code == 404


def test_older_snapshot_is_read_again(client, project, setup, github, db_session_factory):
    with db_session_factory() as db:
        snapshot = db.scalar(select(RepoSnapshot))
        snapshot.parser_version = 1
        db.execute(update(RepoFile).values(content_hash=None, imports=[]))
        db.commit()
    assert not overview(client, project)["snapshots"][0]["current_parser"]
    calls = github.tarball_route.call_count
    analyze(client, project)
    assert github.tarball_route.call_count == calls + 1
    with db_session_factory() as db:
        snapshot = db.scalar(select(RepoSnapshot))
        assert snapshot.parser_version == 2
        assert all(f.content_hash for f in snapshot.files)
    # An unchanged head is not downloaded again
    analyze(client, project)
    assert github.tarball_route.call_count == calls + 1


def test_run_is_made_after_every_analysis(client, project, setup, github):
    again = analyze(client, project)
    assert again["drift_run_id"] == setup["result"]["drift_run_id"]  # same pair, updated in place
    head = github.push("Docs", ["README.md"], extra={"README.md": "Shop\n"})
    moved = analyze(client, project)
    assert moved["drift_run_id"] != again["drift_run_id"]
    assert overview(client, project)["run"]["head_sha"] == head
