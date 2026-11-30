"""Step 11 change impact, part 1: parser hashes and imports, and the snapshot diff (app/code/diff.py). Pure code."""

from app.code.diff import FileState, diff_snapshots
from app.code.parser import parse_python, parse_tarball
from tests.repo_fixture import sample_tarball

AUTH = '''"""Auth."""
from app import models
from .utils import slug


def login(email, password):
    return bool(email and password)


def reset_password(email):
    """Send a reset link."""
    return f"sent to {email}"


class Session:
    timeout = 30

    def close(self):
        return None
'''


def state(path: str, source: str) -> FileState:
    parsed = parse_python(path, source)
    return FileState(path, parsed.kind, parsed.content_hash, tuple(parsed.symbols), tuple(parsed.imports))


def symbol(source: str, qualname: str, path: str = "app/auth.py") -> dict:
    return next(s for s in parse_python(path, source).symbols if s["qualname"] == qualname)


# ---------- parser ----------


def test_parser_records_imports():
    parsed = parse_python("app/auth.py", AUTH + "\n\ndef lazy():\n    import json\n    return json\n")
    assert parsed.imports == [
        {"module": "app", "names": ["models"], "level": 0},
        {"module": "utils", "names": ["slug"], "level": 1},
        {"module": "json", "names": [], "level": 0},
    ]


def test_symbol_hash_ignores_position_and_name_but_not_code():
    moved = "\n\n\n" + AUTH
    assert symbol(AUTH, "login")["hash"] == symbol(moved, "login")["hash"]
    renamed = AUTH.replace("def login(", "def sign_in(")
    assert symbol(AUTH, "login")["hash"] == symbol(renamed, "sign_in")["hash"]
    edited = AUTH.replace("bool(email and password)", "bool(email) and bool(password)")
    assert symbol(AUTH, "login")["hash"] != symbol(edited, "login")["hash"]


def test_class_hash_leaves_out_methods():
    edited_method = AUTH.replace("return None", "return 1")
    assert symbol(AUTH, "Session")["hash"] == symbol(edited_method, "Session")["hash"]
    assert symbol(AUTH, "Session.close")["hash"] != symbol(edited_method, "Session.close")["hash"]
    edited_class = AUTH.replace("timeout = 30", "timeout = 60")
    assert symbol(AUTH, "Session")["hash"] != symbol(edited_class, "Session")["hash"]


def test_tarball_hashes_every_file():
    repo = parse_tarball(sample_tarball())
    by_path = {f.path: f for f in repo.files}
    assert all(f.content_hash and len(f.content_hash) == 40 for f in repo.files)
    assert by_path["README.md"].kind == "other" and by_path["README.md"].content_hash
    assert {"module": "app.auth", "names": ["login", "reset_password"], "level": 0} in by_path["tests/test_auth.py"].imports
    changed = {f.path: f for f in parse_tarball(sample_tarball(extra={"README.md": "new"})).files}
    assert changed["README.md"].content_hash != by_path["README.md"].content_hash
    assert changed["app/auth.py"].content_hash == by_path["app/auth.py"].content_hash


# ---------- diff ----------


def changes(diff) -> dict[str, tuple]:
    return {f.path: (f.change, f.old_path, f.content_changed) for f in diff.files}


def fn_changes(diff) -> dict[str, tuple]:
    return {fn.qualname: (fn.change, fn.old_qualname) for fn in diff.functions}


def test_no_change():
    files = [state("app/auth.py", AUTH)]
    diff = diff_snapshots(files, files)
    assert diff.files == [] and diff.functions == []


def test_added_modified_deleted_files_and_functions():
    base = [state("app/auth.py", AUTH), state("app/old.py", "def gone():\n    return 1\n")]
    edited = AUTH.replace('return f"sent to {email}"', 'return f"link sent to {email}"')
    edited += "\n\ndef logout():\n    return True\n"
    head = [state("app/auth.py", edited), state("app/new.py", "def fresh():\n    return 2\n")]
    diff = diff_snapshots(base, head)
    assert changes(diff) == {
        "app/auth.py": ("modified", None, True),
        "app/new.py": ("added", None, True),
        "app/old.py": ("deleted", None, True),
    }
    assert fn_changes(diff) == {
        "reset_password": ("modified", None),
        "logout": ("added", None),
        "fresh": ("added", None),
        "gone": ("deleted", None),
    }
    assert diff.changed_paths == {"app/auth.py", "app/new.py"}
    assert [fn.qualname for fn in diff.functions_in("app/auth.py")] == ["reset_password", "logout"]


def test_renamed_function():
    head = [state("app/auth.py", AUTH.replace("def login(", "def sign_in("))]
    diff = diff_snapshots([state("app/auth.py", AUTH)], head)
    assert fn_changes(diff) == {"sign_in": ("renamed", "login")}
    assert diff.function("app/auth.py", "login").qualname == "sign_in"


def test_renamed_file_without_edits():
    diff = diff_snapshots([state("app/auth.py", AUTH)], [state("app/accounts.py", AUTH)])
    assert changes(diff) == {"app/accounts.py": ("renamed", "app/auth.py", False)}
    assert diff.functions == []
    assert diff.changed_paths == set()
    assert diff.file("app/auth.py").path == "app/accounts.py"


def test_renamed_file_with_small_edit():
    edited = AUTH.replace('"""Auth."""', '"""Accounts."""').replace("timeout = 30", "timeout = 45")
    diff = diff_snapshots([state("app/auth.py", AUTH)], [state("app/accounts.py", edited)])
    assert changes(diff) == {"app/accounts.py": ("renamed", "app/auth.py", True)}
    assert fn_changes(diff) == {"Session": ("modified", None)}
    assert diff.function("app/auth.py", "Session").path == "app/accounts.py"


def test_different_file_is_not_a_rename():
    other = "def unrelated():\n    return 0\n"
    diff = diff_snapshots([state("app/auth.py", AUTH)], [state("app/other.py", other)])
    assert changes(diff) == {"app/other.py": ("added", None, True), "app/auth.py": ("deleted", None, True)}


def test_test_function_changes_are_tests():
    source = "def test_login():\n    assert True\n"
    diff = diff_snapshots(
        [state("tests/test_auth.py", source)], [state("tests/test_auth.py", source.replace("True", "1"))]
    )
    assert [(fn.qualname, fn.kind, fn.change) for fn in diff.functions] == [("test_login", "test", "modified")]


def test_other_files_by_content_hash():
    base = [FileState("requirements.txt", "other", "a"), FileState("README.md", "other", "b")]
    head = [FileState("requirements.txt", "other", "c"), FileState("README.md", "other", "b")]
    assert changes(diff_snapshots(base, head)) == {"requirements.txt": ("modified", None, True)}
