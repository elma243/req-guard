"""A finding before it is stored, shared by the drift rules (drift.py) and the risk rules (risk.py).

`fingerprint` says what the finding is about (rule + requirement + subject, e.g. a link key or a path) and stays the
same from run to run. `evidence_hash` covers the content of the evidence (requirement version, head content hashes
of the files): a dismissed finding comes back only when it changes (app/rules/detect.py).
"""

import hashlib
import json
from dataclasses import dataclass, field

SEVERITY_ORDER = {"low": 0, "medium": 1, "high": 2}


def _hash(value) -> str:
    return hashlib.sha1(json.dumps(value, sort_keys=True, default=str).encode("utf-8")).hexdigest()


@dataclass
class FindingDraft:
    category: str
    rule: str
    title: str
    message: str
    recommended_check: str
    subject: str
    evidence: dict
    # What evidence_hash covers: only content, never run-specific values such as SHAs or times
    evidence_key: list | dict
    requirement_id: int | None = None
    severity: str = "low"
    risk_rules: list[str] = field(default_factory=list)
    # For the risk rules: the head paths the finding is about, and facts about its requirement
    paths: list[str] = field(default_factory=list)
    approved: bool = False
    has_code_links: bool = False
    has_test_links: bool = False

    @property
    def fingerprint(self) -> str:
        return _hash([self.rule, self.requirement_id, self.subject])

    @property
    def evidence_hash(self) -> str:
        return _hash(self.evidence_key)

    def raise_to(self, severity: str, rule_id: str) -> None:
        """Severity only goes up; the rule is recorded either way, so people see why."""
        if SEVERITY_ORDER[severity] > SEVERITY_ORDER[self.severity]:
            self.severity = severity
        if rule_id not in self.risk_rules:
            self.risk_rules.append(rule_id)
