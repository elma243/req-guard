# Step 11: change impact, drift detection and risk rules

SRS: FR-13 (change impact), FR-15 (drift), FR-16 (findings), NFR-06 (tests). Branch `step-11-drift`.

## Context
Step 10 keeps:
- one parsed snapshot per analysed head commit (`repo_snapshots` / `repo_files`);
- commits with their changed paths (`repo_commits.files`);
- trace links that point at stable keys (`trace_links`).

Step 11 compares two analysed snapshots. It works out:
- what changed (files and functions);
- what that change can affect (through the import graph);
- whether a requirement and its linked code and tests moved apart.

All rules are plain code (CLAUDE.md rule 4). The results are findings with evidence, which a person can acknowledge or dismiss. Report, PDF and PR comment belong to Step 12.

**Decisions (your answers):**
- The LLM "criterion test check" from BUILD_PLAN is **left out**. Step 11 is fully deterministic.
- **Code drift and test gap are split** so that one change gives one finding (see the table below).
- **Risk rules are severity rules plus a few findings of their own.** Every finding starts at *low*. Risk rules raise it, and the finding records which rules matched. Dependency changes, wide impact, critical-path changes and unlinked changed code add findings of their own.
- **Rule settings are per project and editable.** They are stored in `repositories.rule_settings` (JSON), with defaults from code. They are read and written through `GET/PUT /analysis/settings` and edited in a small panel on the Analysis page.

## Data (migration `c3d4e5f6a7b8_change_impact_and_findings`, after `b2c3d4e5f6a7`)
- `repo_files`, new columns:
  - `content_hash`: sha1 of the file's bytes, kept for every file;
  - `imports` (JSON): `[{module, names, level}]`.
- `symbols[*]` gets `hash`: the `ast.dump` of the body, args and decorators, without the name or line numbers. This means a moved function is not counted as changed, and a renamed function keeps its hash.
- `repo_snapshots.parser_version`: 1 for old rows, 2 for new ones. A v1 snapshot is downloaded and parsed again when a comparison needs it, which costs one tarball request.
- `repositories.rule_settings` (JSON, nullable).
- New table `analysis_runs`:
  - project, repository and base/head snapshot ids;
  - `base_sha` and `head_sha`;
  - `trigger` (analyze or manual);
  - `impact` (JSON) and `summary` (JSON);
  - `notices` and `settings` (JSON; the settings used for the run);
  - `created_by_id`.
  - There is one run per (repository, base_sha, head_sha); running the same pair again updates it in place.
- New table `analysis_findings`:
  - `run_id`, `project_id`, `requirement_id`;
  - `category`, `rule`, `severity` (low/medium/high), `risk_rules` (JSON);
  - `title`, `message`, `recommended_check`, `evidence` (JSON);
  - `fingerprint`, `evidence_hash`;
  - `status` (open/acknowledged/dismissed), `note`, `evidence_changed`;
  - `decided_by_id`, `decided_at`, `origin` = "rule".
  - It is unique on (run_id, fingerprint).
- Both new tables get `ENABLE ROW LEVEL SECURITY` (rule 12).

## Change impact (FR-13): `app/code/diff.py`, `app/code/imports.py`, both pure
- **Files:** added, modified, deleted or renamed.
  - A file is renamed when the deleted and added files have the same hash.
  - For Python files, it is also a rename when at least 60% of their symbol hashes are the same; it is then marked as renamed and changed.
- **Functions** (functions, methods, tests, classes), compared by qualname:
  - added, modified (the hash differs), deleted;
  - renamed: a deleted symbol and an added one with the same hash.
- **Import graph:**
  - Module names come from paths: `__init__` stands for its package, and a leading `src/` is dropped.
  - Relative imports are resolved.
  - `from pkg import mod` counts as importing the module when `mod` is a module.
- **Affected components:** a reverse BFS from the changed Python files, up to `impact_depth` (default 2). Each one records its depth and the file it came through.
  - The graph is the head commit's.
  - Deleted files use the base commit's graph.
- **Affected requirements:** requirements whose linked files changed (direct) or are affected (indirect).
- Default comparison:
  - when the head moved, the previous head against the new head;
  - otherwise, the current run's base again.

## Drift rules (FR-15): `app/rules/drift.py`, pure

The window is base → head. Code and test changes come from the snapshot diff. A change's time is the newest commit in the window that touched the path, or the head commit's time. A requirement "changed" when its current version is newer than 1 and was created after the base commit.

| Rule | When | Wording |
|---|---|---|
| `requirement_drift` | The requirement changed, and none of its linked code or tests changed after that. | "REQ-002 changed after its linked code and tests were last changed: the code may be outdated." |
| `code_drift` | Linked code changed after approval. The requirement did not change. It has linked tests, and none of them changed. | "requirement or tests may be outdated" |
| `test_gap` | Linked code changed and no linked test changed, *and* either there are no linked tests or the requirement changed too. It does not fire when `requirement_drift` already fired. | "possible test gap" |
| `broken_link` | A live link's file, test file or test function is missing at the head. The finding says whether it was deleted, renamed (with the new name) or already missing. | "link may be broken" |

## Risk rules (FR-16): `app/rules/risk.py`, one documented module

| Rule | Effect |
|---|---|
| `untested_change` | Raises to **high**: an approved requirement has code but no live test link, and its code changed. |
| `critical_path` | Raises to **high**: the finding touches a configured critical path (glob). It also adds a `critical_change` finding for each changed critical file. |
| `wide_impact` | Raises to **medium**: the finding's changed files affect at least *N* components (default 5). It also adds one `wide_impact` finding for the whole run. |
| `approved_requirement` | Raises to **medium**: a drift finding concerns a currently approved requirement. |
| `dependency_change` | Adds a **medium** finding for each changed dependency file: requirements*.txt, pyproject.toml, setup.py/cfg, Pipfile(.lock), poetry.lock, uv.lock. |
| `unlinked_change` | Adds a **low** "possible traceability gap" finding for each changed code file that no live link points at. |

Every rule can be turned off in the settings. Severity is never lowered.

## Findings and decisions
- **fingerprint** = rule + requirement + subject (link key or path). **evidence_hash** = a hash of the evidence content: requirement version, and the paths with their head content hashes.
- On a new run, a finding whose fingerprint was acknowledged or dismissed earlier works like this:
  - the same evidence hash keeps that decision and its note;
  - a different evidence hash makes it open again, with `evidence_changed = true`.
- Re-running the same pair updates the run's rows and deletes rows that are no longer found.
- The wording stays cautious throughout ("may", "possible"). A release is never called safe.

## Running
- `analyze()` runs detection automatically after link recovery, with the default base. The result gets `drift_run_id` and `drift_open`.
- `POST /analysis/run {base_sha?, head_sha?}` runs it on demand. Both commits must be analysed snapshots.
- Other endpoints:
  - `GET /analysis` (current run, snapshots, settings) and `GET /analysis/runs/{id}`;
  - `POST /analysis/findings/{id}/acknowledge|dismiss|reopen {note?}`;
  - `GET/PUT /analysis/settings`.
- Everything is owner only.
- `TraceRow` gets `drift` (count, top severity, first finding id) from the current run. The Traceability rows and the requirement panel both read it there.

## Frontend (Trace stage colours)
- `/analysis` (`components/analysis/`):
  - comparison picker and Run button;
  - severity summary tiles;
  - Change impact card: changed files and functions, affected components;
  - findings list with severity dots, filters (severity, category, status), evidence as `IdTag`s and `QuoteBlock`, and acknowledge / dismiss / reopen with a note;
  - settings panel.
  - `?finding=ID` highlights one finding.
- A `DriftIndicator` appears in the Traceability rows and in the requirement panel's trace section. It links to the finding.

## Tests
Unit tests:
- the parser's hashes and imports;
- the diff;
- the import graph;
- each drift rule and each risk rule;
- settings.

API test (fake GitHub), covering:
- auto-run after Analyze;
- dismiss keeps the decision, and changed evidence reopens it;
- on-demand run;
- settings;
- the matrix drift badge;
- v1 snapshot refresh.

RLS tests for the new tables (`test_rls.py`, `test_postgresql.py`). A frontend render test for the finding card and the indicator. Before calling it done: `pytest -q`, `npm run lint`, `npm run build`, `npm test`.
