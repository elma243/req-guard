"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import ConnectorCards from "@/components/ConnectorCards";
import NoProjectSelected from "@/components/NoProjectSelected";
import { sourceLabel } from "@/components/SourceBadge";
import { ErrorBanner, PageHeader, errorText, inputClass } from "@/components/ui";
import {
  UPLOAD_ACCEPT,
  VOICE_LANGUAGES,
  deleteSource,
  getProject,
  listSources,
  updateProject,
  uploadFiles,
  type Project,
  type Source,
  type UploadResult,
  type VoiceLanguage,
} from "@/lib/api";
import { useSelectedProject } from "@/lib/selectedProject";

const MAX_FILES = 10;
// Reload the source list this often, so auto-sync results and times stay current
const REFRESH_MS = 30_000;

export default function SourcesPage() {
  const projectId = useSelectedProject();

  return (
    <div>
      <PageHeader
        crumbs={["Project", "Collect", "Sources"]}
        title="Sources"
        description="Connect Jira, Slack, Gmail, Telegram or Discord, or upload chat exports, emails, meeting notes and voice notes."
      />
      {/* useSearchParams needs a Suspense boundary */}
      <Suspense fallback={null}>
        <GmailResultBanner />
      </Suspense>
      {projectId ? <ProjectSources key={projectId} projectId={projectId} /> : <NoProjectSelected />}
    </div>
  );
}

// Shown after Google sends the browser back from the Gmail consent page (?gmail=connected|denied|error)
const GMAIL_RESULTS: Record<string, { text: string; style: string }> = {
  connected: {
    text: "Google account connected. You can sync the Gmail source now.",
    style: "border-ok/25 bg-ok-soft text-ok",
  },
  denied: {
    text: "Google access was not granted, so the Gmail source cannot sync yet.",
    style: "border-warn/25 bg-warn-soft text-warn",
  },
  error: {
    text: "Could not connect the Google account. See the Gmail card for details and try again.",
    style: "border-danger/25 bg-danger-soft text-danger",
  },
};

function GmailResultBanner() {
  const result = GMAIL_RESULTS[useSearchParams().get("gmail") ?? ""];
  if (!result) return null;
  return <p className={`mb-4 rounded-md border px-3 py-2 text-sm ${result.style}`}>{result.text}</p>;
}

function ProjectSources({ projectId }: { projectId: string }) {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [result, setResult] = useState<UploadResult | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function loadSources() {
    return listSources(projectId)
      .then(setSources)
      .catch((err) => setLoadError(errorText(err)));
  }

  useEffect(() => {
    loadSources();
    const timer = window.setInterval(loadSources, REFRESH_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per project (component is keyed by it)
  }, []);

  async function handleDelete(source: Source) {
    const count = source.message_count === 1 ? "1 message" : `${source.message_count} messages`;
    const ok = confirm(
      `Delete "${source.display_name}"?\n\nThis will permanently delete ${count}. This cannot be undone.`,
    );
    if (!ok) return;
    setDeletingId(source.id);
    setLoadError("");
    try {
      await deleteSource(projectId, source.id);
      setSources((list) => list?.filter((s) => s.id !== source.id) ?? null);
    } catch (err) {
      setLoadError(errorText(err));
    } finally {
      setDeletingId(null);
    }
  }

  async function handleFiles(fileList: FileList | null) {
    const files = Array.from(fileList ?? []);
    if (files.length === 0 || uploading) return;
    if (files.length > MAX_FILES) {
      setUploadError(`Upload at most ${MAX_FILES} files at once.`);
      return;
    }
    setUploading(true);
    setUploadError("");
    setResult(null);
    try {
      setResult(await uploadFiles(projectId, files));
      await loadSources();
    } catch (err) {
      setUploadError(errorText(err));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <>
      <h2 className="font-mono text-xs font-medium tracking-wider text-ink-2 uppercase">Connect an API</h2>
      <ProjectSettings projectId={projectId} />
      <div className="mt-3">
        <ConnectorCards projectId={projectId} sources={sources} onChange={loadSources} />
      </div>

      <h2 className="mt-10 font-mono text-xs font-medium tracking-wider text-ink-2 uppercase">Upload files</h2>
      <label
        htmlFor="upload-input"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed px-6 py-10 text-center transition ${
          dragging
            ? "border-stage bg-stage-tint"
            : "border-line-strong bg-panel hover:border-stage/50 hover:bg-stage-tint/40"
        } ${uploading ? "pointer-events-none opacity-60" : ""}`}
      >
        <UploadIcon />
        <p className="mt-3 text-sm font-semibold text-ink">
          {uploading ? "Importing..." : "Drop files here, or click to choose"}
        </p>
        <p className="mt-1.5 max-w-xl text-xs text-ink-2">
          WhatsApp &ldquo;Export chat&rdquo; .txt, or the .zip exported &ldquo;with media&rdquo; for voice notes ·
          Messenger message_1.json, or the export folder as .zip · .eml emails · .txt/.md meeting notes · voice notes
          (.mp3, .m4a, .ogg/.opus, .wav, .webm).
        </p>
        <p className="mt-1 max-w-xl text-xs text-muted">
          Up to {MAX_FILES} files: 10 MB each, voice notes 25 MB, ZIPs 100 MB. Messages that were already imported are
          skipped.
        </p>
        <input
          ref={inputRef}
          id="upload-input"
          type="file"
          multiple
          accept={UPLOAD_ACCEPT}
          className="sr-only"
          onChange={(e) => handleFiles(e.target.files)}
        />
      </label>

      <div className="mt-3">
        <ErrorBanner message={uploadError} />
      </div>
      {result && <UploadResultCard result={result} />}

      <h2 className="mt-10 font-mono text-xs font-medium tracking-wider text-ink-2 uppercase">All sources</h2>
      <ErrorBanner message={loadError} />
      <div className="mt-3 overflow-x-auto rounded-md border border-line bg-panel">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-subtle font-mono text-[11px] tracking-wider text-ink-2 uppercase">
            <tr>
              <th className="px-3 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Type</th>
              <th className="px-3 py-2 text-right font-medium">Messages</th>
              <th className="px-3 py-2 font-medium">Last import / sync</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sources === null && !loadError && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-2">
                  Loading...
                </td>
              </tr>
            )}
            {sources?.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-2">
                  No sources yet.
                </td>
              </tr>
            )}
            {sources?.map((s) => (
              <tr key={s.id} className="hover:bg-subtle/50">
                <td className="px-3 py-2.5 font-medium text-ink">{s.display_name}</td>
                <td className="px-3 py-2.5">
                  <span className="font-mono text-[11px] font-semibold tracking-wider text-stage uppercase">
                    {sourceLabel(s.type)}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-ink tabular-nums">{s.message_count}</td>
                <td className="px-3 py-2.5 text-xs text-muted">
                  {s.last_synced_at ? new Date(s.last_synced_at).toLocaleString() : "—"}
                </td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                  <Link
                    href={`/messages?source=${encodeURIComponent(s.type)}`}
                    className="text-xs font-medium text-stage hover:underline"
                  >
                    View messages
                  </Link>
                  <button
                    onClick={() => handleDelete(s)}
                    disabled={deletingId !== null}
                    className="ml-3 rounded-md px-1.5 py-0.5 text-xs font-medium text-danger hover:bg-danger-soft disabled:opacity-50"
                  >
                    {deletingId === s.id ? "Deleting..." : "Delete"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// Project settings: auto-extract (requirements from auto-synced messages and new transcripts right away) and the
// language of voice notes
function ProjectSettings({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getProject(projectId)
      .then(setProject)
      .catch((err) => setError(errorText(err)));
  }, [projectId]);

  async function save(change: { auto_extract?: boolean; voice_language?: VoiceLanguage }) {
    setSaving(true);
    setError("");
    try {
      setProject(await updateProject(projectId, change));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-start gap-x-8 gap-y-3 rounded-md border border-line bg-panel p-3">
      <div>
        <label className="inline-flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={project?.auto_extract ?? false}
            disabled={project === null || saving}
            onChange={(e) => save({ auto_extract: e.target.checked })}
            className="accent-stage"
          />
          Auto-extract: find requirements in new auto-synced messages and voice notes right away
        </label>
        <p className="mt-0.5 text-xs text-ink-2">
          The AI suggestions still wait for your review on the Requirements page.
        </p>
      </div>
      <div>
        <label className="inline-flex items-center gap-2 text-sm text-ink" htmlFor="voice-language">
          <span aria-hidden>🎤</span> Voice language
          <select
            id="voice-language"
            value={project?.voice_language ?? "auto"}
            disabled={project === null || saving}
            onChange={(e) => save({ voice_language: e.target.value as VoiceLanguage })}
            className={`${inputClass} w-auto py-1`}
          >
            {VOICE_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <p className="mt-0.5 text-xs text-ink-2">Auto detects the language of each voice note.</p>
      </div>
      {error && <p className="w-full text-xs text-danger">{error}</p>}
    </div>
  );
}

function UploadResultCard({ result }: { result: UploadResult }) {
  return (
    <div className="mt-3 rounded-md border border-line border-l-[3px] border-l-stage bg-panel p-4">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <Stat label="imported" value={result.imported} className="text-ok" />
        <Stat label="duplicates" value={result.duplicates} className="text-warn" />
        <Stat label="skipped" value={result.skipped} className="text-ink" />
        {result.voice_queued + result.voice_skipped > 0 && (
          <Stat label="voice notes queued" value={result.voice_queued} className="text-stage" />
        )}
        {result.imported > 0 && (
          <Link href="/messages" className="ml-auto text-sm font-medium text-stage hover:underline">
            View messages →
          </Link>
        )}
      </div>
      <ul className="mt-3 divide-y divide-line border-t border-line text-sm">
        {result.files.map((f, i) => (
          <li key={`${f.filename}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="font-mono text-xs font-medium text-ink">{f.filename}</span>
            {f.type && (
              <span className="font-mono text-[11px] tracking-wider text-stage uppercase">{sourceLabel(f.type)}</span>
            )}
            {f.error ? (
              <span className="text-danger">{f.error}</span>
            ) : (
              <span className="ml-auto text-xs text-ink-2 tabular-nums">
                {f.imported} imported · {f.duplicates} duplicates · {f.skipped} skipped
                {f.voice_queued > 0 && ` · 🎤 ${f.voice_queued} to transcribe`}
                {f.voice_skipped > 0 && ` · ${f.voice_skipped} voice notes cannot be transcribed`}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">
        Skipped = system lines, media placeholders, headings and other lines that are not client messages.
        {result.voice_queued + result.voice_skipped > 0 &&
          " Voice notes are transcribed in the background; their transcripts appear on the Messages page."}
      </p>
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: number; className: string }) {
  return (
    <p className="text-sm text-ink-2">
      <span className={`font-mono text-2xl font-semibold tabular-nums ${className}`}>{value}</span> {label}
    </p>
  );
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="h-8 w-8 text-stage">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 7.5 12 3m0 0L7.5 7.5M12 3v13.5"
      />
    </svg>
  );
}
