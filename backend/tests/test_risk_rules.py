"""Step 11 risk rules (app/rules/risk.py): each severity rule, each finding rule, and the settings. Pure code."""

from app.code.diff import FileState, diff_snapshots
from app.rules.findings import FindingDraft
from app.rules.risk import (
    ALL_RULES,
    RiskContext,
    RuleSettings,
    apply_severity,
    is_critical,
    is_dependency_file,
    risk_findings,
)

BASE, HEAD = "b" * 40, "h" * 40
FN = ({"kind": "function", "name": "pay", "qualname": "pay", "line_start": 1, "line_end": 2, "hash": "x"},)


def ctx(base: list[FileState], head: list[FileState], affected_by=None, affected_all=None, linked=()) -> RiskContext:
    return RiskContext(
        base_sha=BASE,
        head_sha=HEAD,
        diff=diff_snapshots(base, head),
        head_files={f.path: f for f in head},
        affected_by=affected_by or {},
        affected_all=affected_all or [],
        linked_paths=set(linked),
    )


def draft(category: str = "code_drift", **kwargs) -> FindingDraft:
    defaults = dict(
        category=category,
        rule=category,
        title="t",
        message="m",
        recommended_check="c",
        subject="code",
        evidence={},
        evidence_key=[],
        requirement_id=1,
        paths=["app/pay.py"],
        approved=False,
        has_code_links=True,
        has_test_links=True,
    )
    return FindingDraft(**(defaults | kwargs))


EMPTY = ctx([], [])


def severity(d: FindingDraft, context: RiskContext = EMPTY, settings: RuleSettings | None = None) -> str:
    apply_severity([d], context, settings or RuleSettings())
    return d.severity


# ---------- severity rules ----------


def test_findings_start_low():
    assert severity(draft()) == "low"


def test_approved_requirement_raises_drift_to_medium():
    d = draft(approved=True)
    assert severity(d) == "medium" and d.risk_rules == ["approved_requirement"]
    assert severity(draft("dependency_change", approved=True)) == "low"  # not a drift finding


def test_untested_change_is_high():
    d = draft("test_gap", approved=True, has_test_links=False)
    assert severity(d) == "high"
    assert d.risk_rules == ["approved_requirement", "untested_change"]
    assert severity(draft("test_gap", approved=False, has_test_links=False)) == "low"
    assert severity(draft("test_gap", approved=True, has_test_links=True)) == "medium"


def test_wide_impact_raises_to_medium():
    context = ctx([], [], affected_by={"app/pay.py": {f"m{i}.py" for i in range(5)}})
    d = draft()
    assert severity(d, context) == "medium" and d.risk_rules == ["wide_impact"]
    assert severity(draft(), context, RuleSettings(wide_impact_threshold=6)) == "low"


def test_critical_path_raises_to_high():
    settings = RuleSettings(critical_paths=["app/pay*"])
    d = draft()
    assert severity(d, EMPTY, settings) == "high" and d.risk_rules == ["critical_path"]
    assert severity(draft(paths=["app/cart.py"]), EMPTY, settings) == "low"


def test_severity_never_goes_down():
    d = draft(severity="high")
    assert severity(d) == "high"


def test_turned_off_rules_do_nothing():
    settings = RuleSettings(disabled=["approved_requirement", "untested_change"])
    assert severity(draft("test_gap", approved=True, has_test_links=False), EMPTY, settings) == "low"


# ---------- finding rules ----------


def test_dependency_change_finding():
    found = risk_findings(
        ctx([FileState("requirements.txt", "other", "a")], [FileState("requirements.txt", "other", "b")]),
        RuleSettings(),
    )
    assert [(d.category, d.severity, d.subject) for d in found] == [("dependency_change", "medium", "requirements.txt")]
    assert "requirements.txt was modified between bbbbbbb and hhhhhhh" in found[0].message


def test_dependency_file_names():
    for path in ("requirements.txt", "requirements-dev.txt", "requirements/base.txt", "pyproject.toml",
                 "backend/setup.py", "Pipfile.lock", "poetry.lock", "uv.lock"):
        assert is_dependency_file(path), path
    for path in ("README.md", "app/requirements.py", "docs/pyproject.md"):
        assert not is_dependency_file(path), path


def test_critical_change_finding():
    base = [FileState("app/pay.py", "code", "a", FN)]
    head = [FileState("app/pay.py", "code", "b", FN)]
    assert risk_findings(ctx(base, head, linked={"app/pay.py"}), RuleSettings()) == []  # no critical paths set
    found = risk_findings(ctx(base, head, linked={"app/pay.py"}), RuleSettings(critical_paths=["app/"]))
    assert [(d.category, d.severity) for d in found] == [("critical_change", "high")]


def test_critical_patterns():
    assert is_critical("app/payments/stripe.py", ["app/payments/"])
    assert is_critical("app/payments/stripe.py", ["app/payments/*"])
    assert is_critical("app/auth.py", ["/app/auth.py"])
    assert not is_critical("app/auth.py", ["app/payments/*"])


def test_wide_impact_finding():
    affected = [{"path": f"m{i}.py", "source": "app/pay.py"} for i in range(5)]
    base = [FileState("app/pay.py", "code", "a", FN)]
    head = [FileState("app/pay.py", "code", "b", FN)]
    found = risk_findings(ctx(base, head, affected_all=affected, linked={"app/pay.py"}), RuleSettings())
    assert [(d.category, d.severity) for d in found] == [("wide_impact", "medium")]
    assert found[0].evidence["affected_count"] == 5
    assert risk_findings(ctx(base, head, affected_all=affected[:4], linked={"app/pay.py"}), RuleSettings()) == []


def test_unlinked_change_finding():
    base = [FileState("app/pay.py", "code", "a", FN), FileState("app/__init__.py", "code", "c")]
    head = [FileState("app/pay.py", "code", "b", FN), FileState("app/__init__.py", "code", "d")]
    found = risk_findings(ctx(base, head), RuleSettings())
    # __init__.py has no functions or classes, so it is left out
    assert [(d.category, d.severity, d.subject) for d in found] == [("traceability_gap", "low", "app/pay.py")]
    assert "possible traceability gap" in found[0].title
    assert risk_findings(ctx(base, head, linked={"app/pay.py"}), RuleSettings()) == []
    assert risk_findings(ctx(base, head), RuleSettings(disabled=["unlinked_change"])) == []


def test_no_finding_rules_without_a_base():
    context = ctx([FileState("requirements.txt", "other", "a")], [FileState("requirements.txt", "other", "b")])
    context.base_sha = None
    assert risk_findings(context, RuleSettings()) == []


# ---------- settings ----------


def test_settings_round_trip_and_bad_values():
    settings = RuleSettings.from_dict(
        {"disabled": ["test_gap", "nonsense"], "impact_depth": 9, "wide_impact_threshold": 3,
         "critical_paths": [" app/pay.py ", "", 5]}
    )
    assert settings.disabled == ["test_gap"]
    assert settings.impact_depth == 2  # out of range -> default
    assert settings.wide_impact_threshold == 3
    assert settings.critical_paths == ["app/pay.py"]
    assert RuleSettings.from_dict(settings.to_dict()) == settings
    assert RuleSettings.from_dict(None) == RuleSettings()


def test_every_rule_is_documented():
    assert set(ALL_RULES) == {
        "requirement_drift", "code_drift", "test_gap", "broken_link", "untested_change", "critical_path",
        "wide_impact", "approved_requirement", "dependency_change", "unlinked_change",
    }
    assert all(rule.label and rule.description for rule in ALL_RULES.values())
