// Shared frame for the login, sign-up, verification and password pages: background, product story on the left, form card on the right.

import Link from "next/link";
import { Badge } from "@/components/ui";
import { stageVars } from "@/lib/stages";

export default function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    // Account pages are outside the lifecycle: the neutral stage colours
    <main style={stageVars("neutral")} className="relative min-h-screen bg-canvas text-ink">
      <div className="relative mx-auto grid min-h-screen max-w-6xl items-center gap-12 px-4 py-12 sm:px-8 lg:grid-cols-2">
        {/* Left: product story */}
        <section className="hidden lg:block">
          <div className="flex items-center gap-3">
            <ShieldIcon size={26} />
            <span className="text-xl font-semibold">ReqGuard</span>
          </div>

          <h1 className="mt-10 text-4xl font-semibold leading-tight">
            Know what to verify{" "}
            <span className="text-accent">
              before you release.
            </span>
          </h1>
          <p className="mt-4 max-w-md text-ink-2">
            Link requirements, code and tests. Catch drift after every change, with evidence you can trace.
          </p>

          <ul className="mt-8 space-y-2.5 text-sm text-ink">
            {[
              "Tag-free traceability recovered from your repository",
              "Two-way drift detection between requirements and code",
              "Criterion-level test evidence, with test lines quoted",
            ].map((item) => (
              <li key={item} className="flex items-center gap-3">
                <span className="flex h-5 w-5 items-center justify-center text-ok">
                  <CheckIcon />
                </span>
                {item}
              </li>
            ))}
          </ul>

          {/* Example finding card */}
          <div className="mt-10 max-w-md rounded-md border border-line bg-panel p-4">
            <div className="flex items-center justify-between">
              <Badge tone="warning">Requirement drift</Badge>
              <span className="text-xs text-muted">rule-detected</span>
            </div>
            <div className="mt-3 space-y-1.5 font-mono text-[13px]">
              <p className="text-ink">
                <span className="text-accent">REQ-17</span> → reset_password()
              </p>
              <p className="text-ink">
                → test_reset_password() <span className="text-danger">not updated</span>
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-xs">
              <span className="text-ink-2">Potential test gap · review recommended</span>
              <Badge tone="danger">High</Badge>
            </div>
          </div>
        </section>

        {/* Right: form card */}
        <section className="flex justify-center lg:justify-end">
          <div className="w-full max-w-md rounded-md border border-line bg-panel p-8">
            <div className="mb-8 flex items-center gap-2 lg:hidden">
              <ShieldIcon size={24} />
              <span className="text-lg font-semibold">ReqGuard</span>
            </div>
            {children}
          </div>
        </section>
      </div>

      <p className="absolute inset-x-0 bottom-4 text-center text-xs text-muted">
        © 2026 ReqGuard · Capstone Project
      </p>
    </main>
  );
}

// Text input styled for the auth card; red border when there is an error.
export function authInputClass(hasError: boolean) {
  return `w-full rounded-md border bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted outline-none transition focus:border-stage focus:ring-2 focus:ring-stage/15 ${
    hasError ? "border-danger" : "border-line-strong"
  }`;
}

type AuthFieldProps = React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; error?: string };

// Labelled text input with its error message underneath.
export function AuthField({ id, label, error, ...input }: AuthFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`mt-1.5 ${authInputClass(!!error)}`}
        {...input}
      />
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

// Shown in place of a form once its step is finished.
export function SuccessPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="status">
      <span className="flex h-10 w-10 items-center justify-center rounded-md bg-ok-soft text-ok">
        <CheckIcon size={20} />
      </span>
      <h2 className="mt-5 text-xl font-semibold">{title}</h2>
      <div className="mt-2 text-sm text-ink-2">{children}</div>
    </div>
  );
}

// Full-width link styled like the submit button, for the next step after a success.
export function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="mt-6 flex w-full items-center justify-center rounded-md bg-stage px-4 py-2 text-sm font-medium text-on-accent transition hover:bg-stage-hover"
    >
      {children}
    </Link>
  );
}

export function FormError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2 text-sm text-danger">{message}</p>
  );
}

export function SubmitButton({ loading, label, loadingLabel }: { loading: boolean; label: string; loadingLabel: string }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="flex w-full items-center justify-center gap-2 rounded-md bg-stage px-4 py-2 text-sm font-medium text-on-accent transition hover:bg-stage-hover disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading && <Spinner />}
      {loading ? loadingLabel : label}
      {!loading && <span>→</span>}
    </button>
  );
}

// Only allow redirects to a path on this site. Blocks "//evil.com" and "https://...", and also "/\evil.com",
// because browsers read a backslash as a slash and drop tabs and line breaks.
export function safeNextPath(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !/[\\\s]/.test(next) ? next : "/home";
}

export function ShieldIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" fill="#1F4FD1" />
      <path d="m8.5 12 2.5 2.5 4.5-5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="m5 12 5 5 9-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
