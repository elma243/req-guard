"use client";

import { Suspense } from "react";
import NoProjectSelected from "@/components/NoProjectSelected";
import AnalysisView from "@/components/analysis/AnalysisView";
import { PageHeader } from "@/components/ui";
import { useSelectedProject } from "@/lib/selectedProject";

export default function AnalysisPage() {
  const projectId = useSelectedProject();
  return (
    <>
      <PageHeader
        crumbs={["Project", "Trace", "Analysis"]}
        title="Analysis"
        description="What changed between two analysed commits, what it can affect, and possible drift between requirements, code and tests."
      />
      {projectId ? (
        // useSearchParams (the ?finding= highlight) needs a Suspense boundary for the production build
        <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
          <AnalysisView key={projectId} projectId={projectId} />
        </Suspense>
      ) : (
        <NoProjectSelected />
      )}
    </>
  );
}
