"use client";

// GitHub repository of the project (Step 10): connect it by "owner/repo", analyse it, and see what the last analysis
// found. The GitHub token stays in the backend; the card only shows whether it is set.

import { useEffect, useState } from "react";
import {
  ErrorBanner,
  IdTag,
  NoticeBanner,
  StatusDot,
  cardClass,
  dangerButton,
  errorText,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/ui";
import { analyzeRepo, connectRepo, disconnectRepo, getRepo, type AnalysisResult, type RepoState } from "@/lib/api";

export function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString();
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export function ResultSummary({ result }: { result: AnalysisResult }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-ink-2">
        {plural(result.new_commits, "new commit")}, {plural(result.pulls_updated, "pull request")} updated ·{" "}
        {plural(result.python_files, "Python file")}, {plural(result.test_functions, "test")} ·{" "}
        {plural(result.explicit_added, "ID link")} and {plural(result.suggested_added, "AI suggestion")} added
        {result.unchecked > 0 && ` (${result.unchecked} not checked by AI)`}
        {result.rate_limit_remaining !== null && (
          <span className="text-muted"> · {result.rate_limit_remaining} GitHub requests left this hour</span>
        )}
      </p>
      {result.notices.map((n) => (
        <NoticeBanner key={n} message={n} />
      ))}
    </div>
  );
}

// `header` lets a page put the Analyze button in its page header; without it the button stays in the card
export default function RepoCard({
  projectId,
  onAnalyzed,
  header,
}: {
  projectId: string;
  onAnalyzed?: () => void;
  header?: (actions: React.ReactNode) => React.ReactNode;
}) {
  const [state, setState] = useState<RepoState | null>(null);
  const [name, setName] = useState("");
  const [working, setWorking] = useState<"connect" | "analyze" | "disconnect" | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRepo(projectId)
      .then((s) => {
        if (cancelled) return;
        setState(s);
        setName(s.repo?.full_name ?? "");
      })
      .catch((err) => !cancelled && setError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  async function run(kind: "connect" | "analyze" | "disconnect", action: () => Promise<void>) {
    if (working) return;
    setWorking(kind);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setWorking(null);
    }
  }

  const connect = (e: React.FormEvent) => {
    e.preventDefault();
    void run("connect", async () => {
      const s = await connectRepo(projectId, name.trim());
      setState(s);
      setName(s.repo?.full_name ?? "");
      setResult(null);
    });
  };

  const analyze = () =>
    run("analyze", async () => {
      const r = await analyzeRepo(projectId);
      setResult(r);
      setState(await getRepo(projectId));
      onAnalyzed?.();
    });

  const disconnect = () => {
    if (!window.confirm("Disconnect the repository? Its analysis and all trace links are removed.")) return;
    void run("disconnect", async () => {
      await disconnectRepo(projectId);
      setState((s) => (s ? { ...s, repo: null } : s));
      setName("");
      setResult(null);
      onAnalyzed?.();
    });
  };

  if (!state) {
    return (
      <>
        {header?.(null)}
        {error ? <ErrorBanner message={error} /> : <p className="text-sm text-ink-2">Loading repository…</p>}
      </>
    );
  }
  const repo = state.repo;
  const shown = result ?? repo?.last_result ?? null;
  const busy = working !== null;

  const analyzeButton = repo && (
    <button type="button" onClick={() => void analyze()} disabled={busy} className={primaryButton}>
      {working === "analyze" ? "Analysing…" : "Analyze"}
    </button>
  );

  return (
    <>
      {header?.(analyzeButton)}
      <section className={cardClass}>
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2.5">
          <h2 className="text-sm font-semibold text-ink">GitHub repository</h2>
          <span title="GITHUB_TOKEN in backend/.env. The token never leaves the backend.">
            <StatusDot tone={state.token_configured ? "success" : "neutral"}>
              {state.token_configured ? "Token set" : "No token: public repos only, 60 requests/hour"}
            </StatusDot>
          </span>
        </header>
        <div className="space-y-3 p-4">
          {repo && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1">
                <a
                  href={repo.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-base font-semibold break-all text-stage hover:underline"
                >
                  {repo.full_name}
                </a>
                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-2">
                  <span>branch {repo.default_branch}</span>
                  {repo.private && <span>· private</span>}
                  <span className="text-muted">· last analysed {timeAgo(repo.last_analyzed_at)}</span>
                  {repo.head_sha && (
                    <>
                      <span className="text-muted">·</span>
                      <IdTag>{repo.head_sha.slice(0, 7)}</IdTag>
                    </>
                  )}
                </p>
              </div>
              {!header && analyzeButton}
              <button type="button" onClick={disconnect} disabled={busy} className={`${dangerButton} py-1 text-xs`}>
                {working === "disconnect" ? "Removing…" : "Disconnect"}
              </button>
            </div>
          )}
          <form onSubmit={connect} className="flex flex-wrap gap-2">
            <input
              aria-label="Repository (owner/repo)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="owner/repo or https://github.com/owner/repo"
              maxLength={300}
              className={`${inputClass} min-w-64 flex-1`}
            />
            <button type="submit" disabled={busy || !name.trim()} className={secondaryButton}>
              {working === "connect" ? "Checking…" : repo ? "Change" : "Connect"}
            </button>
          </form>
          {working === "analyze" && (
            <p className="text-xs text-ink-2">
              Reading new commits, pull requests and the code, then finding trace links. This can take a minute.
            </p>
          )}
          <ErrorBanner message={error} />
          {shown && <ResultSummary result={shown} />}
        </div>
      </section>
    </>
  );
}
