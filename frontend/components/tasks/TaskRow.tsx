"use client";

// One task on the Tasks page (Step 9): its requirement and test cases, why it is in its group, the AI's assignee
// suggestion (accept, change, reject), the status, "needs review", the Jira issue, and moving it to another group.
// Nothing is assigned until the lead acts.

import Link from "next/link";
import { IdTag, QuoteBlock, StatusDot, inputClass, type BadgeTone } from "@/components/ui";
import { TASK_STATUS_LABELS, type MemberRef, type Task, type TaskGroup, type TaskStatus } from "@/lib/api";

const smallButton = "rounded-md px-2 py-1 text-xs font-medium transition disabled:opacity-50";
const selectClass = `${inputClass} w-auto py-1 text-xs`;

// Work in hand takes the Deliver stage colour; green only when done
const STATUS_TONE: Record<TaskStatus, BadgeTone> = {
  suggested: "neutral",
  assigned: "stage",
  in_progress: "stage",
  done: "success",
};

export type TaskActions = {
  accept: (task: Task) => void;
  reject: (task: Task) => void;
  suggest: (task: Task) => void;
  assign: (task: Task, memberId: number) => void;
  setStatus: (task: Task, status: TaskStatus) => void;
  move: (task: Task, groupId: number) => void;
  reviewed: (task: Task) => void;
};

export default function TaskRow({
  task: t,
  members,
  groups,
  busy,
  actions,
}: {
  task: Task;
  members: MemberRef[];
  groups: TaskGroup[];
  busy: boolean;
  actions: TaskActions;
}) {
  const s = t.suggestion;
  const pending = t.assignee === null && s?.status === "suggested" && s.member !== null;
  const others = groups.filter((g) => g.id !== t.group_id);

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <IdTag>{t.code}</IdTag>
        <span aria-hidden="true" className="text-xs text-ink-2">
          →
        </span>
        <IdTag>{t.requirement.code}</IdTag>
        <StatusDot tone={STATUS_TONE[t.status]}>{TASK_STATUS_LABELS[t.status]}</StatusDot>
        {t.needs_review && (
          <span title={t.needs_review_reason ?? ""}>
            <StatusDot tone="warning" className="font-medium text-warn!">
              Needs review
            </StatusDot>
          </span>
        )}
        {!t.requirement.approved && <StatusDot tone="neutral">Not approved</StatusDot>}
        {t.jira_issue_key &&
          (t.jira_url ? (
            <a
              href={t.jira_url}
              target="_blank"
              rel="noreferrer"
              className="ml-auto hover:[&>span]:border-stage hover:[&>span]:text-stage"
            >
              <IdTag>{t.jira_issue_key}</IdTag>
            </a>
          ) : (
            <IdTag className="ml-auto">{t.jira_issue_key}</IdTag>
          ))}
      </div>
      <p className="mt-1.5 text-sm font-medium text-ink">{t.requirement.statement}</p>
      <p className="mt-1 text-xs text-ink-2">
        Test cases: {t.test_cases.accepted} accepted / {t.test_cases.total}
        {t.test_cases.codes.length > 0 && <span className="font-mono">{` (${t.test_cases.codes.join(", ")})`}</span>}{" "}
        ·{" "}
        <Link href={`/test-cases?requirement=${t.requirement.id}`} className="font-medium text-stage hover:underline">
          Open
        </Link>
      </p>
      <p className="mt-0.5 text-xs text-muted">
        <span className="text-ink-2">{t.group_origin === "user" ? "Placed by you: " : "Why here: "}</span>
        {t.grouping_reason}
      </p>

      {t.needs_review && (
        <p className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-warn/25 bg-warn-soft px-2.5 py-1.5 text-xs text-warn">
          {t.needs_review_reason}. Check the task still fits the requirement.
          <button
            type="button"
            onClick={() => actions.reviewed(t)}
            disabled={busy}
            className={`${smallButton} ml-auto border border-warn/30 bg-panel text-warn hover:bg-warn-soft`}
          >
            Mark reviewed
          </button>
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
        {t.assignee ? (
          <>
            <span className="text-ink-2">
              Assigned to <span className="font-medium text-ink">{t.assignee.name}</span>
            </span>
            <select
              aria-label={`Status of ${t.code}`}
              value={t.status}
              disabled={busy}
              onChange={(e) => actions.setStatus(t, e.target.value as TaskStatus)}
              className={selectClass}
            >
              <option value="assigned">Assigned</option>
              <option value="in_progress">In progress</option>
              <option value="done">Done</option>
              <option value="suggested">Unassign</option>
            </select>
          </>
        ) : pending ? (
          <>
            <QuoteBlock channel="AI suggestion" className="min-w-0 flex-1 basis-72 border-stage! bg-stage-tint/50!">
              <span className="font-medium">{s!.member!.name}</span> — {s!.reason}
              {s!.alternative && <span className="text-ink-2"> · next best: {s!.alternative.name}</span>}
            </QuoteBlock>
            <span className="flex gap-1">
              <button
                type="button"
                onClick={() => actions.accept(t)}
                disabled={busy}
                className={`${smallButton} border border-ok/30 bg-panel text-ok hover:bg-ok-soft`}
              >
                Accept
              </button>
              <button
                type="button"
                onClick={() => actions.reject(t)}
                disabled={busy}
                className={`${smallButton} text-danger hover:bg-danger-soft`}
              >
                Reject
              </button>
            </span>
          </>
        ) : (
          <>
            <span className="text-muted">
              {s?.status === "rejected" && s.member
                ? `Suggestion of ${s.member.name} rejected.`
                : s?.reason || "No suggestion yet."}
            </span>
            <button
              type="button"
              onClick={() => actions.suggest(t)}
              disabled={busy || members.length === 0}
              className={`${smallButton} text-stage hover:bg-stage-tint`}
            >
              Suggest
            </button>
          </>
        )}
        {members.length > 0 && (
          <select
            aria-label={`Assign ${t.code} to`}
            value=""
            disabled={busy}
            onChange={(e) => e.target.value && actions.assign(t, Number(e.target.value))}
            className={`${selectClass} ${t.assignee || pending ? "" : "ml-auto"}`}
          >
            <option value="">{t.assignee ? "Change assignee…" : pending ? "Pick someone else…" : "Assign to…"}</option>
            {members
              .filter((m) => m.id !== t.assignee?.id)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        )}
        {others.length > 0 && (
          <select
            aria-label={`Move ${t.code} to another group`}
            value=""
            disabled={busy}
            onChange={(e) => e.target.value && actions.move(t, Number(e.target.value))}
            className={selectClass}
          >
            <option value="">Move to…</option>
            {others.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
      </div>
    </li>
  );
}
