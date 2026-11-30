"use client";

// Analysis page (Step 11): compare two analysed commits. Shows the change impact (changed files and functions,
// affected components) and the drift and risk findings from fixed rules, which a person acknowledges or dismisses.
// Detection runs by itself after each Analyze; "Run" compares any two analysed commits. ?finding=ID highlights one.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ToastStack, useToasts } from "@/components/Toast";
import {
  ErrorBanner,
  NoticeBanner,
  StatusDot,
  cardClass,
  errorText,
  inputClass,
  primaryButton,
} from "@/components/ui";
import {
  DRIFT_CATEGORIES,
  DRIFT_CATEGORY_LABELS,
  DRIFT_STATUS_LABELS,
  DRIFT_STATUSES,
  decideFinding,
  getAnalysis,
  runAnalysis,
  saveAnalysisSettings,
  type AnalysedCommit,
  type AnalysisOverview,
  type AnalysisRun,
  type DriftCategory,
  type DriftFinding,
  type DriftStatus,
  type FindingSeverity,
  type RuleSettings,
} from "@/lib/api";
import ChangeImpact from "./ChangeImpact";
import { SEVERITY_LABELS, SEVERITY_TONE } from "./DriftIndicator";
import FindingCard, { type DecisionAction } from "./FindingCard";
import RuleSettingsPanel from "./RuleSettingsPanel";

const TILE = "flex min-w-36 flex-col items-start gap-0.5 rounded-md border bg-stage-tint px-3 py-2 text-left text-sm";
const HEADING = "mb-2 font-mono text-[11px] font-medium tracking-wider text-ink-2 uppercase";
const SEVERITIES: FindingSeverity[] = ["high", "medium", "low"];
type StatusFilter = "active" | DriftStatus | "all";

function commitLabel(c: AnalysedCommit) {
  const when = (c.committed_at ?? c.analyzed_at).slice(0, 10);
  const title = c.title ? ` ${c.title.length > 50 ? `${c.title.slice(0, 50)}…` : c.title}` : "";
  return `${c.sha.slice(0, 7)}${title} (${when})${c.is_head ? " · head" : ""}`;
}

function Chip({ label, count, on, onClick }: { label: string; count: number; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-md border px-2.5 py-1 text-sm transition ${
        on
          ? "border-stage bg-stage-tint font-medium text-stage"
          : "border-line bg-panel text-ink-2 hover:border-line-strong hover:text-ink"
      }`}
    >
      {label} <span className={`font-mono text-xs tabular-nums ${on ? "text-stage" : "text-ink-2"}`}>{count}</span>
    </button>
  );
}

export function visibleFindings(
  findings: DriftFinding[],
  filters: { severity: FindingSeverity | ""; status: StatusFilter; category: DriftCategory | "" },
  highlight: number | null = null,
) {
  return findings.filter((f) => {
    if (f.id === highlight) return true;
    if (filters.severity && f.severity !== filters.severity) return false;
    if (filters.category && f.category !== filters.category) return false;
    if (filters.status === "active") return f.status !== "dismissed";
    if (filters.status !== "all") return f.status === filters.status;
    return true;
  });
}

export default function AnalysisView({ projectId }: { projectId: string }) {
  const highlight = Number(useSearchParams().get("finding")) || null;
  const [result, setResult] = useState<{ data?: AnalysisOverview; error?: string } | null>(null);
  const [run, setRun] = useState<AnalysisRun | null>(null);
  const [base, setBase] = useState("");
  const [head, setHead] = useState("");
  const [severity, setSeverity] = useState<FindingSeverity | "">("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [category, setCategory] = useState<DriftCategory | "">("");
  const [working, setWorking] = useState<string | null>(null);
  const { toasts, show, dismiss } = useToasts();

  useEffect(() => {
    let cancelled = false;
    getAnalysis(projectId)
      .then((data) => {
        if (cancelled) return;
        setResult({ data });
        setRun(data.run);
        setBase(data.run?.base_sha ?? "");
        setHead(data.run?.head_sha ?? data.repo?.head_sha ?? "");
      })
      .catch((err) => !cancelled && setResult({ error: errorText(err) }));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Bring the finding from ?finding= into view once it is on the page
  useEffect(() => {
    if (!highlight || !run) return;
    document.getElementById(`finding-${highlight}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [highlight, run]);

  const findings = useMemo(() => run?.findings ?? [], [run]);
  const ruleLabels = useMemo(
    () => Object.fromEntries((result?.data?.settings.rules ?? []).map((r) => [r.id, r.label])),
    [result],
  );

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

  function showRun(next: AnalysisRun) {
    setRun(next);
    setBase(next.base_sha ?? "");
    setHead(next.head_sha);
    const open = next.findings.filter((f) => f.status === "open").length;
    show("info", `Compared ${next.base_sha ? next.base_sha.slice(0, 7) : "nothing"} with ${next.head_sha.slice(0, 7)}: ${open} open finding(s).`);
  }

  const runNow = () => act("run", async () => showRun(await runAnalysis(projectId, base || null, head || null)));

  const decide = (finding: DriftFinding, action: DecisionAction, note: string | null) =>
    void act(`finding-${finding.id}`, async () => {
      const updated = await decideFinding(projectId, finding.id, action, note);
      setRun((current) =>
        current && { ...current, findings: current.findings.map((f) => (f.id === updated.id ? updated : f)) },
      );
    });

  const saveSettings = (settings: RuleSettings) =>
    void act("settings", async () => {
      const saved = await saveAnalysisSettings(projectId, settings);
      setResult((prev) => (prev?.data ? { data: { ...prev.data, settings: saved } } : prev));
      if (run) showRun(await runAnalysis(projectId, run.base_sha, run.head_sha));
      else show("info", "Settings saved.");
    });

  if (result?.error) return <ErrorBanner message={`Could not load the analysis: ${result.error}`} />;
  const data = result?.data;
  if (!data) return <p className="text-sm text-ink-2">Loading…</p>;

  if (!data.repo) {
    return (
      <NoticeBanner message="No GitHub repository yet. Connect one on the Repository page, then press Analyze there." />
    );
  }
  if (data.snapshots.length === 0) {
    return (
      <NoticeBanner
        message={`${data.repo.full_name} is connected but not analysed yet. Press Analyze on the Repository page; change detection runs after each analysis.`}
      />
    );
  }

  const busy = working !== null;
  const shown = visibleFindings(findings, { severity, status, category }, highlight);
  const active = findings.filter((f) => f.status !== "dismissed");
  const statusCount = (s: DriftStatus) => findings.filter((f) => f.status === s).length;
  const categoryCount = (c: DriftCategory) => findings.filter((f) => f.category === c).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3 rounded-md border border-line bg-panel p-3">
        <div className="min-w-56 flex-1">
          <label htmlFor="base-commit" className="mb-1 block text-xs font-medium text-ink-2">
            Compare (base)
          </label>
          <select id="base-commit" value={base} onChange={(e) => setBase(e.target.value)} className={inputClass}>
            <option value="">Previous analysis</option>
            {data.snapshots
              .filter((c) => c.sha !== head)
              .map((c) => (
                <option key={c.sha} value={c.sha}>
                  {commitLabel(c)}
                </option>
              ))}
          </select>
        </div>
        <div className="min-w-56 flex-1">
          <label htmlFor="head-commit" className="mb-1 block text-xs font-medium text-ink-2">
            With (head)
          </label>
          <select id="head-commit" value={head} onChange={(e) => setHead(e.target.value)} className={inputClass}>
            {data.snapshots.map((c) => (
              <option key={c.sha} value={c.sha}>
                {commitLabel(c)}
              </option>
            ))}
          </select>
        </div>
        <button type="button" onClick={() => void runNow()} disabled={busy} className={primaryButton}>
          {working === "run" ? "Comparing…" : "Run detection"}
        </button>
      </div>
      <p className="-mt-4 max-w-4xl text-xs text-ink-2">
        Detection runs after each Analyze on the Repository page. Findings come from fixed rules and point at
        possible problems to check; they are not proof. No findings does not mean a release is safe.
      </p>

      {!run ? (
        <p className="text-sm text-ink-2">No comparison yet. Press Run detection.</p>
      ) : (
        <>
          <p className="text-sm text-ink-2">
            {run.base_sha ? (
              <>
                Comparing{" "}
                <a href={`${run.repo_url}/commit/${run.base_sha}`} target="_blank" rel="noreferrer" className="font-mono text-stage hover:underline">
                  {run.base_sha.slice(0, 7)}
                </a>{" "}
                {run.base_title && <span className="text-ink">{run.base_title}</span>} with{" "}
              </>
            ) : (
              "Only "
            )}
            <a href={`${run.repo_url}/commit/${run.head_sha}`} target="_blank" rel="noreferrer" className="font-mono text-stage hover:underline">
              {run.head_sha.slice(0, 7)}
            </a>{" "}
            {run.head_title && <span className="text-ink">{run.head_title}</span>}
            <span className="text-xs text-muted">
              {" "}
              · {run.trigger === "analyze" ? "after Analyze" : "run by hand"}, {run.updated_at.slice(0, 16).replace("T", " ")}
            </span>
          </p>

          {run.notices.map((n) => (
            <NoticeBanner key={n} message={n} />
          ))}

          <div className="flex flex-wrap gap-2">
            {SEVERITIES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSeverity(severity === s ? "" : s)}
                aria-pressed={severity === s}
                className={`${TILE} transition ${
                  severity === s ? "border-stage ring-1 ring-stage" : "border-stage/15 hover:border-stage/50"
                }`}
              >
                <span className="font-mono text-xl font-semibold text-ink">
                  {active.filter((f) => f.severity === s).length}
                </span>
                <StatusDot tone={SEVERITY_TONE[s]} className="text-ink!">
                  {SEVERITY_LABELS[s]}
                </StatusDot>
              </button>
            ))}
            <div className={`${TILE} border-stage/15`}>
              <span className="font-mono text-xl font-semibold text-ink">{run.impact.counts?.affected ?? 0}</span>
              <span className="text-xs text-ink">Affected components</span>
            </div>
            <div className={`${TILE} border-stage/15`}>
              <span className="font-mono text-xl font-semibold text-ink">{run.impact.requirements.length}</span>
              <span className="text-xs text-ink">Affected requirements</span>
            </div>
          </div>

          <section aria-labelledby="findings-heading" className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="findings-heading" className="mr-2 text-base font-semibold text-ink">
                Findings
              </h2>
              <Chip label="Not dismissed" count={active.length} on={status === "active"} onClick={() => setStatus("active")} />
              {DRIFT_STATUSES.map((s) => (
                <Chip
                  key={s}
                  label={DRIFT_STATUS_LABELS[s]}
                  count={statusCount(s)}
                  on={status === s}
                  onClick={() => setStatus(s)}
                />
              ))}
              <Chip label="All" count={findings.length} on={status === "all"} onClick={() => setStatus("all")} />
              <select
                aria-label="Filter by category"
                value={category}
                onChange={(e) => setCategory(e.target.value as DriftCategory | "")}
                className={`${inputClass} ml-auto w-auto`}
              >
                <option value="">All categories</option>
                {DRIFT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {DRIFT_CATEGORY_LABELS[c]} ({categoryCount(c)})
                  </option>
                ))}
              </select>
            </div>
            {findings.length === 0 ? (
              <p className="rounded-md border border-dashed border-line-strong bg-panel px-4 py-3.5 text-sm text-ink-2">
                The rules found nothing to check between these commits. Links come from the{" "}
                <Link href="/traceability" className="font-medium text-stage hover:underline">
                  Traceability
                </Link>{" "}
                page; requirements without links cannot drift.
              </p>
            ) : shown.length === 0 ? (
              <p className="text-sm text-ink-2">Nothing matches these filters.</p>
            ) : (
              <div className="space-y-3">
                {shown.map((f) => (
                  <FindingCard
                    key={`${f.id}-${f.status}`}
                    finding={f}
                    repoUrl={run.repo_url}
                    ruleLabels={ruleLabels}
                    highlighted={f.id === highlight}
                    busy={busy}
                    onDecide={decide}
                  />
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="impact-heading">
            <h2 id="impact-heading" className="mb-3 text-base font-semibold text-ink">
              Change impact
            </h2>
            <ChangeImpact run={run} />
          </section>
        </>
      )}

      <details className={`${cardClass} group`}>
        <summary className="cursor-pointer list-none px-4 py-2.5 text-sm font-semibold text-ink">
          <span className={HEADING}>Settings</span>{" "}
          <span className="text-xs font-normal text-ink-2">
            rules, import depth, wide impact threshold, critical paths
          </span>
        </summary>
        <div className="border-t border-line p-4">
          <RuleSettingsPanel
            settings={data.settings}
            rules={data.settings.rules}
            busy={working === "settings"}
            onSave={saveSettings}
          />
        </div>
      </details>

      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
