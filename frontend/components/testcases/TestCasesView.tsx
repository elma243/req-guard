"use client";

// Test Cases page (Step 8B): acceptance criteria and Given/When/Then test cases grouped by requirement. The AI's
// items are drafts until the lead accepts them; edits are saved as new versions. Export lists approved
// requirements with their accepted items.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ToastStack, useToasts } from "@/components/Toast";
import {
  ErrorBanner,
  IdTag,
  StatusDot,
  errorText,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/ui";
import { ModelBadge, StatusText, formatTime } from "@/components/requirements/labels";
import {
  ITEM_STATUSES,
  TEST_CASE_TYPES,
  addCriterion,
  addTestCase,
  editCriterion,
  editTestCase,
  generateAllTestCases,
  generateTestCases,
  listTestCases,
  reviewCriterion,
  reviewTestCase,
  type AcceptanceCriterion,
  type ItemStatus,
  type TestCase,
  type TestCaseGroup,
  type TestCaseType,
  type TestCaseVersion,
} from "@/lib/api";
import { wordDiff } from "@/lib/wordDiff";
import { describeGeneration } from "./generation";
import { CriterionDialog, TYPE_LABELS, TestCaseDialog } from "./ItemDialogs";

const smallButton = "rounded-md px-2 py-1 text-xs font-medium transition disabled:opacity-50";
// The test type is a kind, not a status: a quiet mono label
const TYPE_LABEL = "rounded-sm border border-line px-1 font-mono text-[11px] tracking-wider text-ink-2 uppercase";

type Filters = { status: ItemStatus | ""; type: TestCaseType | ""; requirement: string; needsReview: boolean };

type Dialog =
  | { kind: "test"; group: TestCaseGroup; test?: TestCase }
  | { kind: "criterion"; group: TestCaseGroup; criterion?: AcceptanceCriterion };

export default function TestCasesView({ projectId }: { projectId: string }) {
  const searchParams = useSearchParams();
  const [filters, setFilters] = useState<Filters>({
    status: "",
    type: "",
    requirement: searchParams.get("requirement") ?? "",
    needsReview: false,
  });
  const [result, setResult] = useState<{ data?: TestCaseGroup[]; error?: string } | null>(null);
  const [reload, setReload] = useState(0);
  const [working, setWorking] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { toasts, show, dismiss } = useToasts();

  useEffect(() => {
    let cancelled = false;
    listTestCases(projectId)
      .then((data) => !cancelled && setResult({ data }))
      .catch((err) => !cancelled && setResult({ error: errorText(err) }));
    return () => {
      cancelled = true;
    };
  }, [projectId, reload]);

  const groups = result?.data;
  // Filtered here, with the same meaning as the API's filters: the type filter applies to test cases only
  const visible = useMemo(() => {
    const filtered = filters.status !== "" || filters.type !== "" || filters.needsReview;
    return (groups ?? []).flatMap((g) => {
      if (filters.requirement && String(g.requirement.id) !== filters.requirement) return [];
      const keep = (item: { status: ItemStatus; needs_review: boolean }) =>
        (!filters.status || item.status === filters.status) && (!filters.needsReview || item.needs_review);
      const criteria = filters.type ? [] : g.criteria.filter(keep);
      const tests = g.test_cases.filter((t) => keep(t) && (!filters.type || t.type === filters.type));
      if (filtered && criteria.length === 0 && tests.length === 0) return [];
      return [{ group: g, criteria, tests }];
    });
  }, [groups, filters]);

  function replaceGroup(updated: TestCaseGroup) {
    setResult((current) =>
      current?.data
        ? { data: current.data.map((g) => (g.requirement.id === updated.requirement.id ? updated : g)) }
        : current,
    );
  }

  async function act(label: string, action: () => Promise<void>) {
    if (working) return;
    setWorking(label);
    try {
      await action();
    } catch (err) {
      show("error", errorText(err));
    } finally {
      setWorking(null);
    }
  }

  const generate = (requirementId?: number) =>
    act(requirementId ? `generate-${requirementId}` : "generate", async () => {
      const res = requirementId
        ? await generateTestCases(projectId, requirementId)
        : await generateAllTestCases(projectId);
      for (const m of describeGeneration(res)) show(m.kind, m.text);
      setReload((n) => n + 1);
    });

  const review = (label: string, call: () => Promise<TestCaseGroup>) =>
    act(label, async () => replaceGroup(await call()));

  const needReview = (groups ?? []).reduce((n, g) => n + g.test_cases.filter((t) => t.needs_review).length, 0);

  if (result?.error) {
    return (
      <div>
        <ErrorBanner message={`Could not load test cases: ${result.error}`} />
      </div>
    );
  }
  if (!groups) return <p className="text-sm text-ink-2">Loading…</p>;

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-md border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void generate()} disabled={working !== null} className={primaryButton}>
          {working === "generate" ? "Writing test cases…" : "Generate for all approved"}
        </button>
        <p className="text-xs text-ink-2 sm:ml-2">
          The export lists approved requirements with their accepted criteria and test cases.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <select
          aria-label="Filter by status"
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as Filters["status"] }))}
          className={`${inputClass} w-auto`}
        >
          <option value="">All statuses</option>
          {ITEM_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s[0].toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by type"
          value={filters.type}
          onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value as Filters["type"] }))}
          className={`${inputClass} w-auto`}
        >
          <option value="">All types</option>
          {TEST_CASE_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by requirement"
          value={filters.requirement}
          onChange={(e) => setFilters((f) => ({ ...f, requirement: e.target.value }))}
          className={`${inputClass} w-auto max-w-xs`}
        >
          <option value="">All requirements</option>
          {groups.map((g) => (
            <option key={g.requirement.id} value={g.requirement.id}>
              {g.requirement.code}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={filters.needsReview}
            onChange={(e) => setFilters((f) => ({ ...f, needsReview: e.target.checked }))}
            className="size-4 accent-stage"
          />
          Needs review{needReview > 0 && ` (${needReview})`}
        </label>
      </div>
      </div>

      {groups.length === 0 ? (
        <p className="rounded-md border border-dashed border-line-strong bg-panel px-4 py-3.5 text-sm text-ink-2">
          No approved requirements yet. Approve requirements on the{" "}
          <Link href="/requirements" className="font-medium text-stage hover:underline">
            Requirements
          </Link>{" "}
          page, then generate their test cases here.
        </p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-ink-2">Nothing matches these filters.</p>
      ) : (
        <ul className="space-y-5">
          {visible.map(({ group: g, criteria, tests }) => (
            <GroupCard
              key={g.requirement.id}
              group={g}
              criteria={criteria}
              tests={tests}
              working={working}
              onGenerate={() => void generate(g.requirement.id)}
              onDialog={setDialog}
              onReview={review}
              projectId={projectId}
            />
          ))}
        </ul>
      )}

      {dialog?.kind === "test" && (
        <TestCaseDialog
          code={dialog.group.requirement.code}
          test={dialog.test}
          criteria={dialog.group.criteria}
          onClose={() => setDialog(null)}
          onSave={async (data) => {
            const rid = dialog.group.requirement.id;
            replaceGroup(
              dialog.test ? await editTestCase(projectId, dialog.test.id, data) : await addTestCase(projectId, rid, data),
            );
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "criterion" && (
        <CriterionDialog
          code={dialog.group.requirement.code}
          criterion={dialog.criterion}
          onClose={() => setDialog(null)}
          onSave={async (text) => {
            const rid = dialog.group.requirement.id;
            replaceGroup(
              dialog.criterion
                ? await editCriterion(projectId, dialog.criterion.id, text)
                : await addCriterion(projectId, rid, text),
            );
            setDialog(null);
          }}
        />
      )}
      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

function GroupCard({
  projectId,
  group: g,
  criteria,
  tests,
  working,
  onGenerate,
  onDialog,
  onReview,
}: {
  projectId: string;
  group: TestCaseGroup;
  criteria: AcceptanceCriterion[];
  tests: TestCase[];
  working: string | null;
  onGenerate: () => void;
  onDialog: (dialog: Dialog) => void;
  onReview: (label: string, call: () => Promise<TestCaseGroup>) => void;
}) {
  const r = g.requirement;
  const busy = working !== null;
  const open = r.status !== "rejected" && r.status !== "merged";
  return (
    <li className="rounded-md border border-line bg-panel">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-t-md border-b border-line border-l-[3px] border-l-stage bg-subtle/60 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <IdTag className="bg-panel!">{r.code}</IdTag>
            <span className="font-mono text-xs text-ink-2">v{r.version}</span>
            {r.approved ? (
              <StatusDot tone="success">Approved</StatusDot>
            ) : (
              <StatusDot tone="neutral">Not approved</StatusDot>
            )}
          </p>
          <p className="mt-1 text-sm font-medium text-ink">{r.statement}</p>
        </div>
        {r.approved && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onGenerate} disabled={busy} className={secondaryButton}>
              {working === `generate-${r.id}` ? "Writing…" : g.test_cases.length ? "Generate again" : "Generate"}
            </button>
            <button type="button" onClick={() => onDialog({ kind: "criterion", group: g })} disabled={busy} className={secondaryButton}>
              Add criterion
            </button>
            <button type="button" onClick={() => onDialog({ kind: "test", group: g })} disabled={busy} className={secondaryButton}>
              Add test case
            </button>
          </div>
        )}
      </div>
      {!r.approved && g.test_cases.length > 0 && (
        <p className="mx-4 mt-3 rounded-md border border-warn/25 bg-warn-soft px-2.5 py-1.5 text-xs text-warn">
          This requirement is no longer approved. Its test cases are kept for review; approve it again to generate more.
        </p>
      )}

      {criteria.length > 0 && (
        <section className="px-4 pt-3">
          <h3 className="font-mono text-[11px] font-medium tracking-wider text-ink-2 uppercase">Acceptance criteria</h3>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {criteria.map((c) => (
              <li key={c.id} className="py-2">
                <div className="flex flex-wrap items-start gap-2">
                  <IdTag>{c.code}</IdTag>
                  <p className="min-w-0 flex-1 text-sm text-ink">{c.text}</p>
                </div>
                <ItemFooter
                  item={c}
                  extra={<span>{c.test_case_count} test case{c.test_case_count === 1 ? "" : "s"}</span>}
                  disabled={busy || !open}
                  onAccept={() => onReview(`ac-${c.id}`, () => reviewCriterion(projectId, c.id, "accept"))}
                  onReject={() => onReview(`ac-${c.id}`, () => reviewCriterion(projectId, c.id, "reject"))}
                  onEdit={() => onDialog({ kind: "criterion", group: g, criterion: c })}
                  history={c.versions.length > 1 ? <CriterionHistory criterion={c} /> : null}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="px-4 pt-3 pb-4">
        <h3 className="font-mono text-[11px] font-medium tracking-wider text-ink-2 uppercase">Test cases</h3>
        {tests.length === 0 ? (
          <p className="mt-2 text-sm text-ink-2">
            {g.test_cases.length === 0
              ? r.approved
                ? "No test cases yet. Generate them or add one by hand."
                : "No test cases."
              : "None match these filters."}
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {tests.map((t) => (
              <li key={t.id} className="rounded-md border border-line px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <IdTag>{t.code}</IdTag>
                  <span className="text-sm font-semibold text-ink">{t.title}</span>
                  <span className={TYPE_LABEL}>{TYPE_LABELS[t.type]}</span>
                </div>
                <Steps given={t.given} when={t.when} then={t.then} />
                <ItemFooter
                  item={t}
                  extra={
                    <span>
                      Verifies{" "}
                      {t.criterion_code ? (
                        <>
                          <span className="font-mono">{t.criterion_code}</span>
                          {t.criterion_status === "rejected" && " (rejected)"}
                        </>
                      ) : (
                        "no criterion"
                      )}
                    </span>
                  }
                  disabled={busy || !open}
                  onAccept={() => onReview(`tc-${t.id}`, () => reviewTestCase(projectId, t.id, "accept"))}
                  onReject={() => onReview(`tc-${t.id}`, () => reviewTestCase(projectId, t.id, "reject"))}
                  onEdit={() => onDialog({ kind: "test", group: g, test: t })}
                  history={t.versions.length > 1 ? <TestCaseHistory versions={t.versions} /> : null}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </li>
  );
}

function Steps({ given, when, then }: { given: string; when: string; then: string }) {
  return (
    <dl className="mt-2 divide-y divide-line rounded-md border border-line text-sm">
      {(
        [
          ["Given", given],
          ["When", when],
          ["Then", then],
        ] as const
      ).map(([label, text]) => (
        <div key={label} className="grid grid-cols-[3.5rem_1fr] gap-3 px-3 py-1.5">
          <dt className="pt-0.5 font-mono text-[11px] font-semibold tracking-wider text-stage uppercase">{label}</dt>
          <dd className="text-ink">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function ItemFooter({
  item,
  extra,
  disabled,
  onAccept,
  onReject,
  onEdit,
  history,
}: {
  item: { origin: "ai" | "user"; status: ItemStatus; needs_review: boolean; ai_model: string | null };
  extra: React.ReactNode;
  disabled: boolean;
  onAccept: () => void;
  onReject: () => void;
  onEdit: () => void;
  history: React.ReactNode;
}) {
  const [showHistory, setShowHistory] = useState(false);
  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <StatusText status={item.status} />
        {item.needs_review && (
          <span title="The requirement changed after this was written. Check it still fits, then accept or edit it.">
            <StatusDot tone="warning" className="font-medium text-warn!">
              Needs review
            </StatusDot>
          </span>
        )}
        <span>{item.origin === "user" ? "Written by you" : item.status === "edited" ? "AI, edited" : "AI-suggested"}</span>
        {item.origin === "ai" && <ModelBadge model={item.ai_model} />}
        <span>· {extra}</span>
        <span className="ml-auto flex gap-1">
          {history && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className={`${smallButton} text-ink-2 hover:bg-subtle`}
              aria-expanded={showHistory}
            >
              History
            </button>
          )}
          {(item.status !== "accepted" || item.needs_review) && (
            <button
              type="button"
              onClick={onAccept}
              disabled={disabled}
              className={`${smallButton} text-ok hover:bg-ok-soft`}
            >
              Accept
            </button>
          )}
          <button type="button" onClick={onEdit} disabled={disabled} className={`${smallButton} text-stage hover:bg-stage-tint`}>
            Edit
          </button>
          {item.status !== "rejected" && (
            <button
              type="button"
              onClick={onReject}
              disabled={disabled}
              className={`${smallButton} text-danger hover:bg-danger-soft`}
            >
              Reject
            </button>
          )}
        </span>
      </div>
      {showHistory && <div className="mt-2">{history}</div>}
    </>
  );
}

function Diff({ before, after }: { before: string; after: string }) {
  if (before === after) return <span>{after}</span>;
  return (
    <>
      {wordDiff(before, after).map((part, index) =>
        part.kind === "added" ? (
          <ins key={index} className="rounded-sm bg-ok-soft text-ok no-underline">
            {part.text}
          </ins>
        ) : part.kind === "removed" ? (
          <del key={index} className="rounded-sm bg-danger-soft text-danger">
            {part.text}
          </del>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

function VersionHeader({ v }: { v: { version: number; origin: "ai" | "user"; created_by_name: string | null; created_at: string } }) {
  return (
    <p className="flex flex-wrap gap-2 text-xs text-ink-2">
      <span className="font-mono font-medium text-ink">v{v.version}</span>
      <span>{v.origin === "ai" ? "AI" : (v.created_by_name ?? "Deleted user")}</span>
      <span className="font-mono tabular-nums">{formatTime(v.created_at)}</span>
    </p>
  );
}

function CriterionHistory({ criterion }: { criterion: AcceptanceCriterion }) {
  const versions = criterion.versions;
  return (
    <ol className="space-y-2 border-l-2 border-line pl-3">
      {versions
        .map((v, i) => ({ v, before: versions[i - 1] }))
        .reverse()
        .map(({ v, before }) => (
          <li key={v.version}>
            <VersionHeader v={v} />
            <p className="text-sm text-ink">{before ? <Diff before={before.text} after={v.text} /> : v.text}</p>
          </li>
        ))}
    </ol>
  );
}

function TestCaseHistory({ versions }: { versions: TestCaseVersion[] }) {
  return (
    <ol className="space-y-3 border-l-2 border-line pl-3">
      {versions
        .map((v, i) => ({ v, before: versions[i - 1] }))
        .reverse()
        .map(({ v, before }) => (
          <li key={v.version} className="text-sm text-ink">
            <VersionHeader v={v} />
            <p className="font-medium">
              {before ? <Diff before={before.title} after={v.title} /> : v.title}
              {before && before.type !== v.type && (
                <span className="ml-2 text-xs text-ink-2">
                  {TYPE_LABELS[before.type]} → {TYPE_LABELS[v.type]}
                </span>
              )}
            </p>
            {(["given", "when", "then"] as const).map((step) => (
              <p key={step}>
                <span className="font-mono text-[11px] font-semibold tracking-wider text-stage uppercase">{step} </span>
                {before ? <Diff before={before[step]} after={v[step]} /> : v[step]}
              </p>
            ))}
          </li>
        ))}
    </ol>
  );
}
