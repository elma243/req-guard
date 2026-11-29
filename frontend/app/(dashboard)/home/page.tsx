"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LifecycleCounts } from "@/components/LifecycleStrip";
import { NewProjectForm, ProjectCard, projectGridClass } from "@/components/projects";
import {
  EmptyState,
  ErrorBanner,
  PageHeader,
  StatusDot,
  cardClass,
  errorText,
  primaryButton,
  type BadgeTone,
} from "@/components/ui";
import {
  getMe,
  getProjectSummary,
  listFindings,
  listProjects,
  listQuestions,
  listRequirements,
  listTasks,
  type Project,
  type ProjectSummary,
} from "@/lib/api";
import { setSelectedProject, useSelectedProject } from "@/lib/selectedProject";
import { stageForPath, stageVars } from "@/lib/stages";
import { timeAgo } from "@/lib/time";

export default function HomePage() {
  const selected = useSelectedProject();
  const [name, setName] = useState("");
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    getMe()
      .then((u) => setName(u.name.split(/\s+/)[0] ?? ""))
      .catch(() => setName(""));
    listProjects()
      .then(setProjects)
      .catch((err) => setError(errorText(err)));
  }, []);

  // The top bar keeps the selection valid, so it is the project last worked on
  const current = projects?.find((p) => String(p.id) === selected) ?? null;

  const newProjectButton = (
    <button onClick={() => setShowForm(true)} className={primaryButton}>
      New project
    </button>
  );

  return (
    <div>
      <PageHeader
        crumbs={["ReqGuard", "Home"]}
        title={name ? `Welcome back, ${name}` : "Welcome back"}
        description="Pick up where you left off, or start something new."
        actions={!showForm && newProjectButton}
      />

      <ErrorBanner message={error} />
      {projects === null && !error && <p className="text-sm text-muted">Loading projects...</p>}

      {projects && (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-8">
            {current && (
              <section aria-labelledby="continue-title">
                <SectionTitle id="continue-title">Continue where you left off</SectionTitle>
                <ContinueCard project={current} />
              </section>
            )}

            <section aria-labelledby="projects-title">
              <div className="flex items-baseline justify-between gap-3">
                <SectionTitle id="projects-title">Your projects</SectionTitle>
                {projects.length > 0 && (
                  <Link href="/projects" className="text-sm text-accent hover:underline">
                    All projects →
                  </Link>
                )}
              </div>

              {showForm && (
                <NewProjectForm
                  onCreated={(project) => {
                    setProjects((list) => [project, ...(list ?? [])]);
                    setShowForm(false);
                  }}
                  onCancel={() => setShowForm(false)}
                />
              )}

              {projects.length === 0 ? (
                <EmptyState action={!showForm && newProjectButton}>No projects yet. Create your first one.</EmptyState>
              ) : (
                <div className={projectGridClass}>
                  {projects.map((p) => (
                    <ProjectCard key={p.id} project={p} onOpen={() => setSelectedProject(p.id)} />
                  ))}
                  {!showForm && (
                    <button
                      type="button"
                      onClick={() => setShowForm(true)}
                      className="flex min-h-36 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line-strong bg-panel/60 text-sm text-ink-2 transition hover:border-stage hover:text-stage"
                    >
                      <span aria-hidden="true" className="text-xl leading-none">
                        +
                      </span>
                      New project
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>

          {projects.length > 0 && (
            <aside aria-labelledby="attention-title">
              <SectionTitle id="attention-title">Needs attention</SectionTitle>
              <NeedsAttention projects={projects} />
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="mb-3 font-mono text-xs font-medium tracking-wider text-ink-2 uppercase">
      {children}
    </h2>
  );
}

const STAGE_LINKS = [
  { label: "Collect", page: "Messages", href: "/messages" },
  { label: "Refine", page: "Requirements", href: "/requirements" },
  { label: "Deliver", page: "Tasks", href: "/tasks" },
  { label: "Trace", page: "Traceability", href: "/traceability" },
];

// The selected project, large, with its lifecycle counts and a way into each stage
function ContinueCard({ project }: { project: Project }) {
  const [summary, setSummary] = useState<ProjectSummary | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    getProjectSummary(project.id)
      .then(setSummary)
      .catch(() => setSummary(null))
      .finally(() => setNow(Date.now()));
  }, [project.id]);

  const shown = summary?.project_id === project.id ? summary : null;

  return (
    <div className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <Link href={`/projects/${project.id}`} className="text-xl font-semibold text-ink hover:text-accent">
            {project.name}
          </Link>
          <p className="mt-1 line-clamp-2 text-sm text-ink-2">{project.description || "No description"}</p>
        </div>
        {shown && now !== null && (
          <span className="font-mono text-[11px] text-muted">Last activity {timeAgo(shown.last_activity, now)}</span>
        )}
      </div>
      <LifecycleCounts
        summary={shown}
        label={`Lifecycle of ${project.name}`}
        className="border-t border-line px-4 py-2.5 text-sm"
      />
      <div className="grid gap-px border-t border-line bg-line sm:grid-cols-4">
        {STAGE_LINKS.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            style={stageVars(stageForPath(s.href))}
            className="group flex flex-col bg-stage-tint px-4 py-3 transition hover:bg-panel"
          >
            <span className="font-mono text-[11px] font-semibold tracking-wider text-stage uppercase">{s.label}</span>
            <span className="text-sm font-medium text-ink group-hover:text-stage">{s.page} →</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

type AttentionItem = {
  key: string;
  project: Project;
  count: number;
  label: string;
  href: string;
  tone: BadgeTone;
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

// What needs a person across all projects. An item whose data could not be read is left out.
async function attentionFor(project: Project): Promise<AttentionItem[]> {
  const [findings, questions, board, requirements] = await Promise.allSettled([
    listFindings(project.id),
    listQuestions(project.id),
    listTasks(project.id, { needs_review: true }),
    listRequirements(project.id),
  ]);
  const items: AttentionItem[] = [];
  const add = (key: string, count: number, label: string, href: string, tone: BadgeTone) => {
    if (count > 0) items.push({ key: `${project.id}-${key}`, project, count, label, href, tone });
  };
  // Requirements that are still open; findings of rejected or merged ones need no work
  const open =
    requirements.status === "fulfilled"
      ? new Set(requirements.value.filter((r) => r.status !== "rejected" && r.status !== "merged").map((r) => r.id))
      : null;

  if (findings.status === "fulfilled") {
    const n = findings.value.filter(
      (f) => f.category === "conflict" && f.status !== "rejected" && (!open || open.has(f.requirement_id)),
    ).length;
    add("conflicts", n, plural(n, "possible conflict", "possible conflicts"), "/requirements", "danger");
  }
  if (questions.status === "fulfilled") {
    const n = questions.value.filter((q) => q.state === "shared").length;
    add(
      "questions",
      n,
      plural(n, "clarification question waiting for the client", "clarification questions waiting for the client"),
      "/clarifications",
      "warning",
    );
  }
  if (board.status === "fulfilled") {
    const n = board.value.groups.flatMap((g) => g.tasks).filter((t) => t.needs_review).length;
    add("tasks", n, plural(n, "task needs review", "tasks need review"), "/tasks", "warning");
  }
  if (requirements.status === "fulfilled") {
    const n = requirements.value.filter((r) => r.approval && r.test_case_count === 0).length;
    add(
      "untested",
      n,
      plural(n, "approved requirement without test cases", "approved requirements without test cases"),
      "/test-cases",
      "warning",
    );
  }
  return items;
}

function NeedsAttention({ projects }: { projects: Project[] }) {
  const [items, setItems] = useState<AttentionItem[] | null>(null);
  const ids = projects.map((p) => p.id).join(",");

  useEffect(() => {
    let stale = false;
    Promise.all(projects.map(attentionFor)).then((lists) => {
      if (!stale) setItems(lists.flat());
    });
    return () => {
      stale = true;
    };
    // Reload only when the set of projects changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  if (items === null) return <p className="text-sm text-muted">Checking your projects...</p>;
  if (items.length === 0) {
    return <p className={`${cardClass} px-4 py-3 text-sm text-ink-2`}>Nothing needs attention right now.</p>;
  }

  return (
    <ul className={`${cardClass} divide-y divide-line`}>
      {items.map((item) => (
        <li key={item.key}>
          <Link
            href={item.href}
            onClick={() => setSelectedProject(item.project.id)}
            className="block px-4 py-2.5 hover:bg-subtle"
          >
            <StatusDot tone={item.tone} className="text-sm! text-ink!">
              <span className="font-mono font-semibold">{item.count}</span> {item.label}
            </StatusDot>
            <span className="mt-0.5 block truncate pl-3 text-xs text-ink-2">{item.project.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
