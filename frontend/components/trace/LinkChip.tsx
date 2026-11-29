"use client";

// One trace link (Step 10) and its coverage badge. A chip shows where the link came from (ID match, AI suggestion,
// added by a person), whether it counts, and its confidence. Clicking it shows the reason and the evidence, with
// Confirm / Reject and a link to GitHub.
// Both keep the Trace stage colours (lib/stages.ts) wherever they are shown, e.g. also in the Requirements panel.

import { useState } from "react";
import { IdTag, StatusDot, type BadgeTone } from "@/components/ui";
import { COVERAGE_LABELS, TARGET_TYPE_LABELS, type Coverage, type TraceLink } from "@/lib/api";
import { stageVars } from "@/lib/stages";

// Green only when verified; amber while one side is missing; the stage colour when code and tests are linked
export const COVERAGE_TONE: Record<Coverage, BadgeTone> = {
  not_started: "neutral",
  code_only: "warning",
  tests_only: "warning",
  code_and_tests: "stage",
  verified: "success",
};

const TRACE_VARS = stageVars("trace");

export function CoverageBadge({ coverage, title }: { coverage: Coverage; title?: string }) {
  return (
    <span title={title} style={TRACE_VARS}>
      <StatusDot tone={COVERAGE_TONE[coverage]} className="font-medium text-ink!">
        {COVERAGE_LABELS[coverage]}
      </StatusDot>
    </span>
  );
}

const ORIGIN_LABELS: Record<TraceLink["origin"], string> = { explicit: "ID match", ai: "AI", user: "Manual" };

// Solid = counts toward coverage; dashed = AI suggestion waiting for a person; struck through = rejected
function chipStyle(link: TraceLink): string {
  if (link.status === "rejected") return "border-line bg-subtle text-muted line-through";
  if (link.live) return "border-stage/45 bg-panel text-ink";
  return "border-dashed border-stage bg-stage-tint text-ink"; // AI suggestion waiting for a person
}

function shortLabel(link: TraceLink): string {
  if (link.target_type === "test_function") return link.target_key.split("::").at(-1) ?? link.target_label;
  if (link.target_type === "commit") return link.target_label.length > 48 ? `${link.target_label.slice(0, 48)}…` : link.target_label;
  return link.target_label;
}

// A commit label starts with its short hash ("abc1234 Add login"): the hash goes in an ID tag
function Label({ link }: { link: TraceLink }) {
  const label = shortLabel(link);
  const hash = link.target_type === "commit" ? /^([0-9a-f]{7,40})\s(.*)$/i.exec(label) : null;
  if (hash) {
    return (
      <span className="break-all">
        <IdTag>{hash[1]}</IdTag> {hash[2]}
      </span>
    );
  }
  return <span className="font-mono break-all">{label}</span>;
}

export default function LinkChip({
  link,
  busy,
  onConfirm,
  onReject,
}: {
  link: TraceLink;
  busy: boolean;
  onConfirm: () => void;
  onReject: () => void;
}) {
  const [open, setOpen] = useState(false);
  const status =
    link.status === "rejected"
      ? "Rejected"
      : link.status === "accepted"
        ? "Confirmed"
        : link.origin === "explicit"
          ? "Counts unless rejected"
          : "Waiting for a person";

  return (
    <li style={TRACE_VARS} className={`rounded-md border px-2 py-1 text-xs ${chipStyle(link)}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 text-left"
        aria-expanded={open}
        title={link.target_label}
      >
        <span className="text-ink-2">{TARGET_TYPE_LABELS[link.target_type]}</span>
        <Label link={link} />
        <span className="text-ink-2">· {ORIGIN_LABELS[link.origin]}</span>
        {link.confidence !== null && (
          <span className="font-mono text-ink-2">{Math.round(link.confidence * 100)}%</span>
        )}
        {link.test_cases.length > 0 && (
          <span className="font-mono font-medium text-stage">{link.test_cases.join(" ")}</span>
        )}
        {!link.present && <span className="font-medium text-warn">removed</span>}
      </button>
      {open && (
        <div className="mt-1.5 space-y-1 border-t border-line pt-1.5 text-ink-2">
          <p>
            <span className="font-medium text-ink">{status}.</span> {link.reason}
          </p>
          {link.evidence && <p>Found: {link.evidence}</p>}
          {link.similarity !== null && <p className="font-mono">Similarity {link.similarity.toFixed(2)}</p>}
          {link.ai_model && <p className="break-all">Checked by {link.ai_model}</p>}
          {link.target_detail && <p className="italic">“{link.target_detail}”</p>}
          {!link.present && <p className="text-warn">Not in the last analysed commit (possibly removed).</p>}
          {link.decided_by && <p>Decided by {link.decided_by}</p>}
          <div className="flex flex-wrap gap-1 pt-0.5">
            {link.status !== "accepted" && (
              <button
                type="button"
                disabled={busy}
                onClick={onConfirm}
                className="rounded-sm px-1.5 py-0.5 font-medium text-ok hover:bg-ok-soft disabled:opacity-50"
              >
                {link.status === "rejected" ? "Undo reject" : "Confirm"}
              </button>
            )}
            {link.status !== "rejected" && (
              <button
                type="button"
                disabled={busy}
                onClick={onReject}
                className="rounded-sm px-1.5 py-0.5 font-medium text-danger hover:bg-danger-soft disabled:opacity-50"
              >
                Reject
              </button>
            )}
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="rounded-sm px-1.5 py-0.5 font-medium text-stage hover:bg-stage-tint"
            >
              Open on GitHub ↗
            </a>
          </div>
        </div>
      )}
    </li>
  );
}
