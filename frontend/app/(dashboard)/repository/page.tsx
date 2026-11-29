"use client";

import NoProjectSelected from "@/components/NoProjectSelected";
import RepositoryView from "@/components/repo/RepositoryView";
import { PageHeader } from "@/components/ui";
import { useSelectedProject } from "@/lib/selectedProject";

export default function RepositoryPage() {
  const projectId = useSelectedProject();
  // The Analyze button lives in the repo card's state, so the card renders this header with it as the action
  const header = (actions?: React.ReactNode) => (
    <PageHeader
      crumbs={["Project", "Trace", "Repository"]}
      title="Repository"
      description="The project's GitHub Python repository: its code and tests at the last analysed commit, recent commits and pull requests."
      actions={actions}
    />
  );
  return projectId ? (
    <RepositoryView key={projectId} projectId={projectId} header={header} />
  ) : (
    <>
      {header()}
      <NoProjectSelected />
    </>
  );
}
