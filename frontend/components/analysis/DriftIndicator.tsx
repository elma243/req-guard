// Small drift marker for a requirement (Step 11): a severity dot that links to its most severe finding on the
// Analysis page. Used on Traceability rows and in the requirement panel. Renders nothing without findings.

import Link from "next/link";
import { StatusDot, type BadgeTone } from "@/components/ui";
import type { DriftBadge, FindingSeverity } from "@/lib/api";

export const SEVERITY_TONE: Record<FindingSeverity, BadgeTone> = {
  low: "neutral",
  medium: "warning",
  high: "danger",
};

export const SEVERITY_LABELS: Record<FindingSeverity, string> = { high: "High", medium: "Medium", low: "Low" };

export function findingHref(findingId: number) {
  return `/analysis?finding=${findingId}`;
}

export default function DriftIndicator({ drift }: { drift: DriftBadge | null | undefined }) {
  if (!drift) return null;
  const label = drift.count === 1 ? "Possible drift" : `Possible drift (${drift.count})`;
  const title =
    `${drift.count} change finding(s), ${drift.open} open; the most severe is ${drift.severity}. ` +
    "Open it on the Analysis page.";
  return (
    <Link
      href={findingHref(drift.finding_id)}
      title={title}
      className="rounded-sm border border-line bg-panel px-1.5 py-px hover:border-stage hover:[&>span]:text-stage"
    >
      <StatusDot tone={SEVERITY_TONE[drift.severity]}>{label}</StatusDot>
    </Link>
  );
}
