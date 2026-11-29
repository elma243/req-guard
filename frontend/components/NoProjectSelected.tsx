import Link from "next/link";

// Shown on project-scoped pages when no project is chosen in the project switcher of the top bar.
export default function NoProjectSelected() {
  return (
    <div className="rounded-md border border-dashed border-line-strong bg-panel px-4 py-3.5 text-sm text-ink-2">
      Choose a project in the project switcher at the top, or{" "}
      <Link href="/projects" className="font-medium text-stage hover:underline">
        create one
      </Link>{" "}
      first.
    </div>
  );
}
