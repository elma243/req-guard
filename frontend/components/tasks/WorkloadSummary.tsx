// Workload per team member on the Tasks page (Step 9): skills, open and done tasks, and pending suggestions.

import Link from "next/link";
import type { MemberWorkload } from "@/lib/api";

export default function WorkloadSummary({ workload, projectId }: { workload: MemberWorkload[]; projectId: string }) {
  if (workload.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-line-strong bg-panel px-4 py-3.5 text-sm text-ink-2">
        No team members yet. Add members with their skills on the{" "}
        <Link href={`/projects/${projectId}/team`} className="font-medium text-stage hover:underline">
          Team
        </Link>{" "}
        page to get assignee suggestions.
      </p>
    );
  }
  return (
    <section aria-label="Workload per member">
      <h2 className="font-mono text-xs font-medium tracking-wider text-ink-2 uppercase">Workload</h2>
      <ul className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {workload.map((w) => {
          const open = w.assigned + w.in_progress;
          return (
            <li key={w.member.id} className="rounded-md border border-line bg-panel p-3">
              <p className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-semibold text-ink">{w.member.name}</span>
                <span className="font-mono text-[11px] text-ink-2">{w.member.role}</span>
              </p>
              <p className="mt-1 truncate text-xs text-muted" title={w.member.skills.join(", ")}>
                {w.member.skills.length ? w.member.skills.join(", ") : "No skills entered"}
              </p>
              <dl className="mt-2 grid grid-cols-4 gap-1 text-center text-xs">
                {(
                  [
                    ["Open", open],
                    ["In progress", w.in_progress],
                    ["Done", w.done],
                    ["Suggested", w.pending_suggestions],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="flex flex-col-reverse rounded-sm bg-stage-tint px-1 py-1.5">
                    <dt className="text-[11px] text-ink-2">{label}</dt>
                    <dd className="font-mono text-base font-semibold text-stage tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
