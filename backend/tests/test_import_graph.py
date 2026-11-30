"""Step 11 change impact, part 2: module names, import resolution and affected components (app/code/imports.py)."""

from app.code.imports import affected, build_graph, module_names, resolve, reverse

MODULES = {
    "app": "app/__init__.py",
    "app.auth": "app/auth.py",
    "app.core": "app/core/__init__.py",
    "app.core.db": "app/core/db.py",
    "app.views": "app/views.py",
}


def imp(module: str, names: list[str] | None = None, level: int = 0) -> dict:
    return {"module": module, "names": names or [], "level": level}


def test_module_names():
    assert module_names("app/auth.py") == ["app.auth"]
    assert module_names("app/__init__.py") == ["app"]
    assert module_names("src/shop/cart.py") == ["src.shop.cart", "shop.cart"]
    assert module_names("README.md") == []


def test_resolve_absolute_imports():
    assert resolve("app/views.py", imp("app.auth"), MODULES) == {"app/auth.py"}
    assert resolve("app/views.py", imp("app.auth", ["login"]), MODULES) == {"app/auth.py"}
    assert resolve("app/views.py", imp("app", ["auth"]), MODULES) == {"app/auth.py"}
    assert resolve("app/views.py", imp("app", ["auth", "settings"]), MODULES) == {"app/auth.py", "app/__init__.py"}
    # import a.b.c where only a.b is in the repository
    assert resolve("app/views.py", imp("app.core.db.engine"), MODULES) == {"app/core/db.py"}
    # Outside the repository
    assert resolve("app/views.py", imp("sqlalchemy.orm", ["Session"]), MODULES) == set()


def test_resolve_relative_imports():
    assert resolve("app/views.py", imp("auth", ["login"], level=1), MODULES) == {"app/auth.py"}
    assert resolve("app/views.py", imp("", ["auth"], level=1), MODULES) == {"app/auth.py"}
    assert resolve("app/core/db.py", imp("auth", ["login"], level=2), MODULES) == {"app/auth.py"}
    assert resolve("app/core/__init__.py", imp("db", ["engine"], level=1), MODULES) == {"app/core/db.py"}
    # Above the top package
    assert resolve("app/views.py", imp("x", level=5), MODULES) == set()


def test_src_layout():
    graph = build_graph({"src/shop/cart.py": [imp("shop.prices")], "src/shop/prices.py": []})
    assert graph["src/shop/cart.py"] == {"src/shop/prices.py"}


def test_affected_with_depth_limit():
    graph = build_graph(
        {
            "app/core/db.py": [],
            "app/auth.py": [imp("app.core.db", ["engine"])],
            "app/views.py": [imp("app.auth", ["login"])],
            "app/api.py": [imp("app.views")],
            "tests/test_auth.py": [imp("app.auth", ["login"])],
        }
    )
    importers = reverse(graph)
    found = {a.path: (a.depth, a.via) for a in affected(importers, ["app/core/db.py"], depth=2)}
    assert found == {"app/auth.py": (1, "app/core/db.py"), "app/views.py": (2, "app/auth.py"),
                     "tests/test_auth.py": (2, "app/auth.py")}
    deeper = {a.path for a in affected(importers, ["app/core/db.py"], depth=3)}
    assert "app/api.py" in deeper
    assert affected(importers, ["app/api.py"], depth=2) == []


def test_affected_skips_changed_modules_and_survives_cycles():
    graph = build_graph({"a.py": [imp("b")], "b.py": [imp("a")], "c.py": [imp("a")]})
    found = {a.path: a.depth for a in affected(reverse(graph), ["a.py"], depth=5)}
    assert found == {"b.py": 1, "c.py": 1}
    assert {a.path for a in affected(reverse(graph), ["a.py", "b.py"], depth=5)} == {"c.py"}
