"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getProjectSummary, type ProjectSummary } from "@/lib/api";
import { useSelectedProject } from "@/lib/selectedProject";
import { stageForPath, stageVars } from "@/lib/stages";

type Step = { key: keyof Omit<ProjectSummary, "project_id" | "last_activity">; label: string; href: string };

export const LIFECYCLE_STEPS: Step[] = [
  { key: "messages", label: "messages", href: "/messages" },
  { key: "requirements", label: "requirements", href: "/requirements" },
  { key: "approved", label: "approved", href: "/requirements" },
  { key: "tasks", label: "tasks", href: "/tasks" },
  { key: "traced", label: "traced", href: "/traceability" },
];

// "42 messages → 18 requirements → 9 approved → 7 tasks → 4 traced" for the selected project.
// Reloads on every navigation, so the counts follow what was just done on a page.
export default function LifecycleStrip() {
  const pathname = usePathname();
  const projectId = useSelectedProject();
  const [summary, setSummary] = useState<ProjectSummary | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let stale = false;
    getProjectSummary(projectId)
      .then((s) => !stale && setSummary(s))
      .catch(() => !stale && setSummary(null));
    return () => {
      stale = true;
    };
  }, [projectId, pathname]);

  if (!projectId) return null;
  const current = summary && String(summary.project_id) === projectId ? summary : null;

  return (
    <div className="border-b border-line bg-panel">
      <LifecycleCounts
        summary={current}
        activeHref={pathname}
        className="px-4 py-1.5 sm:px-6"
        label="Lifecycle of the selected project"
      />
    </div>
  );
}

// The counts as a row of chips in their stage colours (lib/stages.ts); also used on the project cards
export function LifecycleCounts({
  summary,
  activeHref,
  className = "",
  label,
  linked = true,
}: {
  summary: ProjectSummary | null;
  activeHref?: string;
  className?: string;
  label: string;
  linked?: boolean;
}) {
  return (
    <ol aria-label={label} className={`flex flex-wrap items-center gap-x-1 gap-y-1 text-xs ${className}`}>
      {LIFECYCLE_STEPS.map((step, i) => {
        const value = summary ? summary[step.key] : null;
        const active = activeHref !== undefined && activeHref.startsWith(step.href) && step.key !== "approved";
        const content = (
          <>
            <span className="font-mono font-semibold tabular-nums">{value ?? "–"}</span> {step.label}
          </>
        );
        const chip = "rounded-sm border bg-stage-tint px-1.5 py-0.5 text-stage";
        return (
          <li key={step.key} className="flex items-center gap-1" style={stageVars(stageForPath(step.href))}>
            {i > 0 && (
              <span aria-hidden="true" className="px-0.5 text-muted">
                →
              </span>
            )}
            {linked ? (
              <Link
                href={step.href}
                aria-current={active ? "page" : undefined}
                className={`${chip} ${active ? "border-stage font-semibold" : "border-transparent hover:border-stage/40"}`}
              >
                {content}
              </Link>
            ) : (
              <span className={`${chip} border-transparent`}>{content}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
