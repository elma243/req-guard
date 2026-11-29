"use client";

import NoProjectSelected from "@/components/NoProjectSelected";
import TasksView from "@/components/tasks/TasksView";
import { PageHeader } from "@/components/ui";
import { useSelectedProject } from "@/lib/selectedProject";

export default function TasksPage() {
  const projectId = useSelectedProject();
  return (
    <>
      <PageHeader
        crumbs={["Project", "Deliver", "Tasks"]}
        title="Tasks"
        description="Approved requirements grouped by module, one task each, with a suggested assignee and the reason. You decide who does what."
      />
      {projectId ? <TasksView key={projectId} projectId={projectId} /> : <NoProjectSelected />}
    </>
  );
}
