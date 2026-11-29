"use client";

import ClarificationsView from "@/components/ClarificationsView";
import NoProjectSelected from "@/components/NoProjectSelected";
import { PageHeader } from "@/components/ui";
import { useSelectedProject } from "@/lib/selectedProject";

export default function ClarificationsPage() {
  const projectId = useSelectedProject();
  return (
    <>
      <PageHeader
        crumbs={["Project", "Refine", "Clarifications"]}
        title="Clarifications"
        description="Questions for the client about possibly vague, incomplete or conflicting requirements. Choose questions and create a link to share; the client answers without logging in."
      />
      {projectId ? <ClarificationsView key={projectId} projectId={projectId} /> : <NoProjectSelected />}
    </>
  );
}
