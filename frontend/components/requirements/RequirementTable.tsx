"use client";

import { useEffect } from "react";
import { sourceLabel } from "@/components/SourceBadge";
import { IdTag, QuoteBlock } from "@/components/ui";
import type { Requirement } from "@/lib/api";
import {
  ApprovedBadge,
  ChangeRequestBadge,
  Confidence,
  ModelBadge,
  NFR_LABELS,
  NewAnswersBadge,
  ReviewBadge,
  ScoreBadge,
  SourceLine,
  StatusText,
  typeLabel,
} from "./labels";

type TableProps = {
  rows: Requirement[];
  // Code of each requirement, for "Merged into REQ-004"
  codes: Map<number, string>;
  // The panel beside the table is open: Type and Confidence move under the statement
  compact: boolean;
  activeId: number | null;
  onOpen: (id: number) => void;
  selected: Set<number>;
  // Rows with a request in flight
  busy: Set<number>;
  onToggle: (id: number) => void;
  onToggleAll: (on: boolean) => void;
};

const HEAD = "px-3 py-2 font-medium";

export default function RequirementTable({
  rows,
  codes,
  compact,
  activeId,
  onOpen,
  selected,
  busy,
  onToggle,
  onToggleAll,
}: TableProps) {
  useEffect(() => {
    if (activeId !== null) document.getElementById(rowId(activeId))?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const ticked = rows.filter((r) => selected.has(r.id)).length;

  return (
    <TableShell
      compact={compact}
      selectAll={
        <input
          type="checkbox"
          aria-label="Select all shown requirements"
          checked={ticked === rows.length}
          ref={(el) => {
            if (el) el.indeterminate = ticked > 0 && ticked < rows.length;
          }}
          onChange={(e) => onToggleAll(e.target.checked)}
        />
      }
    >
      {rows.map((r) => (
        <Row
          key={r.id}
          requirement={r}
          mergedInto={r.merged_into_id ? codes.get(r.merged_into_id) : undefined}
          compact={compact}
          active={r.id === activeId}
          onOpen={() => onOpen(r.id)}
          ticked={selected.has(r.id)}
          busy={busy.has(r.id)}
          onToggle={() => onToggle(r.id)}
        />
      ))}
    </TableShell>
  );
}

const rowId = (id: number) => `requirement-${id}`;

export function TableSkeleton() {
  return (
    <TableShell compact={false} busy>
      {[0, 1, 2, 3, 4].map((n) => (
        <tr key={n} className="animate-pulse">
          <td className="py-3 pl-3">
            <div className="h-4 w-4 rounded-sm bg-subtle" />
          </td>
          <td className="px-3 py-3">
            <div className="h-4 w-14 rounded-sm bg-subtle" />
          </td>
          <td className="px-3 py-3">
            <div className="h-3 w-4/5 rounded-sm bg-subtle" />
            <div className="mt-3 h-3 w-3/5 rounded-sm bg-subtle" />
          </td>
          <td className="px-3 py-3">
            <div className="h-3 w-20 rounded-sm bg-subtle" />
          </td>
          <td className="px-3 py-3">
            <div className="h-3 w-12 rounded-sm bg-subtle" />
          </td>
          <td className="px-3 py-3">
            <div className="h-3 w-8 rounded-sm bg-subtle" />
          </td>
          <td className="px-3 py-3">
            <div className="h-3 w-16 rounded-sm bg-subtle" />
          </td>
        </tr>
      ))}
    </TableShell>
  );
}

function TableShell({
  compact,
  busy,
  selectAll,
  children,
}: {
  compact: boolean;
  busy?: boolean;
  selectAll?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-md border border-line bg-panel" aria-busy={busy}>
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-subtle font-mono text-[11px] tracking-wider text-ink-2 uppercase">
          <tr>
            <th className="w-8 py-2 pl-3">{selectAll}</th>
            <th className={`w-24 ${HEAD}`}>Code</th>
            <th className={HEAD}>Requirement and source</th>
            {!compact && <th className={`w-36 ${HEAD}`}>Type</th>}
            {!compact && <th className={`w-36 ${HEAD}`}>Confidence</th>}
            <th className={`w-20 ${HEAD}`}>Score</th>
            <th className={`w-32 ${HEAD}`}>Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

function Row({
  requirement: r,
  mergedInto,
  compact,
  active,
  onOpen,
  ticked,
  busy,
  onToggle,
}: {
  requirement: Requirement;
  mergedInto?: string;
  compact: boolean;
  active: boolean;
  onOpen: () => void;
  ticked: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  const v = r.current;
  const closed = r.status === "rejected" || r.status === "merged";
  return (
    <tr
      id={rowId(r.id)}
      aria-current={active ? "true" : undefined}
      aria-busy={busy}
      onClick={onOpen}
      className={`cursor-pointer scroll-my-2 align-top transition ${
        active ? "bg-stage-tint/70 shadow-[inset_3px_0_0_0_var(--color-stage)]" : "hover:bg-subtle/60"
      } ${busy ? "pointer-events-none opacity-40" : closed ? "opacity-70" : ""}`}
    >
      <td className="py-2.5 pl-3" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          aria-label={`Select ${r.code}`}
          checked={ticked}
          onChange={onToggle}
          className="accent-stage"
        />
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className="rounded-sm hover:[&>span]:border-stage hover:[&>span]:text-stage"
        >
          <IdTag>{r.code}</IdTag>
        </button>
      </td>
      <td className="px-3 py-2.5">
        <p className="font-medium text-ink">{v.statement}</p>
        {compact && (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-2">
            <span>{typeLabel(v)}</span>
            <span className="tabular-nums">
              <Confidence value={v.confidence} />
            </span>
            <ModelBadge model={v.ai_model} />
          </p>
        )}
        {mergedInto && (
          <p className="mt-1 text-xs text-ink-2">
            Merged into <span className="font-mono">{mergedInto}</span>
          </p>
        )}
        {r.change_request_for && (
          <p className="mt-1.5">
            <ChangeRequestBadge requirement={r} />
          </p>
        )}
        {r.new_answers > 0 && (
          <p className="mt-1.5">
            <NewAnswersBadge count={r.new_answers} />
          </p>
        )}
        <ul className="mt-2 space-y-2">
          {r.sources.map((s) => (
            <li key={`${s.message_id}-${s.source_sentence}`}>
              <QuoteBlock
                channel={s.channel || sourceLabel(s.source)}
                meta={<SourceLine source={s} />}
                className="bg-transparent!"
              >
                “{s.source_sentence}”
              </QuoteBlock>
            </li>
          ))}
          {r.sources.length === 0 && <li className="text-xs text-ink-2">Source message was deleted.</li>}
        </ul>
      </td>
      {!compact && (
        <td className="px-3 py-2.5 text-ink-2">
          {typeLabel(v)}
          {v.nfr_category && <p className="text-xs text-ink-2">{NFR_LABELS[v.nfr_category] ?? v.nfr_category}</p>}
        </td>
      )}
      {!compact && (
        <td className="px-3 py-2.5 font-mono text-xs text-ink-2 tabular-nums">
          <Confidence value={v.confidence} />
          <div className="mt-1">
            <ModelBadge model={v.ai_model} />
          </div>
        </td>
      )}
      <td className="px-3 py-2.5">
        <ScoreBadge score={r.quality_score} />
      </td>
      <td className="space-y-1 px-3 py-2.5">
        <div>
          <StatusText status={r.status} />
        </div>
        <div>
          <ReviewBadge requirement={r} />
        </div>
        {r.approval && (
          <div>
            <ApprovedBadge requirement={r} />
          </div>
        )}
        {r.version_count > 1 && <p className="font-mono text-xs text-ink-2">v{r.version_count}</p>}
      </td>
    </tr>
  );
}
