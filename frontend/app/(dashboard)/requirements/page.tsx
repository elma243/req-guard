"use client";

import NoProjectSelected from "@/components/NoProjectSelected";
import RequirementsView from "@/components/requirements/RequirementsView";
import { PageHeader } from "@/components/ui";
import { useSelectedProject } from "@/lib/selectedProject";

export default function RequirementsPage() {
  const projectId = useSelectedProject();
  return (
    <>
      <PageHeader
        crumbs={["Project", "Refine", "Requirements"]}
        title="Requirements"
        description="Review what was extracted from client messages. Each requirement keeps the client's original sentence."
      />
      {projectId ? <RequirementsView key={projectId} projectId={projectId} /> : <NoProjectSelected />}
    </>
  );
}
