"use client";

// One drift or risk finding (Step 11). Evidence is shown as ID tags (requirement, commits, files, functions, tests)
// and the requirement's statement as a quote. A person acknowledges or dismisses it with a note; a dismissed
// finding stays dismissed in later runs until its evidence changes.

import Link from "next/link";
import { useState } from "react";
import { Button, IdTag, QuoteBlock, StatusDot, cardClass, inputClass, type BadgeTone } from "@/components/ui";
import { DRIFT_CATEGORY_LABELS, DRIFT_STATUS_LABELS, type DriftFinding, type DriftStatus } from "@/lib/api";
import { SEVERITY_LABELS, SEVERITY_TONE } from "./DriftIndicator";

export type DecisionAction = "acknowledge" | "dismiss" | "reopen";

const STATUS_TONE: Record<DriftStatus, BadgeTone> = { open: "stage", acknowledged: "neutral", dismissed: "neutral" };

const CHANGE_TONE: Record<string, BadgeTone> = {
  added: "success",
  modified: "warning",
  deleted: "danger",
  renamed: "stage",
  missing: "danger",
};

const HEADING = "font-mono text-[11px] font-medium tracking-wider text-ink-2 uppercase";

export function ChangeWord({ change }: { change: string }) {
  return <StatusDot tone={CHANGE_TONE[change] ?? "neutral"}>{change}</StatusDot>;
}

function shortSha(sha: string | null | undefined) {
  return (sha ?? "").slice(0, 7);
}

function EvidenceRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:gap-3">
      <dt className="pt-0.5 text-xs text-ink-2">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">{children}</dd>
    </div>
  );
}

function fileUrl(repoUrl: string, sha: string | null, path: string) {
  return sha ? `${repoUrl}/blob/${sha}/${path}` : null;
}

export default function FindingCard({
  finding: f,
  repoUrl,
  ruleLabels,
  highlighted = false,
  busy = false,
  onDecide,
}: {
  finding: DriftFinding;
  repoUrl: string;
  ruleLabels: Record<string, string>;
  highlighted?: boolean;
  busy?: boolean;
  onDecide: (finding: DriftFinding, action: DecisionAction, note: string | null) => void;
}) {
  const [asking, setAsking] = useState<"acknowledge" | "dismiss" | null>(null);
  const [note, setNote] = useState(f.note ?? "");
  const e = f.evidence;
  const dismissed = f.status === "dismissed";
  const changedFiles = e.files.filter((file) => file.change !== "source");

  function submit() {
    if (!asking) return;
    onDecide(f, asking, note.trim() || null);
    setAsking(null);
  }

  return (
    <article
      id={`finding-${f.id}`}
      aria-label={f.title}
      className={`${cardClass} scroll-mt-28 p-4 ${highlighted ? "border-stage ring-2 ring-stage/40" : ""} ${
        dismissed ? "bg-subtle/60" : ""
      }`}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusDot tone={SEVERITY_TONE[f.severity]} className="font-medium text-ink!">
          {SEVERITY_LABELS[f.severity]}
        </StatusDot>
        <span className="text-xs text-ink-2">{DRIFT_CATEGORY_LABELS[f.category] ?? f.category}</span>
        <StatusDot tone={STATUS_TONE[f.status]}>{DRIFT_STATUS_LABELS[f.status]}</StatusDot>
        {f.evidence_changed && <StatusDot tone="warning">Evidence changed since the last decision</StatusDot>}
        <span className="ml-auto font-mono text-[11px] text-muted">rule: {f.rule}</span>
      </header>

      <h3 className={`mt-2 text-sm font-semibold ${dismissed ? "text-ink-2" : "text-ink"}`}>{f.title}</h3>
      <p className="mt-1 text-sm text-ink-2">{f.message}</p>

      <dl className="mt-3 space-y-2">
        {e.requirement && (
          <EvidenceRow label="Requirement">
            <Link href="/requirements" className="hover:[&>span]:border-stage hover:[&>span]:text-stage">
              <IdTag>{e.requirement.code}</IdTag>
            </Link>
            <span className="text-xs text-ink-2">version {e.requirement.version}</span>
          </EvidenceRow>
        )}
        {(e.base_sha || e.head_sha) && (
          <EvidenceRow label="Commits">
            {e.base_sha && <IdTag>{shortSha(e.base_sha)}</IdTag>}
            {e.base_sha && <span className="text-xs text-muted">→</span>}
            {e.head_sha && <IdTag>{shortSha(e.head_sha)}</IdTag>}
            {e.commits.length > 0 && <span className="text-xs text-ink-2">changed in</span>}
            {e.commits.map((sha) => (
              <a key={sha} href={`${repoUrl}/commit/${sha}`} target="_blank" rel="noreferrer" className="hover:underline">
                <IdTag className="text-stage">{shortSha(sha)}</IdTag>
              </a>
            ))}
          </EvidenceRow>
        )}
        {changedFiles.length > 0 && (
          <EvidenceRow label="Files">
            {changedFiles.map((file) => {
              const url = file.change === "deleted" || file.change === "missing" ? null : fileUrl(repoUrl, e.head_sha, file.path);
              const tag = <IdTag className={url ? "text-stage" : ""}>{file.path}</IdTag>;
              return (
                <span key={`${file.path}-${file.change}`} className="inline-flex items-center gap-1.5">
                  {url ? (
                    <a href={url} target="_blank" rel="noreferrer" className="hover:underline">
                      {tag}
                    </a>
                  ) : (
                    tag
                  )}
                  <ChangeWord change={file.change} />
                  {file.old_path && <span className="text-xs text-muted">from {file.old_path}</span>}
                </span>
              );
            })}
          </EvidenceRow>
        )}
        {e.functions.length > 0 && (
          <EvidenceRow label="Functions">
            {e.functions.map((fn) => (
              <span key={`${fn.path}::${fn.qualname}-${fn.change}`} className="inline-flex items-center gap-1.5">
                <IdTag>{fn.qualname}()</IdTag>
                <ChangeWord change={fn.change} />
                {fn.old_qualname && <span className="text-xs text-muted">was {fn.old_qualname}</span>}
              </span>
            ))}
          </EvidenceRow>
        )}
        {e.tests.length > 0 && (
          <EvidenceRow label="Linked tests">
            {e.tests.map((t) => (
              <span key={t.key} className="inline-flex items-center gap-1.5">
                <IdTag>{t.key}</IdTag>
                <span className="text-xs text-muted">{t.changed ? "changed" : "unchanged"}</span>
              </span>
            ))}
          </EvidenceRow>
        )}
        {e.links.length > 0 && f.category === "broken_link" && (
          <EvidenceRow label="Link">
            {e.links.map((l) => (
              <IdTag key={l.id}>{l.key}</IdTag>
            ))}
            {e.renamed_to && (
              <>
                <span className="text-xs text-ink-2">possibly now</span>
                <IdTag>{e.renamed_to}</IdTag>
              </>
            )}
          </EvidenceRow>
        )}
        {e.affected.length > 0 && (
          <EvidenceRow label="Affects">
            <span className="text-xs text-ink-2">{e.affected_count ?? e.affected.length} modules, e.g.</span>
            {e.affected.slice(0, 8).map((a) => (
              <IdTag key={a.path}>{a.module}</IdTag>
            ))}
          </EvidenceRow>
        )}
      </dl>

      {e.requirement && (
        <QuoteBlock className="mt-3" channel={`${e.requirement.code} v${e.requirement.version}`}>
          {e.requirement.statement}
        </QuoteBlock>
      )}

      <div className="mt-3 rounded-md border border-stage/20 bg-stage-tint px-3 py-2">
        <p className={HEADING}>Recommended check</p>
        <p className="mt-0.5 text-sm text-ink">{f.recommended_check}</p>
      </div>

      {f.risk_rules.length > 0 && (
        <p className="mt-2 text-xs text-ink-2">
          Severity from: {f.risk_rules.map((id) => ruleLabels[id] ?? id).join(", ")}
        </p>
      )}

      {(f.note || f.decided_by) && (
        <p className="mt-2 text-xs text-ink-2">
          {f.decided_by && (
            <>
              {DRIFT_STATUS_LABELS[f.status]} by {f.decided_by}
              {f.decided_at && ` on ${f.decided_at.slice(0, 10)}`}
              {f.note && ": "}
            </>
          )}
          {f.note && <span className="text-ink">“{f.note}”</span>}
        </p>
      )}

      {asking ? (
        <div className="mt-3 space-y-2">
          <label htmlFor={`note-${f.id}`} className="block text-xs font-medium text-ink">
            {asking === "dismiss" ? "Why is this not a problem? (optional)" : "Note (optional)"}
          </label>
          <textarea
            id={`note-${f.id}`}
            value={note}
            onChange={(ev) => setNote(ev.target.value)}
            maxLength={1000}
            rows={2}
            className={inputClass}
          />
          <div className="flex gap-2">
            <Button variant="primary" size="sm" disabled={busy} onClick={submit}>
              {asking === "dismiss" ? "Dismiss" : "Acknowledge"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setAsking(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {f.status !== "acknowledged" && (
            <Button size="sm" disabled={busy} onClick={() => setAsking("acknowledge")}>
              Acknowledge
            </Button>
          )}
          {f.status !== "dismissed" && (
            <Button size="sm" disabled={busy} onClick={() => setAsking("dismiss")}>
              Dismiss
            </Button>
          )}
          {f.status !== "open" && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => onDecide(f, "reopen", null)}>
              Reopen
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
