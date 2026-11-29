"use client";

import { useEffect, useState } from "react";
import { NewProjectForm, ProjectCard, projectGridClass } from "@/components/projects";
import { EmptyState, ErrorBanner, PageHeader, errorText, primaryButton } from "@/components/ui";
import { listProjects, type Project } from "@/lib/api";

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch((err) => setError(errorText(err)));
  }, []);

  const newProjectButton = (
    <button onClick={() => setShowForm(true)} className={primaryButton}>
      New project
    </button>
  );

  return (
    <div>
      <PageHeader
        crumbs={["ReqGuard", "Projects"]}
        title="Projects"
        description="Your projects and their team members."
        actions={!showForm && newProjectButton}
      />

      {showForm && (
        <NewProjectForm
          onCreated={(project) => {
            setProjects((list) => [project, ...(list ?? [])]);
            setShowForm(false);
          }}
          onCancel={() => setShowForm(false)}
        />
      )}

      <div>
        <ErrorBanner message={error} />
        {projects === null && !error && <p className="text-sm text-muted">Loading projects...</p>}
        {projects?.length === 0 && (
          <EmptyState action={!showForm && newProjectButton}>No projects yet. Create your first one.</EmptyState>
        )}
        <div className={projectGridClass}>
          {projects?.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}
        </div>
      </div>
    </div>
  );
}
