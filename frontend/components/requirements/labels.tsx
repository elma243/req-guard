// Badges and small labels shared by the requirements table, detail panel and dialogs.

import SourceBadge from "@/components/SourceBadge";
import { StatusDot, type BadgeTone } from "@/components/ui";
import { VoiceBadge } from "@/components/VoiceNote";
import {
  RULE_BASED_MODEL,
  type ClarificationQuestion,
  type Requirement,
  type RequirementSource,
  type RequirementStatus,
  type RequirementVersion,
  type VoiceInfo,
} from "@/lib/api";

export const NFR_LABELS: Record<string, string> = {
  performance: "Performance",
  security: "Security",
  usability: "Usability",
  reliability: "Reliability",
  other: "Other",
};

export function typeLabel(version: Pick<RequirementVersion, "type">) {
  return version.type === "functional" ? "Functional" : "Non-functional";
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

// Status as a dot and text. Amber = waiting for review, green = accepted, red = rejected.
export const REQUIREMENT_STATUS_TONE: Record<RequirementStatus, BadgeTone> = {
  suggested: "warning",
  accepted: "success",
  edited: "success",
  rejected: "danger",
  merged: "neutral",
};

// A clarification question: draft (not shared yet), sent (in an open link), answered
const QUESTION_STATE: Record<ClarificationQuestion["state"], [BadgeTone, string]> = {
  draft: ["neutral", "draft"],
  shared: ["stage", "sent"],
  answered: ["success", "answered"],
};

export function QuestionStateDot({ state }: { state: ClarificationQuestion["state"] }) {
  const [tone, label] = QUESTION_STATE[state];
  return <StatusDot tone={tone}>{label}</StatusDot>;
}

export function StatusText({ status }: { status: RequirementStatus }) {
  return (
    <StatusDot tone={REQUIREMENT_STATUS_TONE[status]} className="capitalize">
      {status}
    </StatusDot>
  );
}

// Whether a person has confirmed this yet. A restored item whose text a user wrote gets no "AI" label.
// Plain text: the status dot beside it already carries the colour.
export function ReviewBadge({ requirement: r }: { requirement: Requirement }) {
  if (r.status === "accepted" || r.status === "edited") {
    return <span className="text-xs whitespace-nowrap text-ink-2">User-confirmed</span>;
  }
  if (r.status === "suggested" && r.current.origin === "ai") {
    return <span className="text-xs whitespace-nowrap text-stage">AI-suggested</span>;
  }
  return null;
}

// A possible change to an accepted requirement (pair checks): kept visible so scope growth is noticed
export function ChangeRequestBadge({ requirement: r }: { requirement: Requirement }) {
  if (!r.change_request_for) return null;
  return (
    <StatusDot tone="warning" className="text-warn!">
      Change request for <span className="font-mono">{r.change_request_for.code}</span>
    </StatusDot>
  );
}

export function ModelBadge({ model }: { model: string | null }) {
  if (model === RULE_BASED_MODEL) {
    return (
      <StatusDot tone="warning" className="font-medium text-warn!">
        Rule-based
      </StatusDot>
    );
  }
  return model ? <span className="font-mono text-[11px] break-all text-muted">{model}</span> : null;
}

export function Confidence({ value }: { value: number | null }) {
  return value === null ? <span className="text-muted">—</span> : <>{Math.round(value * 100)}%</>;
}

export const SCORE_NOTE = "Based on ISO/IEC/IEEE 29148 characteristics, from rule checks only.";

export function ScoreBadge({ score }: { score: number | null }) {
  if (score === null)
    return (
      <span className="text-muted" title="Not validated yet">
        —
      </span>
    );
  const tone: BadgeTone = score >= 80 ? "success" : score >= 50 ? "warning" : "danger";
  return (
    <span title={`Quality score. ${SCORE_NOTE}`}>
      <StatusDot tone={tone} className="font-mono font-semibold text-ink! tabular-nums">
        {score}
      </StatusDot>
    </span>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-sm border border-line-strong border-b-2 bg-panel px-1.5 py-px font-mono text-[11px] text-ink">
      {children}
    </kbd>
  );
}

export function SourceLine({ source: s }: { source: RequirementSource & { voice?: VoiceInfo | null } }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
      <SourceBadge source={s.source} />
      {s.message_kind === "voice" && <VoiceBadge voice={s.voice} />}
      {s.author && <span>{s.author}</span>}
      <span className="tabular-nums">{formatTime(s.sent_at)}</span>
    </p>
  );
}

// The lead approved the current version (separate from accepted). "with override" when High findings were open.
export function ApprovedBadge({ requirement: r }: { requirement: Requirement }) {
  if (!r.approval) return null;
  const override = r.approval.override_reason !== null;
  return (
    <span title={override ? `Approved over open High findings: ${r.approval.override_reason}` : undefined}>
      <StatusDot tone="success" className="font-medium text-ok!">
        Approved{override && " (override)"}
      </StatusDot>
    </span>
  );
}

// Client answers the lead has not opened yet
export function NewAnswersBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <StatusDot tone="accent" className="font-medium text-stage!">
      {count === 1 ? "New answer" : `${count} new answers`}
    </StatusDot>
  );
}
