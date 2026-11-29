"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { sourceLabel } from "@/components/SourceBadge";
import { ToastStack, useToasts } from "@/components/Toast";
import {
  ErrorBanner,
  NoticeBanner,
  dangerButton,
  errorText,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/ui";
import {
  BULK_LIMIT,
  REQUIREMENT_STATUSES,
  RULE_BASED_MODEL,
  RULE_BASED_NOTICE,
  SIMILARITY_UNAVAILABLE,
  acceptRequirement,
  approveRequirement,
  bulkRequirements,
  getRequirement,
  listRequirements,
  mergeRequirements,
  rejectRequirement,
  restoreRequirement,
  unapproveRequirement,
  undoRequirement,
  validateRequirements,
  type Requirement,
  type RequirementDetail,
  type RequirementStatus,
  type RequirementType,
} from "@/lib/api";
import ApproveDialog from "./ApproveDialog";
import EditDialog from "./EditDialog";
import MergeDialog from "./MergeDialog";
import RejectDialog from "./RejectDialog";
import RequirementPanel, { type DetailState } from "./RequirementPanel";
import RequirementTable, { TableSkeleton } from "./RequirementTable";
import ScopeGrowthChart from "./ScopeGrowthChart";
import { Kbd } from "./labels";

type StatusFilter = RequirementStatus | "all";

type ReviewAction = "accept" | "reject";

type Dialog =
  | { kind: "reject"; ids: number[] }
  | { kind: "edit"; id: number }
  | { kind: "merge"; id: number }
  | { kind: "approve"; id: number };

// Moving quickly through rows only loads the one you stop on
const DETAIL_DELAY_MS = 120;

const PAST_TENSE: Record<ReviewAction, string> = { accept: "accepted", reject: "rejected" };

// The whole project is loaded once, so filters answer instantly and each status can show its count
type Toggles = { issuesOnly: boolean; changesOnly: boolean };

function matches(r: Requirement, type: RequirementType | "", source: string, toggles: Toggles, query: string) {
  if (toggles.issuesOnly && !r.has_issues) return false;
  if (toggles.changesOnly && !r.change_request_for) return false;
  if (type && r.current.type !== type) return false;
  if (source && !r.sources.some((s) => s.source === source)) return false;
  if (!query) return true;
  const text = [
    r.code,
    r.current.statement,
    r.current.actor,
    ...r.sources.flatMap((s) => [s.source_sentence, s.author]),
  ];
  return text.some((t) => t.toLocaleLowerCase().includes(query));
}

export default function RequirementsView({ projectId }: { projectId: string }) {
  const [result, setResult] = useState<{ data?: Requirement[]; error?: string } | null>(null);
  const [reload, setReload] = useState(0);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<RequirementType | "">("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [changesOnly, setChangesOnly] = useState(false);
  // Why the last Validate could not run the duplicate / conflict checks
  const [similarityIssue, setSimilarityIssue] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [validating, setValidating] = useState(false);

  // The row the keyboard and the panel work on
  const [activeId, setActiveId] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [detail, setDetail] = useState<(NonNullable<DetailState> & { id: number }) | null>(null);
  const [detailReload, setDetailReload] = useState(0);

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { toasts, show, dismiss } = useToasts();

  useEffect(() => {
    let cancelled = false;
    listRequirements(projectId)
      .then((data) => !cancelled && setResult({ data }))
      .catch((err) => !cancelled && setResult({ error: errorText(err) }));
    return () => {
      cancelled = true;
    };
  }, [projectId, reload]);

  const data = result?.data;
  const query = search.trim().toLocaleLowerCase();

  // Rows that pass every filter but status: the status chips count these
  const unfiltered = useMemo(
    () => (data ?? []).filter((r) => matches(r, typeFilter, sourceFilter, { issuesOnly, changesOnly }, query)),
    [data, typeFilter, sourceFilter, issuesOnly, changesOnly, query],
  );
  const counts = useMemo(() => {
    const byStatus: Partial<Record<RequirementStatus, number>> = {};
    for (const r of unfiltered) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    return byStatus;
  }, [unfiltered]);
  const visible = useMemo(
    () => (statusFilter === "all" ? unfiltered : unfiltered.filter((r) => r.status === statusFilter)),
    [unfiltered, statusFilter],
  );

  const sources = useMemo(() => [...new Set((data ?? []).flatMap((r) => r.sources.map((s) => s.source)))].sort(), [data]);
  const codes = useMemo(() => new Map((data ?? []).map((r) => [r.id, r.code])), [data]);

  const otherFilters = Boolean(typeFilter || sourceFilter || issuesOnly || changesOnly || query);
  const issueCount = useMemo(() => (data ?? []).filter((r) => r.has_issues).length, [data]);
  const changeCount = useMemo(() => (data ?? []).filter((r) => r.change_request_for).length, [data]);

  // Filtered out = no active row, so nothing can act on a requirement you cannot see
  const active = visible.find((r) => r.id === activeId) ?? null;
  const panelId = panelOpen && active ? active.id : null;
  const mergedHere = panelId === null ? [] : (data ?? []).filter((r) => r.merged_into_id === panelId);

  useEffect(() => {
    if (panelId === null) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      getRequirement(projectId, panelId)
        .then((data) => !cancelled && setDetail({ id: panelId, data }))
        .catch((err) => !cancelled && setDetail({ id: panelId, error: errorText(err) }));
    }, DETAIL_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [projectId, panelId, detailReload]);

  function open(id: number) {
    setActiveId(id);
    setPanelOpen(true);
  }

  // Opened from a finding: the other requirement may be hidden by the filters, so they are cleared first
  function openAnywhere(id: number) {
    if (!visible.some((r) => r.id === id)) clearFilters();
    open(id);
  }

  function retryDetail() {
    setDetail(null);
    setDetailReload((n) => n + 1);
  }

  // Bulk actions work on ticked rows you can see; rows a filter hides are never touched
  const selectedRows = visible.filter((r) => selected.has(r.id));

  function setRows(updated: Requirement[]) {
    const byId = new Map(updated.map((r) => [r.id, r]));
    setResult((current) => (current?.data ? { data: current.data.map((r) => byId.get(r.id) ?? r) } : current));
  }

  function applyDetail(updated: RequirementDetail) {
    setRows([updated]);
    // The panel may be on the next row by now: its detail must not be replaced by this slower answer
    setDetail((current) => (current?.id === updated.id ? { id: updated.id, data: updated } : current));
  }

  // After a merge or restore other rows changed too (their sources)
  function refreshList() {
    listRequirements(projectId)
      .then((data) => setResult({ data }))
      .catch((err) => show("error", `Could not refresh the list: ${errorText(err)}`));
  }

  async function validate() {
    if (validating) return;
    setValidating(true);
    try {
      const { validated, with_issues, findings, similarity_unavailable_reason } = await validateRequirements(projectId);
      refreshList();
      setDetailReload((n) => n + 1);
      setSimilarityIssue(similarity_unavailable_reason);
      show(
        "info",
        `Validated ${validated} requirements: ${findings} possible ${findings === 1 ? "issue" : "issues"} in ${with_issues}.`,
      );
    } catch (err) {
      show("error", `Could not validate: ${errorText(err)}`);
    } finally {
      setValidating(false);
    }
  }

  function markBusy(ids: number[], on: boolean) {
    setBusy((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  // Why this action cannot be used on this requirement; null when it can
  function blockedReason(r: Requirement, action: ReviewAction | "edit") {
    if (r.status === "merged") return `${r.code} is merged. Restore it first.`;
    if (action === "edit" && r.status === "rejected") return `${r.code} is rejected. Restore it before editing.`;
    if (action !== "edit" && r.status === PAST_TENSE[action]) return `${r.code} is already ${r.status}.`;
    if (action !== "edit" && r.approval) return `${r.code} is approved. Remove the approval first.`;
    return null;
  }

  // The next row becomes active, so reviewing keeps flowing. The row itself stays if it stays in the list.
  function moveOn(r: Requirement, newStatus: string) {
    if (r.id !== activeId) return;
    const index = visible.findIndex((row) => row.id === r.id);
    const leavesList = statusFilter !== "all" && statusFilter !== newStatus;
    const next = visible[index + 1] ?? (leavesList ? visible[index - 1] : r);
    setActiveId(next?.id ?? null);
  }

  // Shows a status before the server answers; its answer then replaces the row and the panel's detail
  function showStatus(id: number, status: RequirementStatus) {
    setResult((current) =>
      current?.data ? { data: current.data.map((row) => (row.id === id ? { ...row, status } : row)) } : current,
    );
    setDetail((current) =>
      current?.id === id && current.data ? { ...current, data: { ...current.data, status } } : current,
    );
  }

  async function review(r: Requirement, action: ReviewAction, reason = "") {
    const blocked = blockedReason(r, action);
    if (blocked) return show("info", blocked);
    if (busy.has(r.id)) return;
    moveOn(r, PAST_TENSE[action]);
    markBusy([r.id], true);
    // Accepting only changes the status (the pair checks run on the server afterwards): show it at once
    if (action === "accept") showStatus(r.id, "accepted");
    try {
      applyDetail(
        action === "accept"
          ? await acceptRequirement(projectId, r.id)
          : await rejectRequirement(projectId, r.id, reason),
      );
      show("undo", `${r.code} ${PAST_TENSE[action]}`, () => void undo([r.id], r.id));
    } catch (err) {
      if (action === "accept") showStatus(r.id, r.status); // not accepted: back to what it was
      show("error", `${r.code}: ${errorText(err)}`);
    } finally {
      markBusy([r.id], false);
    }
  }

  async function reviewMany(ids: number[], action: ReviewAction, reason = "") {
    if (ids.length > BULK_LIMIT) return show("error", `Select at most ${BULK_LIMIT} requirements at a time.`);
    markBusy(ids, true);
    try {
      const { updated, skipped } = await bulkRequirements(projectId, ids, action, reason);
      setRows(updated);
      setSelected(new Set());
      setDetailReload((n) => n + 1);
      const done = `${PAST_TENSE[action].replace(/^./, (c) => c.toUpperCase())} ${updated.length}`;
      const codes = skipped.slice(0, 3).map((s) => s.code).join(", ");
      const text = skipped.length ? `${done}, skipped ${skipped.length}: ${codes}${skipped.length > 3 ? "..." : ""}` : done;
      if (updated.length > 0) show("undo", text, () => void undo(updated.map((r) => r.id)));
      else show("info", text);
    } catch (err) {
      show("error", errorText(err));
    } finally {
      markBusy(ids, false);
    }
  }

  // Called from a toast, possibly after other actions: only uses functional state updates
  async function undo(ids: number[], returnTo?: number) {
    markBusy(ids, true);
    try {
      if (ids.length === 1) {
        applyDetail(await undoRequirement(projectId, ids[0]));
      } else {
        const { updated, skipped } = await bulkRequirements(projectId, ids, "undo");
        setRows(updated);
        setDetailReload((n) => n + 1);
        if (skipped.length) show("error", `Could not undo ${skipped.map((s) => s.code).join(", ")}`);
      }
      if (returnTo !== undefined) setActiveId(returnTo);
    } catch (err) {
      show("error", `Could not undo: ${errorText(err)}`);
    } finally {
      markBusy(ids, false);
    }
  }

  // From a possible-duplicate finding: fold `r` into `targetId`, then show the requirement that stays
  async function mergeInto(r: Requirement, targetId: number) {
    const target = data?.find((row) => row.id === targetId);
    if (!target) return show("error", "That requirement is no longer in the list.");
    if (target.status === "merged" || target.status === "rejected") {
      return show("info", `${target.code} is ${target.status}. Restore it first.`);
    }
    if (busy.has(r.id)) return;
    markBusy([r.id], true);
    try {
      const updated = await mergeRequirements(projectId, targetId, [r.id]);
      applyDetail(updated);
      refreshList();
      openAnywhere(targetId);
      show("info", `Merged ${r.code} into ${updated.code}. Restore ${r.code} to undo.`);
    } catch (err) {
      show("error", `${r.code}: ${errorText(err)}`);
    } finally {
      markBusy([r.id], false);
    }
  }

  async function restore(r: Requirement) {
    if (busy.has(r.id)) return;
    markBusy([r.id], true);
    try {
      applyDetail(await restoreRequirement(projectId, r.id));
      if (r.status === "merged") refreshList();
      show("info", `${r.code} restored to suggested`);
    } catch (err) {
      show("error", `${r.code}: ${errorText(err)}`);
    } finally {
      markBusy([r.id], false);
    }
  }

  function requestReject(r: Requirement) {
    const blocked = blockedReason(r, "reject");
    if (blocked) show("info", blocked);
    else setDialog({ kind: "reject", ids: [r.id] });
  }

  function requestEdit(r: Requirement) {
    const blocked = blockedReason(r, "edit");
    if (blocked) show("info", blocked);
    else if (r.approval && !window.confirm(`Editing ${r.code} creates a new version and removes its approval. Continue?`)) return;
    else setDialog({ kind: "edit", id: r.id });
  }

  // Approve (separate from accept). Open High findings need a reason first, asked in a dialog.
  function requestApprove(r: Requirement) {
    if (r.open_high_findings > 0) setDialog({ kind: "approve", id: r.id });
    else void approval(r, "approve");
  }

  async function approval(r: Requirement, action: "approve" | "unapprove", reason?: string) {
    if (busy.has(r.id)) return;
    markBusy([r.id], true);
    try {
      applyDetail(
        action === "approve"
          ? await approveRequirement(projectId, r.id, reason)
          : await unapproveRequirement(projectId, r.id),
      );
      show("info", action === "approve" ? `${r.code} approved` : `Approval of ${r.code} removed`);
    } catch (err) {
      show("error", `${r.code}: ${errorText(err)}`);
    } finally {
      markBusy([r.id], false);
    }
  }

  function confirmReject(ids: number[], reason: string) {
    setDialog(null);
    const single = ids.length === 1 ? data?.find((r) => r.id === ids[0]) : undefined;
    if (single) void review(single, "reject", reason);
    else void reviewMany(ids, "reject", reason);
  }

  function toggleRow(id: number) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function moveBy(step: number) {
    if (visible.length === 0) return;
    const index = visible.findIndex((r) => r.id === active?.id);
    const next = index < 0 ? 0 : Math.min(Math.max(index + step, 0), visible.length - 1);
    setActiveId(visible[next].id);
  }

  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (dialog || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    const typing =
      target?.closest("textarea, select, [contenteditable='true']") || target?.matches("input:not([type='checkbox'])");
    if (typing) return;

    // e.code is the physical key, so these still work with a Bangla keyboard layout active
    const needsRow = () => {
      if (!active && visible.length > 0) show("info", "Press J to choose a requirement first.");
      return active && !busy.has(active.id) ? active : null;
    };
    let row: Requirement | null;
    switch (e.code) {
      case "KeyJ":
        moveBy(1);
        break;
      case "KeyK":
        moveBy(-1);
        break;
      case "KeyA":
        if ((row = needsRow())) void review(row, "accept");
        break;
      case "KeyR":
        if ((row = needsRow())) requestReject(row);
        break;
      case "KeyE":
        if ((row = needsRow())) requestEdit(row);
        break;
      case "Enter":
      case "NumpadEnter":
        if (!active || target?.closest("button, a, input")) return; // their own Enter does the job
        setPanelOpen(true);
        break;
      case "Escape":
        if (!panelOpen) return;
        setPanelOpen(false);
        break;
      default:
        return;
    }
    e.preventDefault();
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onShortcut(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const dialogRequirement = dialog && dialog.kind !== "reject" ? data?.find((r) => r.id === dialog.id) : undefined;
  const rejectTitle =
    dialog?.kind === "reject"
      ? dialog.ids.length === 1
        ? `Reject ${codes.get(dialog.ids[0])}`
        : `Reject ${dialog.ids.length} requirements`
      : "";

  function clearFilters() {
    setStatusFilter("all");
    setTypeFilter("");
    setSourceFilter("");
    setIssuesOnly(false);
    setChangesOnly(false);
    setSearch("");
  }

  function retry() {
    setResult(null); // back to the loading state
    setReload((n) => n + 1);
  }

  return (
    // Beside the open panel the list uses the free width instead of the usual page width
    <div className={`space-y-4 ${panelId === null ? "" : "lg:pr-[27.5rem]"}`}>
      {result?.error && (
        <div className="space-y-3">
          <ErrorBanner message={`Could not load requirements: ${result.error}`} />
          <button type="button" onClick={retry} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
      {data?.some((r) => r.current.ai_model === RULE_BASED_MODEL) && (
        <div>
          <NoticeBanner
            message={RULE_BASED_NOTICE}
            detail="Requirements marked “Rule-based” are the client's own sentences, found by cue words. Review them, or extract again when the AI is back."
          />
        </div>
      )}

      {similarityIssue && (
        <div>
          <NoticeBanner
            message={SIMILARITY_UNAVAILABLE}
            detail={`${similarityIssue} The other checks ran; duplicates, conflicts and change requests were not looked for.`}
          />
        </div>
      )}
      {data && <ScopeGrowthChart requirements={data} />}

      {data && data.length > 0 && (
        <div className="space-y-3 rounded-md border border-line bg-panel p-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
            <StatusChip label="All" count={unfiltered.length} on={statusFilter === "all"} onClick={() => setStatusFilter("all")} />
            {REQUIREMENT_STATUSES.map((s) => (
              <StatusChip key={s} label={s} count={counts[s] ?? 0} on={statusFilter === s} onClick={() => setStatusFilter(s)} />
            ))}
            <span className="ml-auto flex flex-wrap items-center gap-1.5">
              <StatusChip
                label="Has issues"
                count={issueCount}
                on={issuesOnly}
                onClick={() => setIssuesOnly(!issuesOnly)}
              />
              <StatusChip
                label="Change requests"
                count={changeCount}
                on={changesOnly}
                onClick={() => setChangesOnly(!changesOnly)}
              />
              <button type="button" onClick={() => void validate()} disabled={validating} className={primaryButton}>
                {validating ? "Validating..." : "Validate"}
              </button>
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              aria-label="Search requirements"
              placeholder="Search text, code, sentence or author"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.blur(); // back to the keyboard shortcuts
              }}
              className={`${inputClass} min-w-56 flex-1`}
            />
            <select
              aria-label="Filter by type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as RequirementType | "")}
              className={`${inputClass} w-44`}
            >
              <option value="">All types</option>
              <option value="functional">Functional</option>
              <option value="non_functional">Non-functional</option>
            </select>
            <select
              aria-label="Filter by source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className={`${inputClass} w-44`}
            >
              <option value="">All sources</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {sourceLabel(s)}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {!result && <TableSkeleton />}
      {data?.length === 0 && (
        <EmptyState title="No requirements yet">
          Import client messages, then click{" "}
          <Link href="/messages" className="font-medium text-stage hover:underline">
            Extract requirements
          </Link>{" "}
          on the Messages page.
        </EmptyState>
      )}
      {data && data.length > 0 && visible.length === 0 && (
        statusFilter === "suggested" && !otherFilters ? (
          <EmptyState title="All reviewed">Nothing is waiting for review.</EmptyState>
        ) : (
          <EmptyState title="No requirements match these filters">
            <button type="button" onClick={clearFilters} className="font-medium text-stage hover:underline">
              Clear filters
            </button>
          </EmptyState>
        )
      )}
      {selectedRows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-stage/30 bg-stage-tint px-3 py-2 text-sm">
          <span className="mr-2 font-mono font-medium text-stage tabular-nums">{selectedRows.length} selected</span>
          <button
            type="button"
            onClick={() => void reviewMany(selectedRows.map((r) => r.id), "accept")}
            className={primaryButton}
          >
            Accept
          </button>
          <button
            type="button"
            onClick={() => setDialog({ kind: "reject", ids: selectedRows.map((r) => r.id) })}
            className={dangerButton}
          >
            Reject
          </button>
          <button type="button" onClick={() => setSelected(new Set())} className={secondaryButton}>
            Clear
          </button>
        </div>
      )}
      {visible.length > 0 && (
        <RequirementTable
          rows={visible}
          codes={codes}
          compact={panelId !== null}
          activeId={active?.id ?? null}
          onOpen={open}
          selected={selected}
          busy={busy}
          onToggle={toggleRow}
          onToggleAll={(on) => setSelected(on ? new Set(visible.map((r) => r.id)) : new Set())}
        />
      )}

      {data && data.length > 0 && (
        <p className="text-sm text-ink-2 tabular-nums">
          Showing {visible.length} of {data.length} · {data.filter((r) => r.status === "suggested").length} waiting for
          review
        </p>
      )}
      {visible.length > 0 && (
        <p className="-mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
          <span>
            <Kbd>J</Kbd> <Kbd>K</Kbd> next / previous
          </span>
          <span>
            <Kbd>A</Kbd> accept
          </span>
          <span>
            <Kbd>R</Kbd> reject
          </span>
          <span>
            <Kbd>E</Kbd> edit
          </span>
          <span>
            <Kbd>Enter</Kbd> open
          </span>
          <span>
            <Kbd>Esc</Kbd> close
          </span>
        </p>
      )}

      {active && panelId !== null && (
        <RequirementPanel
          projectId={projectId}
          requirement={active}
          detail={detail?.id === panelId ? detail : null}
          codes={codes}
          mergedHere={mergedHere}
          onRetry={retryDetail}
          onClose={() => setPanelOpen(false)}
          busy={busy.has(active.id)}
          onOpenRequirement={openAnywhere}
          onMergeInto={(targetId) => void mergeInto(active, targetId)}
          onDetail={applyDetail}
          notify={(kind, text) => show(kind, text)}
          actions={
            <PanelActions
              requirement={active}
              disabled={busy.has(active.id)}
              onAccept={() => void review(active, "accept")}
              onReject={() => requestReject(active)}
              onEdit={() => requestEdit(active)}
              onMerge={() => setDialog({ kind: "merge", id: active.id })}
              onRestore={() => void restore(active)}
              onApprove={() => requestApprove(active)}
              onUnapprove={() => void approval(active, "unapprove")}
            />
          }
        />
      )}

      {dialog?.kind === "reject" && (
        <RejectDialog
          title={rejectTitle}
          onConfirm={(reason) => confirmReject(dialog.ids, reason)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "edit" && dialogRequirement && (
        <EditDialog
          projectId={projectId}
          requirement={dialogRequirement}
          onSaved={(updated) => {
            applyDetail(updated);
            setDialog(null);
            show("info", `${updated.code} saved as version ${updated.current.version}`);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "approve" && dialogRequirement && (
        <ApproveDialog
          requirement={dialogRequirement}
          onConfirm={(reason) => {
            setDialog(null);
            void approval(dialogRequirement, "approve", reason);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "merge" && dialogRequirement && (
        <MergeDialog
          projectId={projectId}
          target={dialogRequirement}
          requirements={data ?? []}
          onMerged={(updated, count) => {
            applyDetail(updated);
            refreshList();
            setDialog(null);
            show("info", `Merged ${count} into ${updated.code}`);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

function PanelActions({
  requirement: r,
  disabled,
  onAccept,
  onReject,
  onEdit,
  onMerge,
  onRestore,
  onApprove,
  onUnapprove,
}: {
  requirement: Requirement;
  disabled: boolean;
  onAccept: () => void;
  onReject: () => void;
  onEdit: () => void;
  onMerge: () => void;
  onRestore: () => void;
  onApprove: () => void;
  onUnapprove: () => void;
}) {
  const open = r.status !== "rejected" && r.status !== "merged";
  const approved = r.approval !== null;
  const locked = approved ? "Approved: remove the approval first" : undefined;
  const canApprove = r.status === "accepted" || r.status === "edited";
  return (
    <div className="flex flex-wrap gap-2">
      {open && !approved && (
        <button
          type="button"
          onClick={onApprove}
          disabled={disabled || !canApprove}
          title={canApprove ? undefined : "Accept or edit it first"}
          className={primaryButton}
        >
          Approve{r.open_high_findings > 0 && "…"}
        </button>
      )}
      {approved && (
        <button type="button" onClick={onUnapprove} disabled={disabled} className={secondaryButton}>
          Remove approval
        </button>
      )}
      {r.status !== "merged" && (
        <button
          type="button"
          onClick={onAccept}
          disabled={disabled || r.status === "accepted" || approved}
          title={locked}
          className={secondaryButton}
        >
          Accept
        </button>
      )}
      {open && (
        <button type="button" onClick={onReject} disabled={disabled || approved} title={locked} className={dangerButton}>
          Reject
        </button>
      )}
      {open && (
        <button type="button" onClick={onEdit} disabled={disabled} className={secondaryButton}>
          Edit
        </button>
      )}
      {open && (
        <button type="button" onClick={onMerge} disabled={disabled || approved} title={locked} className={secondaryButton}>
          Merge
        </button>
      )}
      {!open && (
        <button type="button" onClick={onRestore} disabled={disabled} className={secondaryButton}>
          Restore to suggested
        </button>
      )}
    </div>
  );
}

function StatusChip({ label, count, on, onClick }: { label: string; count: number; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-md border px-2.5 py-1 text-sm capitalize transition ${
        on
          ? "border-stage bg-stage-tint font-medium text-stage"
          : "border-line bg-panel text-ink-2 hover:border-line-strong hover:text-ink"
      }`}
    >
      {label} <span className={`font-mono text-xs tabular-nums ${on ? "text-stage" : "text-ink-2"}`}>{count}</span>
    </button>
  );
}

function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-line-strong bg-panel px-4 py-3.5">
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="mt-0.5 text-sm text-ink-2">{children}</p>
    </div>
  );
}
