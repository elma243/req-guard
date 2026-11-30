"""What changed between two snapshots of a repository (Step 11, FR-13). Plain code (rule 4), pure functions.

Files are compared by path and content hash (app/code/parser.py):
- added / deleted / modified (same path, other hash);
- renamed: a deleted and an added file with the same hash, or two Python files that share at least
  RENAME_SYMBOL_SHARE of their function hashes (moved and edited a little; `content_changed` is then True).

Functions, methods, tests and classes are compared by qualname inside each file (and across a renamed file):
- modified: same qualname, other hash (the hash leaves out the name and line numbers, so moving code is no change);
- renamed: a deleted and an added symbol of the same kind with the same hash;
- the rest are added or deleted.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field

RENAME_SYMBOL_SHARE = 0.6


@dataclass(frozen=True)
class FileState:
    """One file of a snapshot, as the diff needs it."""

    path: str
    kind: str  # code | test | other
    content_hash: str | None
    symbols: tuple[dict, ...] = ()
    # Not compared by the diff; the import graph (app/code/imports.py) reads them
    imports: tuple[dict, ...] = ()


@dataclass(frozen=True)
class FileChange:
    path: str  # the head path (the base path for a deleted file)
    kind: str
    change: str  # added | modified | deleted | renamed
    old_path: str | None = None  # renamed only
    content_changed: bool = True  # False for a rename without edits
    content_hash: str | None = None  # at the head (None when deleted)

    @property
    def is_python(self) -> bool:
        return self.kind != "other"

    def as_dict(self) -> dict:
        return {
            "path": self.path,
            "kind": self.kind,
            "change": self.change,
            "old_path": self.old_path,
            "content_changed": self.content_changed,
        }


@dataclass(frozen=True)
class FunctionChange:
    path: str
    qualname: str
    kind: str  # function | class | test
    change: str  # added | modified | deleted | renamed
    old_qualname: str | None = None
    old_path: str | None = None
    line: int | None = None  # at the head (base for a deleted one)

    def as_dict(self) -> dict:
        return {
            "path": self.path,
            "qualname": self.qualname,
            "kind": self.kind,
            "change": self.change,
            "old_qualname": self.old_qualname,
            "old_path": self.old_path,
            "line": self.line,
        }


@dataclass
class SnapshotDiff:
    files: list[FileChange] = field(default_factory=list)
    functions: list[FunctionChange] = field(default_factory=list)

    def file(self, path: str) -> FileChange | None:
        """The change of a path: its head path, or its base path when it was deleted or renamed away."""
        for f in self.files:
            if f.path == path or f.old_path == path:
                return f
        return None

    @property
    def changed_paths(self) -> set[str]:
        """Head paths whose content changed (added, modified, renamed with edits)."""
        return {f.path for f in self.files if f.change != "deleted" and f.content_changed}

    def functions_in(self, path: str) -> list[FunctionChange]:
        return [fn for fn in self.functions if fn.path == path or fn.old_path == path]

    def function(self, path: str, qualname: str) -> FunctionChange | None:
        """The change of one symbol, looked up by its base path and qualname."""
        for fn in self.functions:
            if (fn.old_path or fn.path) == path and (fn.old_qualname or fn.qualname) == qualname:
                return fn
            if fn.path == path and fn.qualname == qualname:
                return fn
        return None


def _symbol_hashes(f: FileState) -> set[str]:
    return {s["hash"] for s in f.symbols if s.get("hash") and s["kind"] != "class"}


def _similar(old: FileState, new: FileState) -> bool:
    if old.kind == "other" or new.kind == "other":
        return False
    a, b = _symbol_hashes(old), _symbol_hashes(new)
    if not a or not b:
        return False
    return len(a & b) / max(len(a), len(b)) >= RENAME_SYMBOL_SHARE


def _pair_renames(deleted: list[FileState], added: list[FileState]) -> list[tuple[FileState, FileState, bool]]:
    """(old, new, content_changed): same hash first, then Python files with mostly the same functions."""
    pairs: list[tuple[FileState, FileState, bool]] = []
    left = list(deleted)
    right = list(added)
    for old in list(left):
        new = next((n for n in right if old.content_hash and n.content_hash == old.content_hash), None)
        if new is not None:
            pairs.append((old, new, False))
            left.remove(old)
            right.remove(new)
    for old in list(left):
        new = next((n for n in right if _similar(old, n)), None)
        if new is not None:
            pairs.append((old, new, True))
            left.remove(old)
            right.remove(new)
    return pairs


def diff_symbols(old: Iterable[dict], new: Iterable[dict], path: str, old_path: str | None = None) -> list[FunctionChange]:
    """Changed symbols of one file (old_path when the file was renamed)."""
    before = {s["qualname"]: s for s in old}
    after = {s["qualname"]: s for s in new}
    changes: list[FunctionChange] = []
    moved_from = old_path if old_path and old_path != path else None
    for name, s in after.items():
        if name in before and before[name].get("hash") != s.get("hash"):
            changes.append(FunctionChange(path, name, s["kind"], "modified", old_path=moved_from, line=s["line_start"]))
    gone = [s for n, s in before.items() if n not in after]
    came = [s for n, s in after.items() if n not in before]
    for s in list(gone):
        match = next((c for c in came if c["kind"] == s["kind"] and s.get("hash") and c.get("hash") == s["hash"]), None)
        if match is not None:
            changes.append(
                FunctionChange(
                    path, match["qualname"], match["kind"], "renamed", s["qualname"], moved_from, match["line_start"]
                )
            )
            gone.remove(s)
            came.remove(match)
    changes += [FunctionChange(path, s["qualname"], s["kind"], "added", line=s["line_start"]) for s in came]
    changes += [
        FunctionChange(old_path or path, s["qualname"], s["kind"], "deleted", line=s["line_start"]) for s in gone
    ]
    return changes


def diff_snapshots(base: Iterable[FileState], head: Iterable[FileState]) -> SnapshotDiff:
    before = {f.path: f for f in base}
    after = {f.path: f for f in head}
    result = SnapshotDiff()

    for path, new in after.items():
        old = before.get(path)
        if old is not None and old.content_hash != new.content_hash:
            result.files.append(FileChange(path, new.kind, "modified", content_hash=new.content_hash))
            result.functions += diff_symbols(old.symbols, new.symbols, path)

    deleted = [f for p, f in before.items() if p not in after]
    added = [f for p, f in after.items() if p not in before]
    for old, new, edited in _pair_renames(deleted, added):
        result.files.append(FileChange(new.path, new.kind, "renamed", old.path, edited, new.content_hash))
        if edited:
            result.functions += diff_symbols(old.symbols, new.symbols, new.path, old.path)
        deleted.remove(old)
        added.remove(new)
    for new in added:
        result.files.append(FileChange(new.path, new.kind, "added", content_hash=new.content_hash))
        result.functions += diff_symbols([], new.symbols, new.path)
    for old in deleted:
        result.files.append(FileChange(old.path, old.kind, "deleted"))
        result.functions += diff_symbols(old.symbols, [], old.path)

    result.files.sort(key=lambda f: f.path)
    result.functions.sort(key=lambda fn: (fn.path, fn.line or 0, fn.qualname))
    return result
