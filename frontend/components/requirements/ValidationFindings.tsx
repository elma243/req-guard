"use client";

import {
  PAIR_CATEGORIES,
  type FindingCategory,
  type FindingSeverity,
  type Requirement,
  type RequirementDetail,
  type ValidationFinding,
} from "@/lib/api";
import { Badge, Button, QuoteBlock, StatusDot, cardClass, type BadgeTone } from "@/components/ui";
import { SCORE_NOTE, ScoreBadge } from "./labels";

const CRITERION_LABELS: Record<string, string> = {
  unambiguous: "Unambiguous",
  verifiable: "Measurable and verifiable",
  has_actor: "Has an actor",
  singular: "Singular (one need)",
  conforming: "Requirement wording",
  aligned: "Fits the modules and scope",
};

export const CATEGORY_LABELS: Record<FindingCategory, string> = {
  vague: "Possibly vague",
  missing_info: "Possibly missing information",
  out_of_scope: "Possibly out of scope",
  module_alignment: "Module alignment",
  duplicate: "Possible duplicate",
  conflict: "Possible conflict",
  change_request: "Possible change request",
};

// Severity as a status dot: High = danger, Medium = needs attention, Low = neutral
const SEVERITY_TONE: Record<FindingSeverity, BadgeTone> = {
  low: "neutral",
  medium: "warning",
  high: "danger",
};

// Score, failed criteria and module: from the list row, so they show at once
export function QualitySummary({ requirement: r }: { requirement: Requirement }) {
  if (r.quality_score === null) {
    return <p className="text-sm text-ink-2">Not validated yet. Click Validate above the list.</p>;
  }
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-2 text-xs text-ink-2">
        <ScoreBadge score={r.quality_score} />
        <span>{SCORE_NOTE}</span>
      </p>
      {r.quality_failed.length > 0 && (
        <ul className="space-y-1.5 text-sm text-ink-2">
          {r.quality_failed.map((f) => (
            <li key={f.criterion}>
              <span className="font-medium text-ink">{CRITERION_LABELS[f.criterion] ?? f.criterion}</span>{" "}
              <span className="font-mono text-xs tabular-nums text-muted">{f.points} points</span>
              <p className="text-xs text-ink-2">{f.reason}</p>
            </li>
          ))}
        </ul>
      )}
      {r.module_name && (
        <p className="text-xs text-ink-2">
          Possible module: <span className="font-medium text-ink">{r.module_name}</span>
        </p>
      )}
    </div>
  );
}

export function FindingList({
  detail,
  disabled = false,
  onOpen,
  onMergeInto,
}: {
  detail: RequirementDetail;
  disabled?: boolean;
  // Open the other requirement of a pair finding in the panel
  onOpen?: (id: number) => void;
  // Merge this requirement into the one it may duplicate (the Step 6 merge)
  onMergeInto?: (id: number) => void;
}) {
  const findings = detail.findings.filter((f) => f.status !== "rejected");
  if (detail.quality_score === null) return null;
  if (findings.length === 0) {
    return <p className="text-sm text-ink-2">The checks found nothing here. A review is still needed.</p>;
  }
  const open = detail.status !== "rejected" && detail.status !== "merged";
  return (
    <ul className="space-y-2">
      {findings.map((f) => (
        <li key={f.id} className={`${cardClass} p-3 text-sm`}>
          <p className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 font-medium text-ink">
              {CATEGORY_LABELS[f.category]}
              {f.confirmation === "unconfirmed" && (
                <span title="No AI model could check this pair, so only the similarity models found it.">
                  <Badge>Unconfirmed</Badge>
                </span>
              )}
            </span>
            <StatusDot tone={SEVERITY_TONE[f.severity]} className="capitalize">
              {f.severity}
            </StatusDot>
          </p>
          <p className="mt-1.5 text-ink">{f.reason}</p>
          {f.explanation && (
            <p className="mt-1 text-xs text-ink-2">
              <span className="font-medium text-muted">AI check: </span>
              {f.explanation}
            </p>
          )}
          {PAIR_CATEGORIES.includes(f.category) && f.related_requirement_id !== null ? (
            <PairFinding
              finding={f}
              detail={detail}
              relatedId={f.related_requirement_id}
              disabled={disabled}
              onOpen={onOpen}
              onMergeInto={open && f.category === "duplicate" ? onMergeInto : undefined}
            />
          ) : (
            <QuoteBlock className="mt-2">“{f.evidence}”</QuoteBlock>
          )}
        </li>
      ))}
    </ul>
  );
}

// Both statements side by side, so the reader can judge the pair
function PairFinding({
  finding: f,
  detail,
  relatedId,
  disabled,
  onOpen,
  onMergeInto,
}: {
  finding: ValidationFinding;
  detail: RequirementDetail;
  relatedId: number;
  disabled: boolean;
  onOpen?: (id: number) => void;
  onMergeInto?: (id: number) => void;
}) {
  const related = f.related_code ?? "the other requirement";
  return (
    <>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
        <Statement label={`This (${detail.code})`} text={detail.current.statement} />
        <Statement label={related} text={f.related_statement ?? f.evidence} />
      </div>
      {(onOpen || onMergeInto) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {onMergeInto && (
            <Button size="sm" disabled={disabled} onClick={() => onMergeInto(relatedId)}>
              Merge into {related}
            </Button>
          )}
          {onOpen && (
            <button
              type="button"
              onClick={() => onOpen(relatedId)}
              className="rounded-md px-2 py-1 text-xs font-medium text-stage transition hover:bg-stage-tint"
            >
              Open {related}
            </button>
          )}
        </div>
      )}
    </>
  );
}

function Statement({ label, text }: { label: string; text: string }) {
  return (
    <div className="min-w-0 rounded-md border border-line bg-subtle p-2">
      <p className="font-mono text-[11px] text-ink-2">{label}</p>
      <p className="mt-1 break-words text-ink">{text}</p>
    </div>
  );
}
