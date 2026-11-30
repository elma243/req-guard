"use client";

// One requirement of the traceability matrix (Step 10): coverage, code links, test links and its acceptance criteria.
// A requirement with no counted test link gets an amber background, so test gaps stand out.

import Link from "next/link";
import DriftIndicator from "@/components/analysis/DriftIndicator";
import { IdTag } from "@/components/ui";
import type { TraceLink, TraceRow as Row } from "@/lib/api";
import LinkChip, { CoverageBadge } from "./LinkChip";

export type LinkActions = {
  confirm: (link: TraceLink) => void;
  reject: (link: TraceLink) => void;
  add: (row: Row) => void;
};

function Links({ links, busy, actions, empty }: { links: TraceLink[]; busy: boolean; actions: LinkActions; empty: string }) {
  if (links.length === 0) return <p className="text-xs text-muted">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {links.map((link) => (
        <LinkChip
          key={link.id}
          link={link}
          busy={busy}
          onConfirm={() => actions.confirm(link)}
          onReject={() => actions.reject(link)}
        />
      ))}
    </ul>
  );
}

export default function TraceRow({ row, busy, actions }: { row: Row; busy: boolean; actions: LinkActions }) {
  const hasTest = row.verifies.some((l) => l.live);
  const covered = row.criteria.filter((c) => c.covered).length;
  return (
    <tr className={`align-top ${hasTest ? "" : "bg-warn-soft/60 shadow-[inset_3px_0_0_0_var(--color-warn)]"}`}>
      <td className="w-72 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/requirements" className="hover:[&>span]:border-stage hover:[&>span]:text-stage">
            <IdTag>{row.requirement.code}</IdTag>
          </Link>
          {row.requirement.module_name && <span className="text-xs text-ink-2">{row.requirement.module_name}</span>}
          <DriftIndicator drift={row.drift} />
        </div>
        <p className="mt-1 text-sm font-medium text-ink">{row.requirement.statement}</p>
      </td>
      <td className="w-56 px-3 py-2.5">
        <CoverageBadge coverage={row.coverage} />
        <p className="mt-1 text-xs text-muted">{row.coverage_reason}</p>
        {row.criteria.length > 0 && (
          <p
            className="mt-1 text-xs text-ink-2"
            title={row.criteria
              .map((c) => `${c.code}: ${c.covered ? `tested by ${c.test_cases.join(", ")}` : "no linked test"}`)
              .join("\n")}
          >
            Criteria with a test: <span className="font-mono font-medium text-ink">{covered}/{row.criteria.length}</span>
          </p>
        )}
        {row.pending > 0 && <p className="mt-1 text-xs font-medium text-stage">{row.pending} AI suggestion(s) to review</p>}
      </td>
      <td className="px-3 py-2.5">
        <Links links={row.implements} busy={busy} actions={actions} empty="No code link" />
      </td>
      <td className="px-3 py-2.5">
        <Links links={row.verifies} busy={busy} actions={actions} empty="No test link" />
      </td>
      <td className="px-3 py-2.5 text-right">
        <button
          type="button"
          disabled={busy}
          onClick={() => actions.add(row)}
          className="whitespace-nowrap rounded-md border border-line bg-panel px-2 py-1 text-xs font-medium text-stage hover:border-stage/40 hover:bg-stage-tint disabled:opacity-50"
        >
          + Link
        </button>
      </td>
    </tr>
  );
}
