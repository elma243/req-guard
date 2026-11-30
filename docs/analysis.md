# Analysis: change impact, drift and risk findings (Step 11)

How ReqGuard compares two analysed commits, works out what a change can affect, and finds possible drift between
requirements, code and tests. Plan: [plans/step-11-plan.md](plans/step-11-plan.md). SRS: FR-13, FR-15, FR-16,
NFR-06. The report, PDF and PR comment are Step 12.

Everything here is plain code (CLAUDE.md rule 4): no LLM call. Findings point at possible problems to check; they
are not proof, and no findings does not mean a release is safe (rule 7).

## Flow

1. **Analyze** on the Repository page stores a snapshot of the head commit, as in Step 10. The parser now also keeps:
   - a content hash for every file;
   - a hash of each function, method, test and class, without its name and line numbers. Moved code is no change,
     and a renamed function keeps its hash. A class's hash leaves out its methods;
   - the imports of each Python file.
   A snapshot made before Step 11 (`parser_version` 1) is downloaded and read again once, the first time a comparison
   needs it.
2. **Detection runs by itself** after each Analyze (`app/code/analyze.py` → `app/rules/detect.py`). It compares:
   - when the head moved, the previous head with the new one;
   - when the head did not move, the same pair as the current run again (so requirement edits are seen);
   - on the first analysis, nothing. Only links to missing files are checked then.
3. **On demand**, the Analysis page compares any two analysed commits ("Run detection"). Running the same pair again
   updates that run in place.

## Change impact (FR-13)

- `app/code/diff.py` compares two snapshots by path and content hash.
  - **Files:** added, modified, deleted, or renamed. A file counts as renamed when it has the same hash, or when it
    is a Python file that shares at least 60% of its function hashes with the old one ("renamed and changed").
  - **Functions:** compared by qualname within each file (also across a renamed file). They are added, modified
    (other hash) or deleted. A deleted and an added symbol with the same hash count as renamed.
- `app/code/imports.py` builds the import graph.
  - Module names come from paths: a package's `__init__.py` is the package, and a leading `src/` is dropped.
  - Relative imports are resolved.
  - `from pkg import mod` counts as importing the module `pkg.mod`.
- **Affected components:** the modules that import a changed module, directly or through others, up to the
  *impact depth* (default 2). Each one shows its depth and the module it came through. Deleted modules use the base
  commit's graph.
- **Affected requirements:** requirements whose linked files changed (direct) or are affected (indirect).

## Drift rules (FR-15, `app/rules/drift.py`)

A requirement's links are its live trace links to a code file, a test file or a test function. Live means explicit
and not rejected, or accepted. Commit and PR links are history and are not used here.

| Rule | Fires when | Wording |
|---|---|---|
| Requirement drift | The requirement's current version (2 or later) was made after every recorded change of its linked code and tests. The check uses the whole stored commit history. | "REQ-002 changed after its linked code and tests: the code may be outdated" |
| Code drift | Linked code changed in the window after the requirement was approved. The requirement did not change, and none of its linked tests changed. | "the requirement or tests may be outdated" |
| Test gap | Linked code changed and no linked test changed, and either there are no linked tests or the requirement changed too. It does not fire when requirement drift already fired. | "possible test gap" |
| Broken link | A live link's file, test file or test function is not in the head commit. The finding says whether it was deleted, renamed (with the likely new name) or was already missing. | "link may be broken" |

The window is base → head. A path's change time is the newest stored commit that touched it; when the commit's file
list is not read yet, the head commit's time is used. Code drift and test gap never both fire for one change.

## Risk rules (FR-16, `app/rules/risk.py`)

Every finding starts at **low**. Severity rules can only raise it. Each finding lists the rules that set its
severity ("Severity from: …").

| Rule | Kind | Effect |
|---|---|---|
| Untested code change | severity | **high**: an approved requirement has linked code but no linked test, and its code changed |
| Critical path | both | **high**: the finding touches a critical path; it also adds a *critical change* finding for each changed critical file |
| Wide impact | both | **medium**: the finding's files affect at least *N* components (default 5); it also adds one *wide impact* finding for the whole change |
| Approved requirement | severity | **medium**: a drift finding concerns a requirement that is approved now |
| Dependency change | finding | **medium**: requirements*.txt, pyproject.toml, setup.py/cfg, Pipfile(.lock), poetry.lock, uv.lock or environment.yml changed |
| Unlinked change | finding | **low**: a changed code file with functions or classes has no live link, which is a possible traceability gap |

**Settings** are per project and live in the Settings panel on the Analysis page (`repositories.rule_settings`):
- any rule can be turned off, drift rules included;
- the import depth (1–5);
- the wide-impact threshold;
- critical paths (globs; a path ending in `/` means the whole folder).

Saving re-runs the current comparison.

## Findings and decisions

Each finding stores:
- category, rule and severity, and the risk rules that set the severity;
- title, message and a recommended check;
- **evidence**: the requirement (ID, version, statement), base and head SHAs, the commits in the window, the files
  and functions with how they changed, linked tests, links and affected components.

On the page, evidence shows as ID tags and the requirement statement as a quote.

- **Acknowledge** (seen, being checked) or **Dismiss** (not a problem) with an optional note. **Reopen** undoes it.
- Decisions carry over:
  - A finding has a *fingerprint* (rule + requirement + what it is about) and an *evidence hash* (requirement
    version, file paths with their content hashes, linked tests; never SHAs or times).
  - A later run that finds the same fingerprint with the same evidence keeps the decision and its note.
  - With different evidence, the finding is open again and marked "Evidence changed since the last decision".
- Traceability rows and the requirement panel's "Trace links" section show a **Possible drift** marker with the
  most severe finding's colour. It covers findings that are not dismissed and opens that finding on the Analysis
  page (`/analysis?finding=ID`).

## API (owner only)

| Method | Path | |
|---|---|---|
| GET | `/projects/{id}/analysis` | current run, analysed commits, settings |
| GET | `/projects/{id}/analysis/runs/{run_id}` | one run |
| POST | `/projects/{id}/analysis/run` | `{base_sha?, head_sha?}`; defaults to the previous analysis and the head |
| POST | `/projects/{id}/analysis/findings/{fid}/acknowledge` · `dismiss` · `reopen` | `{note?}` |
| GET, PUT | `/projects/{id}/analysis/settings` | rule settings |

`POST /repo/analyze` returns `drift_run_id`, `drift_open` and `drift_high`. `GET /trace` and
`GET /trace/requirements/{id}` rows carry `drift`.

## Data

Migration `c3d4e5f6a7b8`:
- `repo_files.content_hash` and `imports`;
- `repo_snapshots.parser_version`;
- `repositories.rule_settings`;
- new tables `analysis_runs` and `analysis_findings`. Both have row level security (rule 12).

Supabase needs `alembic upgrade head` before the PostgreSQL tests.

## Tests

| File | What it checks |
|---|---|
| `tests/test_change_diff.py` | parser hashes and imports, the diff |
| `tests/test_import_graph.py` | module names, relative imports, depth limit, cycles |
| `tests/test_drift_rules.py` | each drift rule |
| `tests/test_risk_rules.py` | each risk rule and the settings |
| `tests/test_analysis_api.py` | runs after Analyze, dismiss and reopen, carried decisions, settings, the matrix badge, reading an old snapshot again; GitHub faked |
| `tests/test_rls.py`, `tests/test_postgresql.py` | RLS on the new tables |
| `frontend/components/analysis/FindingCard.test.tsx` | render tests for the frontend parts |

## Limits

- Only commits that were analysed can be compared. Analyse after each push you want to compare.
- A function moved to another file shows as deleted in one file and added in the other.
- File links are file-level: a change anywhere in a linked file counts as a change to that requirement's code.
- Change times come from git commit dates and requirement times from the server clock. A wrong clock on either
  side can move a requirement-drift result.
