"use client";

import NoProjectSelected from "@/components/NoProjectSelected";
import TraceabilityView from "@/components/trace/TraceabilityView";
import { PageHeader } from "@/components/ui";
import { useSelectedProject } from "@/lib/selectedProject";

export default function TraceabilityPage() {
  const projectId = useSelectedProject();
  return (
    <>
      <PageHeader
        crumbs={["Project", "Trace", "Traceability"]}
        title="Traceability"
        description="Approved requirements linked to the code and tests of the GitHub repository, with how far each one is covered. You confirm or reject what the AI suggests."
      />
      {projectId ? <TraceabilityView key={projectId} projectId={projectId} /> : <NoProjectSelected />}
    </>
  );
}
