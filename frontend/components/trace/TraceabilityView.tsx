"use client";

// Traceability page (Step 10): approved requirements × code × tests. Links found by the requirement ID count at
// once; AI suggestions (dashed) count only once confirmed. Rows without a counted test link are highlighted.

import Link from "next/link";
import { useEffect, useState } from "react";
import { ToastStack, useToasts } from "@/components/Toast";
import {
  ErrorBanner,
  NoticeBanner,
  StatusDot,
  errorText,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/ui";
import {
  COVERAGE_LABELS,
  COVERAGE_LEVELS,
  confirmLink,
  getTrace,
  recoverLinks,
  rejectLink,
  traceExportUrl,
  type Coverage,
  type TraceFilters,
  type TraceMatrix,
  type TraceRow as Row,
} from "@/lib/api";
import AddLinkDialog from "./AddLinkDialog";
import { COVERAGE_TONE } from "./LinkChip";

// A summary counter: a small tile in the stage tint; the coverage tiles also filter the table
const TILE = "flex min-w-36 flex-col items-start gap-0.5 rounded-md border bg-stage-tint px-3 py-2 text-left text-sm";
import TraceRow, { type LinkActions } from "./TraceRow";

export default function TraceabilityView({ projectId }: { projectId: string }) {
  const [filters, setFilters] = useState<TraceFilters>({ module: "", coverage: "", link_type: "", pending: false });
  const [result, setResult] = useState<{ data?: TraceMatrix; error?: string } | null>(null);
  const [reload, setReload] = useState(0);
  const [working, setWorking] = useState<string | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const [adding, setAdding] = useState<Row | null>(null);
  const { toasts, show, dismiss } = useToasts();

  useEffect(() => {
    let cancelled = false;
    getTrace(projectId, filters)
      .then((data) => !cancelled && setResult({ data }))
      .catch((err) => !cancelled && setResult({ error: errorText(err) }));
    return () => {
      cancelled = true;
    };
  }, [projectId, filters, reload]);

  async function act(label: string, action: () => Promise<void>) {
    if (working) return;
    setWorking(label);
    try {
      await action();
      setReload((n) => n + 1);
    } catch (err) {
      show("error", errorText(err));
    } finally {
      setWorking(null);
    }
  }

  const recover = () =>
    act("recover", async () => {
      const res = await recoverLinks(projectId);
      setNotices(res.notices);
      show(
        "info",
        `${res.explicit_added} ID link(s) and ${res.suggested_added} AI suggestion(s) added` +
          (res.dismissed ? `; the AI turned down ${res.dismissed}.` : "."),
      );
    });

  const actions: LinkActions = {
    confirm: (link) => void act(`link-${link.id}`, async () => void (await confirmLink(projectId, link.id))),
    reject: (link) => void act(`link-${link.id}`, async () => void (await rejectLink(projectId, link.id))),
    add: (row) => setAdding(row),
  };

  if (result?.error) {
    return (
      <div>
        <ErrorBanner message={`Could not load the traceability matrix: ${result.error}`} />
      </div>
    );
  }
  const matrix = result?.data;
  if (!matrix) return <p className="text-sm text-ink-2">Loading…</p>;

  const busy = working !== null;
  const analysed = Boolean(matrix.repo?.head_sha);
  const setCoverage = (coverage: Coverage | "") => setFilters((f) => ({ ...f, coverage }));

  return (
    <div className="space-y-5">
      {!matrix.repo ? (
        <NoticeBanner message="No GitHub repository yet. Connect one on the project page or the Repository page, then press Analyze." />
      ) : !analysed ? (
        <NoticeBanner message={`${matrix.repo.full_name} is connected but not analysed yet. Press Analyze on the Repository page.`} />
      ) : null}

      <div className="flex flex-wrap gap-2">
        {COVERAGE_LEVELS.map((level) => (
          <button
            key={level}
            type="button"
            onClick={() => setCoverage(filters.coverage === level ? "" : level)}
            className={`${TILE} transition ${
              filters.coverage === level
                ? "border-stage ring-1 ring-stage"
                : "border-stage/15 hover:border-stage/50"
            }`}
            aria-pressed={filters.coverage === level}
          >
            <span className="font-mono text-xl font-semibold text-ink">{matrix.summary.counts[level]}</span>
            <StatusDot tone={COVERAGE_TONE[level]} className="text-ink!">
              {COVERAGE_LABELS[level]}
            </StatusDot>
          </button>
        ))}
        <div className={`${TILE} border-dashed border-stage`}>
          <span className="font-mono text-xl font-semibold text-stage">{matrix.summary.pending}</span>
          <span className="text-xs font-medium text-stage">AI suggestions to review</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-panel p-3">
        <button type="button" onClick={() => void recover()} disabled={busy || !analysed} className={primaryButton}>
          {working === "recover" ? "Finding links…" : "Find links again"}
        </button>
        <a href={traceExportUrl(projectId)} download className={secondaryButton}>
          Export CSV
        </a>
        <select
          aria-label="Filter by module"
          value={filters.module}
          onChange={(e) => setFilters((f) => ({ ...f, module: e.target.value }))}
          className={`${inputClass} w-auto`}
        >
          <option value="">All modules</option>
          {matrix.modules.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by coverage"
          value={filters.coverage}
          onChange={(e) => setCoverage(e.target.value as Coverage | "")}
          className={`${inputClass} w-auto`}
        >
          <option value="">All coverage</option>
          {COVERAGE_LEVELS.map((level) => (
            <option key={level} value={level}>
              {COVERAGE_LABELS[level]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by link type"
          value={filters.link_type}
          onChange={(e) => setFilters((f) => ({ ...f, link_type: e.target.value as TraceFilters["link_type"] }))}
          className={`${inputClass} w-auto`}
        >
          <option value="">Any links</option>
          <option value="implements">Has code links</option>
          <option value="verifies">Has test links</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={Boolean(filters.pending)}
            onChange={(e) => setFilters((f) => ({ ...f, pending: e.target.checked }))}
            className="size-4 accent-stage"
          />
          AI suggestions to review
        </label>
      </div>
      <p className="-mt-2 max-w-4xl text-xs text-ink-2">
        Solid links count toward coverage: the requirement ID was found next to the code, or a person confirmed or
        added the link. Dashed links are AI suggestions from similar wording; they count once you confirm them.
        Rejected links are never suggested again. Coverage shows what is linked; it does not show the release is safe.
      </p>

      {notices.map((n) => (
        <NoticeBanner key={n} message={n} />
      ))}

      {matrix.summary.total === 0 ? (
        <p className="rounded-md border border-dashed border-line-strong bg-panel px-4 py-3.5 text-sm text-ink-2">
          No approved requirements yet. Approve requirements on the{" "}
          <Link href="/requirements" className="font-medium text-stage hover:underline">
            Requirements
          </Link>{" "}
          page; only approved requirements get trace links.
        </p>
      ) : matrix.rows.length === 0 ? (
        <p className="text-sm text-ink-2">Nothing matches these filters.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-line bg-panel">
          <table className="w-full min-w-[56rem] text-left">
            <thead className="border-b border-line bg-subtle font-mono text-[11px] tracking-wider text-ink-2 uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Requirement</th>
                <th className="px-3 py-2 font-medium">Coverage</th>
                <th className="px-3 py-2 font-medium">Code (files, commits, PRs)</th>
                <th className="px-3 py-2 font-medium">Tests</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {matrix.rows.map((row) => (
                <TraceRow key={row.requirement.id} row={row} busy={busy} actions={actions} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <AddLinkDialog
          projectId={projectId}
          requirement={adding.requirement}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            show("info", `Link added to ${adding.requirement.code}.`);
            setReload((n) => n + 1);
          }}
        />
      )}
      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
