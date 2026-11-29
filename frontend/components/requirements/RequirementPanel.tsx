"use client";

import { sourceLabel } from "@/components/SourceBadge";
import { ErrorBanner, IdTag, QuoteBlock, secondaryButton } from "@/components/ui";
import { VoicePlayer } from "@/components/VoiceNote";
import type { Requirement, RequirementDetail } from "@/lib/api";
import Clarifications from "./Clarifications";
import TaskSummary from "./TaskSummary";
import TraceLinksSummary from "./TraceLinksSummary";
import TestCasesSummary from "./TestCasesSummary";
import { FindingList, QualitySummary } from "./ValidationFindings";
import VersionHistory from "./VersionHistory";
import {
  ApprovedBadge,
  ChangeRequestBadge,
  Confidence,
  ModelBadge,
  NFR_LABELS,
  ReviewBadge,
  SourceLine,
  StatusText,
  formatTime,
  typeLabel,
} from "./labels";

// Loaded detail of the open requirement: { data } or { error }; null while loading
export type DetailState = { data?: RequirementDetail; error?: string } | null;

export default function RequirementPanel({
  projectId,
  requirement: r,
  detail,
  codes,
  mergedHere,
  onRetry,
  onClose,
  actions,
  busy = false,
  onOpenRequirement,
  onMergeInto,
  onDetail,
  notify,
}: {
  projectId: string;
  requirement: Requirement;
  detail: DetailState;
  codes: Map<number, string>;
  // Requirements merged into this one
  mergedHere: Requirement[];
  onRetry: () => void;
  onClose: () => void;
  actions?: React.ReactNode;
  busy?: boolean;
  onOpenRequirement?: (id: number) => void;
  // Merge this requirement into another (from a possible-duplicate finding)
  onMergeInto?: (id: number) => void;
  // A clarification action returned the updated requirement
  onDetail: (updated: RequirementDetail) => void;
  notify: (kind: "info" | "error", text: string) => void;
}) {
  const v = r.current;
  const mergedInto = r.merged_into_id ? codes.get(r.merged_into_id) : undefined;

  return (
    <aside
      aria-label={`Details of ${r.code}`}
      className="fixed inset-y-0 right-0 z-30 flex w-full max-w-md flex-col border-l border-line bg-panel shadow-lg"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line border-t-[3px] border-t-stage bg-stage-tint px-5 py-3">
        <IdTag className="bg-panel!">{r.code}</IdTag>
        <StatusText status={r.status} />
        <ReviewBadge requirement={r} />
        <ApprovedBadge requirement={r} />
        <button
          type="button"
          aria-label="Close details"
          onClick={onClose}
          className="ml-auto rounded-md px-2 py-0.5 text-lg leading-none text-ink-2 transition hover:bg-panel hover:text-ink"
        >
          ×
        </button>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
        <section>
          <p className="border-l-[3px] border-stage pl-3 font-medium text-ink">{v.statement}</p>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
            <span>
              {typeLabel(v)}
              {v.nfr_category && ` · ${NFR_LABELS[v.nfr_category] ?? v.nfr_category}`}
            </span>
            {v.actor && <span>Actor: {v.actor}</span>}
            <span className="tabular-nums">
              Confidence <Confidence value={v.confidence} />
            </span>
            <ModelBadge model={v.ai_model} />
          </p>
          {r.status === "rejected" && (
            <p className="mt-3 rounded-md border border-danger/25 bg-danger-soft px-3 py-2 text-sm text-danger">
              {r.reject_reason ? `Rejected: ${r.reject_reason}` : "Rejected. No reason given."}
            </p>
          )}
          {r.status === "merged" && (
            <p className="mt-3 rounded-md border border-line bg-subtle px-3 py-2 text-sm text-ink-2">
              Merged into {mergedInto ?? "a requirement that no longer exists"}.
            </p>
          )}
          {r.change_request_for && (
            <p className="mt-3">
              <ChangeRequestBadge requirement={r} />
            </p>
          )}
          {r.approval && (
            <p className="mt-3 rounded-md border border-ok/25 bg-ok-soft px-3 py-2 text-sm text-ok">
              Version {r.approval.version} approved{r.approval.approved_by_name && ` by ${r.approval.approved_by_name}`} on{" "}
              {formatTime(r.approval.approved_at)}.
              {r.approval.override_reason && (
                <span className="mt-1 block text-xs text-ok">
                  Approved over {r.approval.open_high_finding_ids.length} open High finding
                  {r.approval.open_high_finding_ids.length === 1 ? "" : "s"}. Reason: {r.approval.override_reason}
                </span>
              )}
            </p>
          )}
          {mergedHere.length > 0 && (
            <p className="mt-3 text-xs text-ink-2">
              Merged here: <span className="font-mono">{mergedHere.map((m) => m.code).join(", ")}</span>
            </p>
          )}
        </section>

        <Section title="Quality and findings">
          <div className="space-y-3">
            <QualitySummary requirement={r} />
            {detail?.data ? (
              <FindingList
                detail={detail.data}
                disabled={busy}
                onOpen={onOpenRequirement}
                onMergeInto={onMergeInto}
              />
            ) : (
              <Loading detail={detail} what="findings" onRetry={onRetry} />
            )}
          </div>
        </Section>

        <Section title="Clarification">
          {detail?.data ? (
            <Clarifications
              key={detail.data.id}
              projectId={projectId}
              detail={detail.data}
              disabled={busy}
              onDetail={onDetail}
              notify={notify}
            />
          ) : (
            <Loading detail={detail} what="clarification questions" onRetry={onRetry} />
          )}
        </Section>

        <Section title="Test cases">
          {detail?.data ? (
            <TestCasesSummary
              projectId={projectId}
              detail={detail.data}
              disabled={busy}
              onDetail={onDetail}
              notify={notify}
            />
          ) : (
            <Loading detail={detail} what="test cases" onRetry={onRetry} />
          )}
        </Section>

        <Section title="Task">
          {detail?.data ? (
            <TaskSummary detail={detail.data} />
          ) : (
            <Loading detail={detail} what="the task" onRetry={onRetry} />
          )}
        </Section>

        <Section title="Trace links">
          {detail?.data ? (
            <TraceLinksSummary projectId={projectId} detail={detail.data} />
          ) : (
            <Loading detail={detail} what="trace links" onRetry={onRetry} />
          )}
        </Section>

        <Section title="Source messages">
          {detail?.data ? (
            <SourceMessages projectId={projectId} detail={detail.data} codes={codes} />
          ) : (
            <Loading detail={detail} what="source messages" onRetry={onRetry} />
          )}
        </Section>

        <Section title="Version history">
          {detail?.data ? (
            <VersionHistory versions={detail.data.versions} />
          ) : (
            <Loading detail={detail} what="version history" onRetry={onRetry} />
          )}
        </Section>
      </div>

      {actions && <footer className="border-t border-line bg-subtle/60 px-5 py-3">{actions}</footer>}
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 border-b border-line pb-1 font-mono text-[11px] font-medium tracking-wider text-ink-2 uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Loading({ detail, what, onRetry }: { detail: DetailState; what: string; onRetry: () => void }) {
  if (detail?.error) {
    return (
      <div className="space-y-2">
        <ErrorBanner message={`Could not load ${what}: ${detail.error}`} />
        <button type="button" onClick={onRetry} className={secondaryButton}>
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="animate-pulse space-y-2" aria-label={`Loading ${what}`}>
      <div className="h-3 w-full rounded-sm bg-subtle" />
      <div className="h-3 w-3/4 rounded-sm bg-subtle" />
    </div>
  );
}

function SourceMessages({
  projectId,
  detail,
  codes,
}: {
  projectId: string;
  detail: RequirementDetail;
  codes: Map<number, string>;
}) {
  if (detail.sources.length === 0) return <p className="text-sm text-ink-2">Source message was deleted.</p>;
  return (
    <ul className="space-y-3">
      {detail.sources.map((s) => (
        <li key={`${s.message_id}-${s.source_sentence}`}>
          <QuoteBlock channel={s.channel || sourceLabel(s.source)} meta={<SourceLine source={s} />}>
            <span className="block max-h-48 overflow-y-auto">
              <HighlightedMessage text={s.message_text} sentence={s.source_sentence} />
            </span>
          </QuoteBlock>
          {s.has_audio && <VoicePlayer projectId={projectId} messageId={s.message_id} />}
          {s.merged_from_id && (
            <p className="mt-1 pl-3 text-xs text-ink-2">
              From <span className="font-mono">{codes.get(s.merged_from_id) ?? "a merged requirement"}</span>
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function HighlightedMessage({ text, sentence }: { text: string; sentence: string }) {
  const at = text.indexOf(sentence);
  const mark = <mark className="rounded-sm bg-stage-tint px-0.5 text-ink underline decoration-stage/50 underline-offset-2">{sentence}</mark>;
  return (
    <span className="whitespace-pre-line text-sm text-ink">
      {at < 0 ? (
        mark
      ) : (
        <>
          {text.slice(0, at)}
          {mark}
          {text.slice(at + sentence.length)}
        </>
      )}
    </span>
  );
}
