"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ShieldIcon } from "@/components/AuthShell";
import { getHealth, getMe, listProjects, logout, type Project, type User } from "@/lib/api";
import { useUnseenAnswers } from "@/lib/newAnswers";
import { useUnseenMessages } from "@/lib/newMessages";
import { readSelected, setSelectedProject, useSelectedProject } from "@/lib/selectedProject";
import { stageForPath, stageVars } from "@/lib/stages";

// Navigation follows the requirement lifecycle: collect → refine → deliver → trace
const GROUPS = [
  {
    label: "Collect",
    links: [
      { href: "/sources", label: "Sources" },
      { href: "/messages", label: "Messages" },
    ],
  },
  {
    label: "Refine",
    links: [
      { href: "/requirements", label: "Requirements" },
      { href: "/clarifications", label: "Clarifications" },
      { href: "/test-cases", label: "Test Cases" },
    ],
  },
  { label: "Deliver", links: [{ href: "/tasks", label: "Tasks" }] },
  {
    label: "Trace",
    links: [
      { href: "/repository", label: "Repository" },
      { href: "/traceability", label: "Traceability" },
      { href: "/analysis", label: "Analysis" },
      { href: "/reports", label: "Reports" },
    ],
  },
];

export default function TopBar() {
  const pathname = usePathname();
  const projectId = useSelectedProject();
  const unseen = useUnseenMessages(projectId);
  // Cleared per requirement when its answers are opened, so shown on the page itself too
  const newAnswers = useUnseenAnswers(projectId);

  return (
    <header className="border-b border-line bg-panel text-ink">
      <div className="flex min-h-14 items-stretch gap-6 px-4 sm:px-6">
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/home" className="flex items-center gap-2">
            <ShieldIcon size={20} />
            <span className="text-base font-semibold">ReqGuard</span>
          </Link>
          <span aria-hidden="true" className="text-line-strong">
            /
          </span>
          <ProjectPicker />
        </div>

        {/* mx-auto on the inner row centres it without clipping the start when it scrolls on narrow screens */}
        <nav aria-label="Main" className="flex min-w-0 flex-1 overflow-x-auto">
          <div className="mx-auto flex items-stretch">
            {GROUPS.map((group, gi) => (
              // Each group shows its lifecycle stage colours (lib/stages.ts)
              <div
                key={group.label}
                className="flex items-stretch"
                style={stageVars(stageForPath(group.links[0].href))}
              >
                {gi > 0 && (
                  <span aria-hidden="true" className="flex items-end px-2 pb-2 text-xs text-line-strong">
                    →
                  </span>
                )}
                <div className="flex flex-col justify-end">
                  <span className="px-2 pt-1.5 text-[10px] font-semibold tracking-[0.12em] text-stage uppercase">
                    {group.label}
                  </span>
                  <div className="flex">
                    {group.links.map((link) => {
                      const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
                      const badge =
                        link.href === "/messages" && !active
                          ? unseen
                          : link.href === "/clarifications"
                            ? newAnswers
                            : 0;
                      const badgeLabel = link.href === "/messages" ? "new messages" : "new client answers";
                      return (
                        <Link
                          key={link.href}
                          href={link.href}
                          aria-current={active ? "page" : undefined}
                          className={`flex items-center gap-1 rounded-t-sm border-b-2 px-2 pt-0.5 pb-2 text-sm whitespace-nowrap text-stage ${
                            active
                              ? "border-stage bg-stage-tint font-semibold"
                              : "border-transparent hover:border-stage/40 hover:bg-stage-tint/60"
                          }`}
                        >
                          {link.label}
                          {badge > 0 && (
                            <span
                              className="font-mono text-xs font-semibold text-stage"
                              title={link.href === "/messages" ? "New messages from auto-sync" : "New client answers"}
                            >
                              {badge > 99 ? "99+" : badge}
                              <span className="sr-only"> {badgeLabel}</span>
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </nav>

        <div className="flex shrink-0 items-center gap-3">
          <BackendStatus />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

// Chooses the project that Sources, Messages and the other pages work on.
// Reloads the list on every navigation so new or deleted projects show up.
function ProjectPicker() {
  const pathname = usePathname();
  const selected = useSelectedProject();
  const [projects, setProjects] = useState<Project[] | null>(null);

  useEffect(() => {
    listProjects()
      .then((list) => {
        setProjects(list);
        // Keep the selection valid: drop deleted/foreign projects, pick the first one if none
        const current = readSelected();
        if (!list.some((p) => String(p.id) === current)) setSelectedProject(list[0]?.id ?? null);
      })
      .catch(() => setProjects([]));
  }, [pathname]);

  if (projects === null) return <div className="h-7 w-40" />;

  if (projects.length === 0) {
    return (
      <Link href="/projects" className="text-xs text-accent hover:underline">
        Create a project to get started →
      </Link>
    );
  }

  return (
    <>
      <label htmlFor="project-picker" className="sr-only">
        Project
      </label>
      <select
        id="project-picker"
        value={selected ?? ""}
        onChange={(e) => setSelectedProject(e.target.value)}
        className="max-w-48 truncate rounded-md border border-transparent bg-transparent py-1 pr-6 pl-1.5 text-sm font-medium text-ink outline-none hover:border-line focus:border-accent focus:ring-2 focus:ring-accent/15"
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </>
  );
}

// Logged-in user's name; opens a small menu with the email and Log out.
function UserMenu() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getMe()
      .then(setUser)
      .catch(() => setUser(null));
  }, []);

  // Close on a click outside or Esc
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function handleLogout() {
    await logout().catch(() => undefined);
    setSelectedProject(null);
    router.replace("/login");
    router.refresh();
  }

  const initials = (user?.name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        className="flex items-center gap-2 rounded-md border border-transparent px-1.5 py-1 text-sm text-ink hover:border-line"
      >
        <span
          aria-hidden="true"
          className="flex h-6 w-6 items-center justify-center rounded-sm bg-subtle font-mono text-[11px] font-medium text-ink-2"
        >
          {initials || "·"}
        </span>
        <span className="hidden max-w-32 truncate md:inline">{user?.name ?? ""}</span>
        <span aria-hidden="true" className="text-[10px] text-muted">
          ▾
        </span>
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-60 rounded-md border border-line bg-panel shadow-lg">
          {user && (
            <div className="min-w-0 border-b border-line px-3 py-2.5">
              <p className="truncate text-sm font-medium text-ink">{user.name}</p>
              <p className="truncate font-mono text-xs text-muted">{user.email}</p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="block w-full px-3 py-2 text-left text-sm text-ink-2 hover:bg-subtle hover:text-ink"
          >
            Log out
          </button>
        </div>
      )}
    </div>
  );
}

// Shows whether the backend /health endpoint answers (checks lib/api.ts works).
function BackendStatus() {
  const [state, setState] = useState<"checking" | "online" | "offline">("checking");

  useEffect(() => {
    getHealth()
      .then(() => setState("online"))
      .catch(() => setState("offline"));
  }, []);

  const color = { checking: "bg-muted", online: "bg-ok", offline: "bg-danger" }[state];

  return (
    <span className="flex items-center gap-1.5 text-xs text-muted" title={`Backend ${state}`}>
      <span className={`h-2 w-2 rounded-full ${color}`} />
      <span className="sr-only lg:not-sr-only">Backend {state}</span>
    </span>
  );
}
