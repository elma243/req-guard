"""Step 11 drift rules (app/rules/drift.py), one by one, on plain facts: no database, no GitHub."""

from datetime import UTC, datetime, timedelta

from app.code.diff import FileState, diff_snapshots
from app.code.parser import parse_python
from app.rules.drift import LinkFact, RequirementFacts, Window, detect_drift

T = datetime(2026, 11, 20, 12, 0, tzinfo=UTC)
BASE, HEAD = "b" * 40, "h" * 40

AUTH = "def login(email):\n    return bool(email)\n\n\ndef reset(email):\n    return email\n"
TESTS = "def test_login():\n    assert True\n\n\ndef test_reset():\n    assert True\n"


def state(path: str, source: str) -> FileState:
    parsed = parse_python(path, source)
    return FileState(path, parsed.kind, parsed.content_hash, tuple(parsed.symbols), tuple(parsed.imports))


def window(head_files: dict[str, str], base_files: dict[str, str] | None = None, **times) -> Window:
    base_files = {"app/auth.py": AUTH, "tests/test_auth.py": TESTS} if base_files is None else base_files
    base = [state(p, s) for p, s in base_files.items()]
    head = [state(p, s) for p, s in head_files.items()]
    return Window(
        base_sha=BASE,
        head_sha=HEAD,
        base_time=times.get("base_time", T),
        head_time=times.get("head_time", T + timedelta(days=2)),
        diff=diff_snapshots(base, head),
        head_files={f.path: f for f in head},
        last_changed=times.get("last_changed", {}),
        commits=times.get("commits", {}),
    )


def requirement(version: int = 1, changed: datetime | None = None, approved: bool = True, tests: bool = True,
                test_function: bool = False) -> RequirementFacts:
    links = [LinkFact(1, "file", "app/auth.py")]
    if tests:
        links.append(
            LinkFact(2, "test_function", "tests/test_auth.py::test_login")
            if test_function
            else LinkFact(2, "test_file", "tests/test_auth.py")
        )
    return RequirementFacts(
        id=7,
        code="REQ-007",
        statement="The customer shall sign in with an email address.",
        version=version,
        version_created_at=changed or T - timedelta(days=10),
        approved=approved,
        approved_at=T - timedelta(days=5) if approved else None,
        links=links,
    )


def run(r: RequirementFacts, w: Window, off: tuple[str, ...] = ()) -> dict[str, object]:
    return {d.rule: d for d in detect_drift([r], w, lambda rule: rule not in off)}


CODE_CHANGED = {"app/auth.py": AUTH.replace("bool(email)", "email is not None"), "tests/test_auth.py": TESTS}
BOTH_CHANGED = {"app/auth.py": CODE_CHANGED["app/auth.py"], "tests/test_auth.py": TESTS.replace("True", "1")}
UNCHANGED = {"app/auth.py": AUTH, "tests/test_auth.py": TESTS}


# ---------- requirement drift ----------


def test_requirement_drift_when_the_requirement_changed_after_the_code():
    r = requirement(version=2, changed=T + timedelta(days=1))
    w = window(UNCHANGED, last_changed={"app/auth.py": T - timedelta(days=3)})
    found = run(r, w)
    assert set(found) == {"requirement_drift"}
    d = found["requirement_drift"]
    assert d.category == "requirement_drift" and d.requirement_id == 7
    assert "may be outdated" in d.title and "REQ-007" in d.title
    assert d.evidence["requirement"]["version"] == 2
    assert d.evidence["code_last_changed_at"].startswith("2026-11-17")


def test_no_requirement_drift_when_the_code_changed_after_the_requirement():
    r = requirement(version=2, changed=T - timedelta(days=1))
    w = window(BOTH_CHANGED, last_changed={"app/auth.py": T + timedelta(days=1)})
    assert "requirement_drift" not in run(r, w)


def test_no_requirement_drift_for_a_first_version():
    assert run(requirement(version=1, changed=T + timedelta(days=1)), window(UNCHANGED)) == {}


def test_requirement_drift_uses_the_head_time_for_a_change_without_a_commit_list():
    # The file changed in the window, but its commit's file list was not read: the head time counts
    r = requirement(version=2, changed=T + timedelta(days=1))
    assert "requirement_drift" not in run(r, window(BOTH_CHANGED, head_time=T + timedelta(days=2)))
    assert "requirement_drift" in run(r, window(BOTH_CHANGED, head_time=T + timedelta(hours=12)))


# ---------- code drift ----------


def test_code_drift_when_only_the_code_changed():
    found = run(requirement(), window(CODE_CHANGED, commits={"app/auth.py": ["c" * 40]}))
    assert set(found) == {"code_drift"}
    d = found["code_drift"]
    assert "requirement or tests may be outdated" in d.title
    assert d.evidence["files"][0]["path"] == "app/auth.py"
    assert [f["qualname"] for f in d.evidence["functions"]] == ["login"]
    assert d.evidence["commits"] == ["c" * 40]
    assert d.evidence["tests"] == [{"key": "tests/test_auth.py", "changed": False}]


def test_no_code_drift_when_a_linked_test_changed():
    assert run(requirement(), window(BOTH_CHANGED)) == {}


def test_test_function_link_looks_at_its_own_function():
    other_test_changed = {"app/auth.py": CODE_CHANGED["app/auth.py"], "tests/test_auth.py": TESTS.replace(
        "def test_reset():\n    assert True", "def test_reset():\n    assert 1")}
    found = run(requirement(test_function=True), window(other_test_changed))
    assert set(found) == {"code_drift"}  # test_reset changed, but the link is to test_login
    own_test_changed = {"app/auth.py": CODE_CHANGED["app/auth.py"], "tests/test_auth.py": TESTS.replace(
        "def test_login():\n    assert True", "def test_login():\n    assert 1")}
    assert run(requirement(test_function=True), window(own_test_changed)) == {}


def test_no_code_drift_when_the_code_changed_before_approval():
    r = requirement()
    w = window(CODE_CHANGED, last_changed={"app/auth.py": T - timedelta(days=6)})
    assert run(r, w) == {}


def test_no_code_drift_for_an_unapproved_requirement():
    assert run(requirement(approved=False), window(CODE_CHANGED)) == {}


# ---------- test gap ----------


def test_test_gap_when_there_are_no_linked_tests():
    found = run(requirement(tests=False), window(CODE_CHANGED))
    assert set(found) == {"test_gap"}
    d = found["test_gap"]
    assert "possible test gap" in d.title
    assert "has no linked test" in d.message
    assert d.has_code_links and not d.has_test_links


def test_test_gap_when_the_requirement_changed_too():
    # Requirement v2 made inside the window, then the code changed after it (so no requirement drift)
    r = requirement(version=2, changed=T + timedelta(hours=6))
    w = window(CODE_CHANGED, last_changed={"app/auth.py": T + timedelta(days=1)})
    found = run(r, w)
    assert set(found) == {"test_gap"}
    assert "also changed (version 2)" in found["test_gap"].message


def test_code_drift_and_test_gap_never_both():
    for r in (requirement(), requirement(tests=False), requirement(version=2, changed=T + timedelta(hours=6))):
        rules = set(run(r, window(CODE_CHANGED, last_changed={"app/auth.py": T + timedelta(days=1)})))
        assert not {"code_drift", "test_gap"} <= rules


def test_no_test_gap_after_requirement_drift():
    r = requirement(version=2, changed=T + timedelta(days=1), tests=False)
    w = window(CODE_CHANGED, last_changed={"app/auth.py": T + timedelta(hours=1)})
    assert set(run(r, w)) == {"requirement_drift"}


def test_nothing_without_a_base():
    w = window(CODE_CHANGED, base_files={})
    w.base_sha, w.base_time = None, None
    w.diff = diff_snapshots([], [])
    assert run(requirement(tests=False), w) == {}


# ---------- broken link ----------


def test_broken_link_when_the_file_was_deleted():
    found = run(requirement(), window({"tests/test_auth.py": TESTS}))
    d = found["broken_link"]
    assert d.subject == "file:app/auth.py"
    assert "was deleted between bbbbbbb and hhhhhhh" in d.message
    assert d.evidence["links"] == [{"id": 1, "target_type": "file", "key": "app/auth.py"}]


def test_broken_link_when_the_file_was_renamed():
    found = run(requirement(), window({"app/accounts.py": AUTH, "tests/test_auth.py": TESTS}))
    d = found["broken_link"]
    assert d.evidence["renamed_to"] == "app/accounts.py"
    assert "may have been renamed to app/accounts.py" in d.message


def test_broken_link_when_a_test_function_was_renamed():
    renamed = {"app/auth.py": AUTH, "tests/test_auth.py": TESTS.replace("def test_login", "def test_sign_in")}
    d = run(requirement(test_function=True), window(renamed))["broken_link"]
    assert d.evidence["renamed_to"] == "tests/test_auth.py::test_sign_in"
    assert d.subject == "test_function:tests/test_auth.py::test_login"


def test_broken_link_when_already_missing():
    w = window({"tests/test_auth.py": TESTS}, base_files={"tests/test_auth.py": TESTS})
    assert "is not in the analysed commit" in run(requirement(), w)["broken_link"].message


def test_rules_can_be_turned_off():
    assert run(requirement(tests=False), window(CODE_CHANGED), off=("test_gap",)) == {}
    assert run(requirement(), window({"tests/test_auth.py": TESTS}), off=("broken_link",)) == {}


def test_fingerprint_is_stable_and_evidence_hash_follows_the_content():
    a = run(requirement(), window(CODE_CHANGED))["code_drift"]
    b = run(requirement(), window(CODE_CHANGED, commits={"app/auth.py": ["d" * 40]}))["code_drift"]
    assert a.fingerprint == b.fingerprint and a.evidence_hash == b.evidence_hash  # commits are not content
    again = {"app/auth.py": AUTH.replace("bool(email)", "email != ''"), "tests/test_auth.py": TESTS}
    c = run(requirement(), window(again))["code_drift"]
    assert c.fingerprint == a.fingerprint and c.evidence_hash != a.evidence_hash
