// Run with: npm test. Renders the Step 11 pieces to HTML: the finding card (severity dot, evidence tags, quote,
// recommended check, decision buttons), the drift indicator, the change impact view and the findings filter.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { AnalysisRun, DriftFinding } from "@/lib/api";
import { visibleFindings } from "./AnalysisView";
import ChangeImpact from "./ChangeImpact";
import DriftIndicator from "./DriftIndicator";
import FindingCard from "./FindingCard";

const BASE = "b".repeat(40);
const HEAD = "a".repeat(40);
const REPO = "https://github.com/acme/shop";

function finding(overrides: Partial<DriftFinding> = {}): DriftFinding {
  return {
    id: 7,
    run_id: 1,
    category: "test_gap",
    rule: "test_gap",
    severity: "high",
    risk_rules: ["approved_requirement", "untested_change"],
    title: "Code linked to REQ-003 changed without a test change: possible test gap",
    message: "app/reports.py changed between bbbbbbb and aaaaaaa; REQ-003 has no linked test.",
    recommended_check: "Check that a test covers the changed behaviour of app/reports.py for REQ-003.",
    requirement_id: 3,
    evidence: {
      requirement: { id: 3, code: "REQ-003", version: 2, statement: "The admin shall export the monthly sales report as CSV." },
      base_sha: BASE,
      head_sha: HEAD,
      files: [{ path: "app/reports.py", change: "modified", kind: "code" }],
      functions: [{ path: "app/reports.py", qualname: "export_csv", kind: "function", change: "modified", line: 4 }],
      commits: ["c".repeat(40)],
      links: [],
      tests: [],
      affected: [],
      affected_count: null,
      renamed_to: null,
      requirement_changed_at: null,
      code_last_changed_at: null,
    },
    origin: "rule",
    status: "open",
    note: null,
    evidence_changed: false,
    decided_by: null,
    decided_at: null,
    created_at: "2026-11-30T10:00:00Z",
    updated_at: "2026-11-30T10:00:00Z",
    ...overrides,
  };
}

const LABELS = { approved_requirement: "Approved requirement", untested_change: "Untested code change" };

function card(f: DriftFinding) {
  return renderToStaticMarkup(<FindingCard finding={f} repoUrl={REPO} ruleLabels={LABELS} onDecide={() => undefined} />);
}

test("a finding shows its severity, evidence tags, quote and recommended check", () => {
  const html = card(finding());
  assert.match(html, /bg-danger/); // high severity dot
  assert.match(html, />High</);
  assert.match(html, /possible test gap/);
  assert.match(html, />REQ-003</);
  assert.match(html, />bbbbbbb</);
  assert.match(html, />ccccccc</);
  assert.match(html, /export_csv\(\)/);
  assert.match(html, new RegExp(`${REPO}/blob/${HEAD}/app/reports.py`));
  assert.match(html, /<blockquote[^>]*>The admin shall export the monthly sales report as CSV\.<\/blockquote>/);
  assert.match(html, /REQ-003 v2/);
  assert.match(html, /Recommended check/);
  assert.match(html, /Severity from: Approved requirement, Untested code change/);
  assert.match(html, />Acknowledge</);
  assert.match(html, />Dismiss</);
  assert.doesNotMatch(html, />Reopen</);
});

test("a dismissed finding shows the decision and can be reopened", () => {
  const html = card(
    finding({ status: "dismissed", severity: "low", note: "Refactor only", decided_by: "Rahim", decided_at: "2026-11-30T11:00:00Z" }),
  );
  assert.match(html, /bg-muted/); // low severity dot
  assert.match(html, /Dismissed by Rahim on 2026-11-30/);
  assert.match(html, /Refactor only/);
  assert.match(html, />Reopen</);
  assert.doesNotMatch(html, />Dismiss</);
});

test("reopened evidence is flagged", () => {
  assert.match(card(finding({ evidence_changed: true })), /Evidence changed since the last decision/);
});

test("a broken link shows the link and where it may have moved", () => {
  const html = card(
    finding({
      category: "broken_link",
      rule: "broken_link",
      severity: "medium",
      evidence: {
        ...finding().evidence,
        files: [{ path: "tests/test_auth.py", change: "deleted" }],
        functions: [],
        links: [{ id: 4, target_type: "test_function", key: "tests/test_auth.py::test_login" }],
        renamed_to: "tests/test_accounts.py::test_login",
      },
    }),
  );
  assert.match(html, /bg-warn/); // medium
  assert.match(html, /tests\/test_auth.py::test_login/);
  assert.match(html, /possibly now/);
  assert.doesNotMatch(html, new RegExp(`blob/${HEAD}/tests/test_auth.py`)); // a deleted file gets no link
});

test("the drift indicator links to its finding and renders nothing without one", () => {
  const html = renderToStaticMarkup(<DriftIndicator drift={{ count: 2, open: 1, severity: "medium", finding_id: 9 }} />);
  assert.match(html, /href="\/analysis\?finding=9"/);
  assert.match(html, /Possible drift \(2\)/);
  assert.match(html, /bg-warn/);
  assert.equal(renderToStaticMarkup(<DriftIndicator drift={null} />), "");
});

const RUN: AnalysisRun = {
  id: 1,
  base_sha: BASE,
  head_sha: HEAD,
  base_title: "Initial",
  head_title: "Tidy up",
  trigger: "analyze",
  created_at: "2026-11-30T10:00:00Z",
  updated_at: "2026-11-30T10:00:00Z",
  repo_url: REPO,
  impact: {
    depth: 2,
    files: [
      { path: "app/auth.py", change: "modified", kind: "code" },
      { path: "app/old.py", change: "deleted", kind: "code" },
      { path: "requirements.txt", change: "modified", kind: "other" },
    ],
    functions: [{ path: "app/auth.py", qualname: "sign_in", kind: "function", change: "renamed", old_qualname: "login" }],
    affected: [{ path: "app/views.py", module: "app.views", kind: "code", depth: 1, via: "app/auth.py", source: "app/auth.py" }],
    requirements: [{ id: 1, code: "REQ-001", direct: true, paths: ["app/auth.py"] }],
    dependency_files: ["requirements.txt"],
    counts: { added: 0, modified: 2, deleted: 1, renamed: 0, functions: 1, affected: 1, requirements: 1 },
  },
  summary: {},
  notices: [],
  findings: [],
};

test("the change impact lists files, functions, affected components and requirements", () => {
  const html = renderToStaticMarkup(<ChangeImpact run={RUN} />);
  assert.match(html, /app\/auth.py/);
  assert.match(html, /line-through[^>]*>app\/old.py/);
  assert.match(html, />dependencies</);
  assert.match(html, /sign_in\(\)/);
  assert.match(html, /was login/);
  assert.match(html, />app.views</);
  assert.match(html, />REQ-001</);
  assert.match(html, /linked file changed/);
});

test("the change impact without a base says there is nothing to compare", () => {
  const html = renderToStaticMarkup(<ChangeImpact run={{ ...RUN, base_sha: null }} />);
  assert.match(html, /Nothing to compare yet/);
});

test("findings filter by severity, status and category; the highlighted one always shows", () => {
  const list = [
    finding({ id: 1, severity: "high", status: "open" }),
    finding({ id: 2, severity: "low", status: "dismissed", category: "traceability_gap" }),
    finding({ id: 3, severity: "medium", status: "acknowledged", category: "code_drift" }),
  ];
  const ids = (xs: DriftFinding[]) => xs.map((f) => f.id);
  assert.deepEqual(ids(visibleFindings(list, { severity: "", status: "active", category: "" })), [1, 3]);
  assert.deepEqual(ids(visibleFindings(list, { severity: "", status: "dismissed", category: "" })), [2]);
  assert.deepEqual(ids(visibleFindings(list, { severity: "medium", status: "all", category: "" })), [3]);
  assert.deepEqual(ids(visibleFindings(list, { severity: "", status: "all", category: "test_gap" })), [1]);
  assert.deepEqual(ids(visibleFindings(list, { severity: "high", status: "active", category: "" }, 2)), [1, 2]);
});
