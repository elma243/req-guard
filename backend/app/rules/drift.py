"""Drift rules (Step 11, FR-15): has a requirement moved apart from its linked code and tests? Plain code (rule 4).

The input is plain data (RequirementFacts, Window), so every rule can be tested without a database.

- A requirement's links: its live trace links (explicit and not rejected, or accepted) to a code file ("code") and
  to a test file or test function ("tests"). Commit and PR links are history, not code, and are not used here.
- The window is base -> head, two analysed snapshots. A linked file or test "changed" when the snapshot diff says
  so (app/code/diff.py); a test function link looks at that function only.
- A path's change time is the newest stored commit up to the head that touched it (`Window.last_changed`);
  for a changed path without one (commit file lists not read yet) it is the head commit's time.
- A requirement "changed" when its current version is newer than version 1 and was made after the base commit.

| Rule              | When                                                                                     |
|-------------------|------------------------------------------------------------------------------------------|
| requirement_drift | The requirement's current version (2 or later) was made after every recorded change of its linked code and tests. Uses the whole stored commit history, so it stays until the code or tests change. |
| code_drift        | Linked code changed in the window after the requirement was approved; the requirement did not change; it has linked tests and none of them changed. |
| test_gap          | Linked code changed in the window and no linked test changed, and either it has no linked tests or the requirement changed too. Not when requirement_drift already fired. |
| broken_link       | A live link's file, test file or test function is not in the head snapshot (deleted, renamed, or already missing). |

code_drift and test_gap never both fire for one requirement (the lead's choice: one finding per change).
Wording stays cautious (NFR-02): "may be outdated", "possible test gap".
"""

from dataclasses import dataclass, field
from datetime import UTC, datetime

from app.code.diff import FileChange, FileState, SnapshotDiff
from app.rules.findings import FindingDraft

DRIFT_RULES = {
    "requirement_drift": "Requirement changed after its linked code and tests",
    "code_drift": "Linked code changed, requirement and tests did not",
    "test_gap": "Linked code changed without a test change",
    "broken_link": "Linked file or test is missing",
}

CODE_CHANGES = ("added", "modified", "renamed")


def _aware(value: datetime | None) -> datetime | None:
    """SQLite returns naive datetimes; they are UTC."""
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=UTC)


@dataclass(frozen=True)
class LinkFact:
    link_id: int
    target_type: str  # file | test_file | test_function
    key: str

    @property
    def path(self) -> str:
        return self.key.split("::", 1)[0]

    @property
    def qualname(self) -> str | None:
        return self.key.split("::", 1)[1] if "::" in self.key else None

    @property
    def is_test(self) -> bool:
        return self.target_type in ("test_file", "test_function")


@dataclass
class RequirementFacts:
    id: int
    code: str
    statement: str
    version: int
    version_created_at: datetime | None
    approved: bool
    approved_at: datetime | None
    links: list[LinkFact] = field(default_factory=list)

    @property
    def code_links(self) -> list[LinkFact]:
        return [link for link in self.links if not link.is_test]

    @property
    def test_links(self) -> list[LinkFact]:
        return [link for link in self.links if link.is_test]


@dataclass
class Window:
    base_sha: str | None
    head_sha: str
    base_time: datetime | None
    head_time: datetime | None
    diff: SnapshotDiff
    head_files: dict[str, FileState]
    # Newest commit time per path, over the stored history up to the head
    last_changed: dict[str, datetime] = field(default_factory=dict)
    # Commits inside the window per path (newest first)
    commits: dict[str, list[str]] = field(default_factory=dict)

    @property
    def has_base(self) -> bool:
        return self.base_sha is not None

    def change_time(self, path: str) -> datetime | None:
        return _aware(self.last_changed.get(path)) or _aware(self.head_time)

    def head_symbols(self, path: str) -> set[str]:
        f = self.head_files.get(path)
        return {s["qualname"] for s in f.symbols} if f else set()


# ---------- what changed for one link ----------


def code_change(window: Window, link: LinkFact) -> FileChange | None:
    """The change of a linked code file in the window, when its content changed (not deleted)."""
    change = window.diff.file(link.path)
    if change is None or change.change not in CODE_CHANGES or not change.content_changed:
        return None
    return change


def test_changed(window: Window, link: LinkFact) -> bool:
    if link.target_type == "test_function":
        fn = window.diff.function(link.path, link.qualname or "")
        return fn is not None and fn.change in ("added", "modified", "renamed")
    return code_change(window, link) is not None


def _short(sha: str | None) -> str:
    return (sha or "")[:7]


def _requirement_evidence(r: RequirementFacts) -> dict:
    return {"id": r.id, "code": r.code, "version": r.version, "statement": r.statement}


def _base_evidence(window: Window, r: RequirementFacts) -> dict:
    return {
        "requirement": _requirement_evidence(r),
        "base_sha": window.base_sha,
        "head_sha": window.head_sha,
        "links": [{"id": link.link_id, "target_type": link.target_type, "key": link.key} for link in r.links],
    }


def _file_evidence(window: Window, changes: list[FileChange]) -> tuple[list[dict], list[dict], list[str]]:
    files, functions, commits = [], [], []
    for c in changes:
        files.append(c.as_dict())
        functions += [fn.as_dict() for fn in window.diff.functions_in(c.path) if fn.kind != "class"]
        for sha in window.commits.get(c.path, []):
            if sha not in commits:
                commits.append(sha)
    return files, functions, commits


def _content_key(window: Window, paths: list[str]) -> list:
    return sorted((p, window.head_files[p].content_hash if p in window.head_files else None) for p in paths)


def _names(items: list[str], limit: int = 3) -> str:
    shown = ", ".join(items[:limit])
    return shown + (f" and {len(items) - limit} more" if len(items) > limit else "")


# ---------- the rules ----------


def requirement_drift(r: RequirementFacts, window: Window) -> FindingDraft | None:
    changed_at = _aware(r.version_created_at)
    if r.version < 2 or changed_at is None or not r.links:
        return None
    paths = sorted({link.path for link in r.links})
    times = []
    for p in paths:
        t = _aware(window.last_changed.get(p))
        if t is None and window.diff.file(p) is not None:
            t = _aware(window.head_time)  # changed in the window; its commit's file list is not read yet
        if t is not None:
            times.append(t)
    latest = max(times) if times else None
    if latest is not None and latest >= changed_at:
        return None
    when = f"last changed {latest:%Y-%m-%d}" if latest else "have no recorded change"
    evidence = _base_evidence(window, r) | {
        "requirement_changed_at": changed_at.isoformat(),
        "code_last_changed_at": latest.isoformat() if latest else None,
        "files": [
            {"path": p, "change": "unchanged", "kind": window.head_files[p].kind if p in window.head_files else None}
            for p in paths
        ],
    }
    return FindingDraft(
        category="requirement_drift",
        rule="requirement_drift",
        requirement_id=r.id,
        subject="requirement",
        title=f"{r.code} changed after its linked code and tests: the code may be outdated",
        message=(
            f"{r.code} has version {r.version} from {changed_at:%Y-%m-%d}, but its linked files ({_names(paths)}) "
            f"{when}. The code and tests may still follow an earlier version of the requirement."
        ),
        recommended_check=(
            f"Compare version {r.version} of {r.code} with {_names(paths)} and update the code and tests if they "
            "no longer match."
        ),
        evidence=evidence,
        evidence_key=["requirement_drift", r.version, _content_key(window, paths)],
        paths=paths,
        approved=r.approved,
        has_code_links=bool(r.code_links),
        has_test_links=bool(r.test_links),
    )


def _requirement_changed_in_window(r: RequirementFacts, window: Window) -> bool:
    changed_at = _aware(r.version_created_at)
    base = _aware(window.base_time)
    return r.version >= 2 and changed_at is not None and base is not None and changed_at > base


def code_and_test_drift(r: RequirementFacts, window: Window, requirement_drift_fired: bool) -> FindingDraft | None:
    """code_drift or test_gap (never both): linked code changed in the window and no linked test changed."""
    if not window.has_base:
        return None
    changes = [c for link in r.code_links if (c := code_change(window, link)) is not None]
    if not changes:
        return None
    if any(test_changed(window, link) for link in r.test_links):
        return None
    req_changed = _requirement_changed_in_window(r, window)
    approved_at = _aware(r.approved_at)
    files, functions, commits = _file_evidence(window, changes)
    paths = [c.path for c in changes]
    tests = sorted({link.key for link in r.test_links})
    evidence = _base_evidence(window, r) | {
        "files": files,
        "functions": functions,
        "commits": commits,
        "tests": [{"key": key, "changed": False} for key in tests],
    }
    key = _content_key(window, paths)
    fn_names = [f"{fn['qualname']}()" for fn in functions if fn["kind"] != "test"]
    changed_text = _names(paths) + (f" ({_names(fn_names)})" if fn_names else "")
    common = dict(
        requirement_id=r.id,
        evidence=evidence,
        paths=paths,
        approved=r.approved,
        has_code_links=True,
        has_test_links=bool(r.test_links),
    )

    if r.test_links and not req_changed:
        if not r.approved or approved_at is None:
            return None
        if not any((window.change_time(p) or approved_at) > approved_at for p in paths):
            return None  # the code changed before the requirement was approved
        return FindingDraft(
            category="code_drift",
            rule="code_drift",
            subject="code",
            title=f"Code linked to {r.code} changed: the requirement or tests may be outdated",
            message=(
                f"{changed_text} changed between {_short(window.base_sha)} and {_short(window.head_sha)}, after "
                f"{r.code} was approved. Neither the requirement nor its linked tests ({_names(tests)}) changed."
            ),
            recommended_check=(
                f"Check whether {r.code} still describes what the code does, and whether {_names(tests)} still "
                "checks the changed behaviour."
            ),
            evidence_key=["code_drift", r.version, key, tests],
            **common,
        )

    if requirement_drift_fired:
        return None
    reason = (
        f"{r.code} has no linked test"
        if not r.test_links
        else f"{r.code} also changed (version {r.version}) and none of its linked tests ({_names(tests)}) changed"
    )
    return FindingDraft(
        category="test_gap",
        rule="test_gap",
        subject="tests",
        title=f"Code linked to {r.code} changed without a test change: possible test gap",
        message=f"{changed_text} changed between {_short(window.base_sha)} and {_short(window.head_sha)}; {reason}.",
        recommended_check=(
            f"Check that a test covers the changed behaviour of {_names(paths)} for {r.code}, and link it on the "
            "Traceability page."
        ),
        evidence_key=["test_gap", r.version, key, tests],
        **common,
    )


def broken_links(r: RequirementFacts, window: Window) -> list[FindingDraft]:
    drafts = []
    for link in r.links:
        present = link.path in window.head_files
        if link.target_type == "test_function" and present:
            present = (link.qualname or "") in window.head_symbols(link.path)
        if present:
            continue
        what = "test" if link.target_type == "test_function" else "file"
        file_change = window.diff.file(link.path)
        fn_change = window.diff.function(link.path, link.qualname or "") if link.qualname else None
        renamed_to = None
        if fn_change is not None and fn_change.change == "renamed":
            renamed_to = f"{fn_change.path}::{fn_change.qualname}"
        elif file_change is not None and file_change.change == "renamed":
            renamed_to = file_change.path + (f"::{link.qualname}" if link.qualname else "")
        if renamed_to:
            how, check = f"may have been renamed to {renamed_to}", f"Link {r.code} to {renamed_to} if it is the same {what}."
        elif (fn_change is not None and fn_change.change == "deleted") or (
            file_change is not None and file_change.change == "deleted"
        ):
            how, check = (
                f"was deleted between {_short(window.base_sha)} and {_short(window.head_sha)}",
                f"Check whether {r.code} is still implemented and tested somewhere else, and update its links.",
            )
        else:
            how, check = (
                f"is not in the analysed commit {_short(window.head_sha)}",
                f"Check whether the {what} moved, and update or reject the link on the Traceability page.",
            )
        commits = window.commits.get(link.path, [])
        evidence = _base_evidence(window, r) | {
            "links": [{"id": link.link_id, "target_type": link.target_type, "key": link.key}],
            "files": [file_change.as_dict()] if file_change else [{"path": link.path, "change": "missing"}],
            "functions": [fn_change.as_dict()] if fn_change else [],
            "commits": commits,
            "renamed_to": renamed_to,
        }
        drafts.append(
            FindingDraft(
                category="broken_link",
                rule="broken_link",
                requirement_id=r.id,
                subject=f"{link.target_type}:{link.key}",
                title=f"Link from {r.code} to {link.key} may be broken",
                message=f"{r.code} is linked to the {what} {link.key}, which {how}.",
                recommended_check=check,
                evidence=evidence,
                evidence_key=["broken_link", link.key, renamed_to],
                paths=[link.path],
                approved=r.approved,
                has_code_links=bool(r.code_links),
                has_test_links=bool(r.test_links),
            )
        )
    return drafts


def detect_drift(requirements: list[RequirementFacts], window: Window, enabled) -> list[FindingDraft]:
    """Every drift finding of the window. `enabled(rule_id)` says which rules are on."""
    drafts: list[FindingDraft] = []
    for r in requirements:
        fired = False
        if enabled("requirement_drift"):
            draft = requirement_drift(r, window)
            if draft is not None:
                drafts.append(draft)
                fired = True
        draft = code_and_test_drift(r, window, fired)
        if draft is not None and enabled(draft.rule):
            drafts.append(draft)
        if enabled("broken_link"):
            drafts += broken_links(r, window)
    return drafts
