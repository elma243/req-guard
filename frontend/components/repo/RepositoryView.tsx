"use client";

// Repository page (Step 10): the repo card plus what the last analysis stored. Read only; links open on GitHub.

import { useEffect, useState } from "react";
import { ApiError, getRepoSnapshot, type RepoSnapshot } from "@/lib/api";
import { ErrorBanner, IdTag, StatusDot, cardClass, errorText, type BadgeTone } from "@/components/ui";
import RepoCard, { timeAgo } from "./RepoCard";

const LINK = "text-stage hover:underline";
const LIST = `${cardClass} divide-y divide-line text-sm`;
const HEADING = "mb-2 font-mono text-[11px] font-medium tracking-wider text-ink-2 uppercase";

function pullTone(merged: boolean, state: string): BadgeTone {
  if (merged) return "stage";
  return state === "open" ? "success" : "neutral";
}

export default function RepositoryView({
  projectId,
  header,
}: {
  projectId: string;
  header?: (actions: React.ReactNode) => React.ReactNode;
}) {
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ data?: RepoSnapshot | null; error?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRepoSnapshot(projectId)
      .then((data) => !cancelled && setResult({ data }))
      .catch((err) => {
        if (cancelled) return;
        // 409: no repository connected yet; the card above says what to do
        setResult(err instanceof ApiError && err.status === 409 ? { data: null } : { error: errorText(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, reload]);

  const snapshot = result?.data;
  return (
    <>
      {/* Renders the page header (with Analyze) and the card; the header keeps its own margins */}
      <RepoCard projectId={projectId} onAnalyzed={() => setReload((n) => n + 1)} header={header} />
      <div className="mt-6 space-y-6 empty:hidden">
        {result?.error && <ErrorBanner message={`Could not load the analysis: ${result.error}`} />}
        {snapshot && !snapshot.commit_sha && (
          <p className="text-sm text-ink-2">Not analysed yet. Press Analyze above.</p>
        )}
        {snapshot?.commit_sha && (
          <>
            <p className="text-sm leading-relaxed text-ink-2">
              At commit <IdTag>{snapshot.commit_sha.slice(0, 7)}</IdTag>: {snapshot.file_count} files,{" "}
              {snapshot.python_files} Python files, {snapshot.test_functions} tests.
              {snapshot.truncated &&
                " Some files were skipped (installed packages, build folders or very large files)."}
            </p>
            <div className="grid gap-6 lg:grid-cols-2">
              <section>
                <h2 className={HEADING}>Python files</h2>
                <ul className={`${LIST} max-h-96 overflow-y-auto`}>
                  {snapshot.python.map((f) => (
                    <li key={f.path} className="flex items-center gap-2 px-3 py-1.5 hover:bg-subtle/60">
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noreferrer"
                        className={`${LINK} min-w-0 flex-1 break-all font-mono text-xs`}
                      >
                        {f.path}
                      </a>
                      {f.kind === "test" && (
                        <span className="shrink-0 text-xs text-muted">
                          {f.tests} test{f.tests === 1 ? "" : "s"}
                        </span>
                      )}
                      {f.parse_error && (
                        <span className="shrink-0" title={f.parse_error}>
                          <StatusDot tone="warning">could not parse</StatusDot>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h2 className={HEADING}>Pull requests</h2>
                {snapshot.pulls.length === 0 ? (
                  <p className="text-sm text-ink-2">None.</p>
                ) : (
                  <ul className={LIST}>
                    {snapshot.pulls.map((p) => (
                      <li key={p.number} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
                        <a href={p.url} target="_blank" rel="noreferrer" className="hover:underline">
                          <IdTag className="text-stage">#{p.number}</IdTag>
                        </a>
                        <span className="min-w-0 flex-1 text-ink">{p.title}</span>
                        <StatusDot tone={pullTone(p.merged, p.state)}>{p.merged ? "merged" : p.state}</StatusDot>
                        <span className="font-mono text-xs text-muted">{p.head_ref}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
            <section>
              <h2 className={HEADING}>Recent commits</h2>
              <ul className={LIST}>
                {snapshot.commits.map((c) => (
                  <li key={c.sha} className="px-3 py-2">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <a href={c.url} target="_blank" rel="noreferrer" className="hover:underline">
                        <IdTag className="text-stage">{c.sha.slice(0, 7)}</IdTag>
                      </a>
                      <span className="text-ink">{c.title}</span>
                      <span className="text-xs text-muted">
                        {c.author} · {timeAgo(c.committed_at)}
                      </span>
                    </div>
                    <p className="mt-0.5 break-all font-mono text-[11px] text-ink-2">
                      {c.files_fetched ? c.files.join(", ") || "No files" : "Changed files not read yet"}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </>
  );
}
