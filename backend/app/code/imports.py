"""Import graph of a snapshot and the components a change can affect (Step 11, FR-13). Plain code, pure functions.

A component is one Python module (file). Module names come from paths: app/auth.py is `app.auth`, a package's
__init__.py is the package (`app`), and a leading src/ folder is dropped as well (src/app/x.py is also `app.x`).
Imports of modules outside the repository (stdlib, packages) are ignored.

`from pkg import name` imports pkg.name when that is a module of the repository, and pkg itself otherwise.
Relative imports (`from . import x`, `from ..core import y`) are resolved against the importing file's package.

`affected()` walks the graph backwards (who imports a changed module, who imports those, ...) up to a depth limit.
"""

from collections import deque
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import PurePosixPath

DEFAULT_DEPTH = 2


def module_names(path: str) -> list[str]:
    """Dotted names a Python file can be imported by; [] for other files."""
    p = PurePosixPath(path)
    if p.suffix != ".py":
        return []
    parts = list(p.with_suffix("").parts)
    if parts and parts[-1] == "__init__":
        parts = parts[:-1]
    if not parts:
        return []
    names = [".".join(parts)]
    if parts[0] == "src" and len(parts) > 1:
        names.append(".".join(parts[1:]))
    return names


def _package(path: str) -> list[str]:
    """The package the file is in, as parts: app/auth.py -> [app]; app/__init__.py -> [app]."""
    parts = list(PurePosixPath(path).parts[:-1])
    return parts[1:] if parts and parts[0] == "src" else parts


def resolve(path: str, imp: dict, modules: dict[str, str]) -> set[str]:
    """Paths of repository modules one import of `path` refers to. `modules`: dotted name -> path."""
    module = imp.get("module") or ""
    level = int(imp.get("level") or 0)
    if level:
        package = _package(path)
        if level - 1 > len(package):
            return set()
        base = package[: len(package) - (level - 1)]
        full = ".".join([*base, *([module] if module else [])])
    else:
        full = module
    found: set[str] = set()
    names = imp.get("names") or []
    for name in names:
        target = modules.get(f"{full}.{name}" if full else name)
        if target:
            found.add(target)
    if full and (not names or len(found) < len(names)):
        # The module itself (or, for `import a.b.c`, the deepest part that is in the repository)
        parts = full.split(".")
        while parts:
            target = modules.get(".".join(parts))
            if target:
                found.add(target)
                break
            if names:
                break  # `from a.b import x`: only a.b itself counts
            parts.pop()
    found.discard(path)
    return found


def module_index(paths: Iterable[str]) -> dict[str, str]:
    index: dict[str, str] = {}
    for path in sorted(paths):
        for name in module_names(path):
            index.setdefault(name, path)
    return index


def build_graph(files: dict[str, list[dict]]) -> dict[str, set[str]]:
    """path -> paths of the repository modules it imports. `files`: path -> its imports (Python files only)."""
    modules = module_index(files)
    graph: dict[str, set[str]] = {}
    for path, imports in files.items():
        targets: set[str] = set()
        for imp in imports or []:
            targets |= resolve(path, imp, modules)
        graph[path] = targets
    return graph


def reverse(graph: dict[str, set[str]]) -> dict[str, set[str]]:
    """path -> paths that import it."""
    importers: dict[str, set[str]] = {path: set() for path in graph}
    for path, targets in graph.items():
        for target in targets:
            importers.setdefault(target, set()).add(path)
    return importers


@dataclass(frozen=True)
class Affected:
    path: str
    depth: int  # 1 = imports a changed module directly
    via: str  # the module it imports that led here
    source: str  # the changed module it leads back to

    def as_dict(self, kind: str) -> dict:
        names = module_names(self.path)
        return {
            "path": self.path,
            "module": names[0] if names else self.path,
            "kind": kind,
            "depth": self.depth,
            "via": self.via,
            "source": self.source,
        }


def affected(importers: dict[str, set[str]], changed: Iterable[str], depth: int = DEFAULT_DEPTH) -> list[Affected]:
    """Modules that import a changed module, directly or through others, up to `depth` steps (cycles are safe).

    The changed modules themselves are not in the result. Each module is listed once, at its shortest depth.
    """
    start = sorted(set(changed))
    seen: dict[str, Affected] = {}
    queue: deque[tuple[str, int, str]] = deque((path, 0, path) for path in start)
    changed_set = set(start)
    while queue:
        path, level, source = queue.popleft()
        if level >= depth:
            continue
        for importer in sorted(importers.get(path, ())):
            if importer in changed_set or importer in seen:
                continue
            seen[importer] = Affected(importer, level + 1, path, source)
            queue.append((importer, level + 1, source))
    return sorted(seen.values(), key=lambda a: (a.depth, a.path))
