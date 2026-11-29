"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import ModulesEditor from "@/components/ModulesEditor";
import RepoCard from "@/components/repo/RepoCard";
import {
  ErrorBanner,
  Label,
  PageHeader,
  cardClass,
  dangerButton,
  errorText,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/ui";
import {
  deleteProject,
  getProject,
  updateProject,
  type Project,
  type ProjectInput,
  type ProjectModule,
} from "@/lib/api";
import { setSelectedProject } from "@/lib/selectedProject";

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [form, setForm] = useState<ProjectInput>({ name: "", description: "", scope_text: "" });
  const [modules, setModules] = useState<ProjectModule[]>([]);
  const [jira, setJira] = useState({ key: "", issueType: "Task" });
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getProject(id)
      .then((p) => {
        setProject(p);
        setSelectedProject(p.id); // opening a project also makes it the sidebar selection
        setForm({ name: p.name, description: p.description, scope_text: p.scope_text });
        setModules(p.modules);
        setJira({ key: p.jira_task_project_key ?? "", issueType: p.jira_task_issue_type });
      })
      .catch((err) => setLoadError(errorText(err)));
  }, [id]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setError("Project name is required.");
      return;
    }
    // Empty rows are dropped; a description without a name is a mistake
    const filled = modules.filter((m) => m.name.trim() || m.description.trim());
    if (filled.some((m) => !m.name.trim())) {
      setError("Every module needs a name.");
      return;
    }
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const p = await updateProject(id, {
        ...form,
        name: form.name.trim(),
        modules: filled,
        jira_task_project_key: jira.key.trim(),
        jira_task_issue_type: jira.issueType.trim() || "Task",
      });
      setProject(p);
      setModules(p.modules);
      setJira({ key: p.jira_task_project_key ?? "", issueType: p.jira_task_issue_type });
      setSaved(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!project || !confirm(`Delete "${project.name}" and its team? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await deleteProject(id);
      router.push("/projects");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <div className="max-w-3xl space-y-4">
        <ErrorBanner message={loadError} />
        <Link href="/projects" className="text-sm font-medium text-stage hover:underline">
          ← Back to projects
        </Link>
      </div>
    );
  }
  if (!project) return <p className="text-sm text-ink-2">Loading project...</p>;

  return (
    <>
      <PageHeader
        crumbs={["Projects", project.name]}
        title={project.name}
        actions={
          <>
            <Link href="/projects" className={secondaryButton}>
              ← Projects
            </Link>
            <Link href={`/projects/${id}/team`} className={primaryButton}>
              Team
            </Link>
          </>
        }
      />
      <div className="max-w-3xl">
        <form onSubmit={handleSave} className={`${cardClass} space-y-4 p-6`}>
          <div>
            <Label htmlFor="name">Name</Label>
            <input
              id="name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              maxLength={200}
              className={inputClass}
            />
          </div>
          <div>
            <Label htmlFor="description">Description</Label>
            <textarea
              id="description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={3}
              className={inputClass}
            />
          </div>
          <div>
            <Label htmlFor="scope">Scope</Label>
            <textarea
              id="scope"
              value={form.scope_text}
              onChange={(e) => setForm({ ...form, scope_text: e.target.value })}
              rows={6}
              className={inputClass}
            />
          </div>
          <ModulesEditor modules={modules} onChange={setModules} />
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-ink">Jira project for tasks</legend>
            <p className="text-xs text-ink-2">
              &quot;Push to Jira&quot; on the Tasks page creates issues here. It can be a different Jira project from
              the one client messages are imported from. Leave the key empty to turn it off.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="jira-key">Project key</Label>
                <input
                  id="jira-key"
                  value={jira.key}
                  onChange={(e) => setJira({ ...jira, key: e.target.value.toUpperCase() })}
                  placeholder="DEV"
                  maxLength={30}
                  className={inputClass}
                />
              </div>
              <div>
                <Label htmlFor="jira-type">Issue type</Label>
                <input
                  id="jira-type"
                  value={jira.issueType}
                  onChange={(e) => setJira({ ...jira, issueType: e.target.value })}
                  placeholder="Task"
                  maxLength={50}
                  className={inputClass}
                />
              </div>
            </div>
          </fieldset>
          <ErrorBanner message={error} />
          {saved && <p className="text-sm text-ok">Saved.</p>}
          <div className="flex justify-between gap-3">
            <button type="submit" disabled={busy} className={primaryButton}>
              Save changes
            </button>
            <button type="button" onClick={handleDelete} disabled={busy} className={dangerButton}>
              Delete project
            </button>
          </div>
        </form>
        <div className="mt-8">
          <RepoCard projectId={id} />
        </div>
      </div>
    </>
  );
}
