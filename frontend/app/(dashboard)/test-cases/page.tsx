"use client";

import { Suspense } from "react";
import NoProjectSelected from "@/components/NoProjectSelected";
import TestCasesView from "@/components/testcases/TestCasesView";
import { PageHeader, secondaryButton } from "@/components/ui";
import { testCaseExportUrl } from "@/lib/api";
import { useSelectedProject } from "@/lib/selectedProject";

export default function TestCasesPage() {
  const projectId = useSelectedProject();
  return (
    <>
      <PageHeader
        crumbs={["Project", "Refine", "Test Cases"]}
        title="Test Cases"
        description="Acceptance criteria and Given/When/Then test cases for approved requirements. AI suggestions are drafts until you accept them. They describe planned checks; they do not show that the system works."
        actions={
          projectId && (
            <>
              <a href={testCaseExportUrl(projectId, "csv")} download className={secondaryButton}>
                Export CSV
              </a>
              <a href={testCaseExportUrl(projectId, "pdf")} download className={secondaryButton}>
                Export PDF
              </a>
            </>
          )
        }
      />
      {projectId ? (
        // useSearchParams (the ?requirement= filter) needs a Suspense boundary for the production build
        <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
          <TestCasesView key={projectId} projectId={projectId} />
        </Suspense>
      ) : (
        <NoProjectSelected />
      )}
    </>
  );
}
