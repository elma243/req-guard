// Change impact of one comparison (Step 11): changed files and functions, the modules that import them (affected
// components, through the import graph) and the requirements whose linked files changed or are affected.

import Link from "next/link";
import { IdTag, cardClass } from "@/components/ui";
import type { AnalysisRun } from "@/lib/api";
import { ChangeWord } from "./FindingCard";

const HEADING = "mb-2 font-mono text-[11px] font-medium tracking-wider text-ink-2 uppercase";
const LIST = `${cardClass} max-h-80 divide-y divide-line overflow-y-auto text-sm`;
const ROW = "flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5";

export default function ChangeImpact({ run }: { run: AnalysisRun }) {
  const impact = run.impact;
  const counts = impact.counts ?? {};
  const fileUrl = (path: string) => `${run.repo_url}/blob/${run.head_sha}/${path}`;

  if (!run.base_sha) {
    return <p className="text-sm text-ink-2">Nothing to compare yet: this is the first analysed commit.</p>;
  }
  if (impact.files.length === 0) {
    return <p className="text-sm text-ink-2">No file changed between these two commits.</p>;
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-2">
        <span className="font-mono text-ink">{counts.added ?? 0}</span> added,{" "}
        <span className="font-mono text-ink">{counts.modified ?? 0}</span> modified,{" "}
        <span className="font-mono text-ink">{counts.deleted ?? 0}</span> deleted,{" "}
        <span className="font-mono text-ink">{counts.renamed ?? 0}</span> renamed files;{" "}
        <span className="font-mono text-ink">{counts.functions ?? 0}</span> changed functions;{" "}
        <span className="font-mono text-ink">{counts.affected ?? 0}</span> affected components (up to {impact.depth}{" "}
        import step{impact.depth === 1 ? "" : "s"}).
      </p>

      {impact.requirements.length > 0 && (
        <section>
          <h3 className={HEADING}>Affected requirements</h3>
          <ul className="flex flex-wrap gap-2">
            {impact.requirements.map((r) => (
              <li key={r.id} className="inline-flex items-center gap-1.5 text-sm" title={r.paths.join(", ")}>
                <Link href="/traceability" className="hover:[&>span]:border-stage hover:[&>span]:text-stage">
                  <IdTag>{r.code}</IdTag>
                </Link>
                <span className="text-xs text-ink-2">{r.direct ? "linked file changed" : "linked file affected"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h3 className={HEADING}>Changed files</h3>
          <ul className={LIST}>
            {impact.files.map((f) => (
              <li key={`${f.path}-${f.change}`} className={ROW}>
                {f.change === "deleted" ? (
                  <span className="min-w-0 flex-1 break-all font-mono text-xs text-ink-2 line-through">{f.path}</span>
                ) : (
                  <a
                    href={fileUrl(f.path)}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 flex-1 break-all font-mono text-xs text-stage hover:underline"
                  >
                    {f.path}
                  </a>
                )}
                {f.old_path && <span className="text-xs text-muted">from {f.old_path}</span>}
                {impact.dependency_files.includes(f.path) && <span className="text-xs text-ink-2">dependencies</span>}
                <ChangeWord change={f.change} />
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className={HEADING}>Changed functions</h3>
          {impact.functions.length === 0 ? (
            <p className="text-sm text-ink-2">None (only non-Python files or module-level code changed).</p>
          ) : (
            <ul className={LIST}>
              {impact.functions.map((fn) => (
                <li key={`${fn.path}::${fn.qualname}-${fn.change}`} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="font-mono text-xs text-ink">{fn.qualname}()</span>{" "}
                    <span className="break-all font-mono text-[11px] text-muted">{fn.path}</span>
                    {fn.old_qualname && <span className="text-xs text-muted"> · was {fn.old_qualname}</span>}
                  </span>
                  {fn.kind === "test" && <span className="text-xs text-ink-2">test</span>}
                  <ChangeWord change={fn.change} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section>
        <h3 className={HEADING}>Affected components</h3>
        {impact.affected.length === 0 ? (
          <p className="text-sm text-ink-2">No other module imports the changed files.</p>
        ) : (
          <ul className={LIST}>
            {impact.affected.map((a) => (
              <li key={a.path} className={ROW}>
                <span className="font-mono text-xs text-ink">{a.module}</span>
                {a.kind === "test" && <span className="text-xs text-ink-2">test</span>}
                <span className="ml-auto text-xs text-muted">
                  {a.depth === 1 ? "imports" : `${a.depth} steps from`} <span className="font-mono">{a.depth === 1 ? a.via : a.source}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
