// Public landing page. Logged-in users never see it: proxy.ts sends them from "/" to /home.
// Every visual is built from the app's own components (IdTag, StatusDot, QuoteBlock) and inline SVG.

import Link from "next/link";
import { ShieldIcon } from "@/components/AuthShell";
import { IdTag, QuoteBlock, StatusDot, cardClass, primaryButton, secondaryButton } from "@/components/ui";
import { COURSE, TEAM_MEMBERS } from "@/lib/site";
import { stageVars, type Stage } from "@/lib/stages";

const CLIENT_LINE = "login ta taratari hote hobe, OTP o lagbe";

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-panel">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <ShieldIcon size={22} />
            <span className="text-base font-semibold">ReqGuard</span>
          </Link>
          <nav className="ml-auto flex items-center gap-1 sm:gap-2">
            <Link href="/login" className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink">
              Log in
            </Link>
            <Link href="/register" className={primaryButton}>
              Create account
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <Hero />
        <StatsBand />
        <Lifecycle />
        <Journey />
        <Why />
        <CallToAction />
      </main>

      <footer className="border-t border-line bg-panel">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-5 text-sm text-ink-2 sm:px-6">
          <span className="flex items-center gap-2 font-semibold text-ink">
            <ShieldIcon size={16} />
            ReqGuard
          </span>
          <span>{COURSE}</span>
          {TEAM_MEMBERS.length > 0 && <span>Team: {TEAM_MEMBERS.join(", ")}</span>}
        </div>
      </footer>
    </div>
  );
}

function Eyebrow({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <h2 id={id} className="font-mono text-xs font-medium tracking-wider text-ink-2 uppercase">
      {children}
    </h2>
  );
}

// ---------- Hero ----------

function Hero() {
  return (
    <section className="paper border-b border-line">
      <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1fr_minmax(0,460px)]">
        <div>
          <p className="font-mono text-xs tracking-wider text-ink-2 uppercase">Requirements engineering workbench</p>
          <h1 className="mt-3 text-4xl leading-tight font-semibold sm:text-5xl">
            ReqGuard: from client chat to traced, tested code.
          </h1>
          <p className="mt-4 max-w-xl text-lg text-ink-2">
            Turn client messages into validated requirements, test cases and tasks, then trace each one to the code and
            tests in your repository.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/register" className={`${primaryButton} px-4! py-2!`}>
              Get started
            </Link>
            <Link href="/login" className={`${secondaryButton} px-4! py-2!`}>
              Log in
            </Link>
          </div>
        </div>

        <FlowCard />
      </div>
    </section>
  );
}

function Connector({ label, delay }: { label: string; delay: string }) {
  return (
    <div
      aria-hidden="true"
      className="rise-in flex items-center gap-2 py-1.5 pl-6"
      style={{ "--rise-delay": delay } as React.CSSProperties}
    >
      <svg width="12" height="22" viewBox="0 0 12 22" fill="none" className="text-line-strong">
        <path d="M6 0v19M1.5 14.5 6 19l4.5-4.5" stroke="currentColor" strokeWidth="1.5" />
      </svg>
      <span className="font-mono text-[11px] text-ink-2">{label}</span>
    </div>
  );
}

// A message, the requirement extracted from it, and its trace: built from the app's real pieces
function FlowCard() {
  return (
    <figure aria-label="Example: a client message becomes a requirement traced to code and tests" className="w-full">
      {/* Client message */}
      <div
        className={`${cardClass} rise-in border-t-[3px] border-t-stage p-3 shadow-sm`}
        style={{ ...stageVars("collect"), "--rise-delay": "0.1s" } as React.CSSProperties}
      >
        <div className="flex items-center justify-between text-xs">
          <span className="font-mono text-stage">telegram · Acme client group</span>
          <span className="font-mono text-ink-2">10:42</span>
        </div>
        <div className="mt-2 flex items-end gap-2">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-stage-tint font-mono text-[11px] font-semibold text-stage"
          >
            K
          </span>
          <div className="rounded-md rounded-bl-none bg-stage-tint px-3 py-2">
            <p className="text-xs font-medium text-stage">Karim</p>
            <p className="text-sm text-ink">{CLIENT_LINE}</p>
          </div>
        </div>
      </div>

      <Connector label="extracted · rule-checked" delay="0.45s" />

      {/* Extracted requirement */}
      <div
        className={`${cardClass} rise-in border-t-[3px] border-t-stage p-3 shadow-sm`}
        style={{ ...stageVars("refine"), "--rise-delay": "0.6s" } as React.CSSProperties}
      >
        <div className="flex flex-wrap items-center gap-2">
          <IdTag>REQ-017</IdTag>
          <span className="text-xs text-ink-2">Functional</span>
          <span className="ml-auto flex items-center gap-1.5 text-xs text-ink-2">
            Quality
            <span className="font-mono font-semibold text-ink">82</span>
            <span aria-hidden="true" className="h-1.5 w-14 overflow-hidden rounded-sm bg-subtle">
              <span className="block h-full w-[82%] bg-stage" />
            </span>
          </span>
        </div>
        <p className="mt-2 text-sm text-ink">
          The system shall let users log in quickly and verify them with a one-time password (OTP).
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusDot tone="warning">
            vague word: <span className="font-mono">taratari</span>
          </StatusDot>
          <span className="text-xs text-ink-2">source sentence kept</span>
        </div>
      </div>

      <Connector label="linked · confirmed" delay="0.95s" />

      {/* Trace row */}
      <div
        className={`${cardClass} rise-in border-t-[3px] border-t-stage p-3 shadow-sm`}
        style={{ ...stageVars("trace"), "--rise-delay": "1.1s" } as React.CSSProperties}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm">
          <IdTag>REQ-017</IdTag>
          <span aria-hidden="true" className="text-ink-2">
            →
          </span>
          <span className="text-xs text-ink-2">commit</span>
          <IdTag>50b0a21</IdTag>
          <span aria-hidden="true" className="text-ink-2">
            →
          </span>
          <span className="font-mono text-xs text-ink">test_reset_password.py</span>
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
          <StatusDot tone="success">Code + tests</StatusDot>
          <span className="font-mono text-[11px] text-stage">trace</span>
        </div>
      </div>
    </figure>
  );
}

// ---------- Stats ----------

const STATS: { stage: Stage; value: string; label: string }[] = [
  { stage: "collect", value: "10", label: "message sources" },
  { stage: "refine", value: "Bangla + English", label: "voice notes transcribed" },
  { stage: "deliver", value: "1200+", label: "automated tests" },
  { stage: "trace", value: "REQ → code → test", label: "traceability" },
];

function StatsBand() {
  return (
    <section aria-label="ReqGuard in numbers" className="border-b border-line bg-panel">
      <dl className="mx-auto grid w-full max-w-6xl grid-cols-2 lg:grid-cols-4">
        {STATS.map((s) => (
          <div
            key={s.label}
            style={stageVars(s.stage)}
            className="flex flex-col border-b border-l-[3px] border-line border-l-stage bg-stage-tint px-4 py-4 sm:px-6 lg:border-b-0"
          >
            <dt className="order-2 text-sm text-ink-2">{s.label}</dt>
            <dd className="font-mono text-lg font-semibold text-stage sm:text-xl">{s.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ---------- Lifecycle ----------

const LIFECYCLE: { stage: Stage; label: string; title: string; points: string[]; icon: React.ReactNode }[] = [
  {
    stage: "collect",
    label: "Collect",
    title: "Every client message in one place",
    points: [
      "Import from Telegram, Gmail, Slack, Discord and Jira, or upload WhatsApp and Messenger exports",
      "Voice notes are transcribed, in Bangla or English",
    ],
    icon: <path d="M3 13h5l1.5 2.5h5L16 13h5M3 13l2.5-8h13L21 13v6H3v-6Z" />,
  },
  {
    stage: "refine",
    label: "Refine",
    title: "Requirements you can check",
    points: [
      "Extracted with the client's exact sentence as the source",
      "Validation flags vague wording, missing information, duplicates and possible conflicts",
      "Clarification questions, acceptance criteria and test cases",
    ],
    icon: <path d="M10 6h10M10 12h10M10 18h10M3.5 6l1.5 1.5L8 4.5M3.5 12l1.5 1.5L8 10.5M3.5 18l1.5 1.5L8 16.5" />,
  },
  {
    stage: "deliver",
    label: "Deliver",
    title: "From approval to tasks",
    points: [
      "Approved requirements grouped into tasks by module",
      "Suggested assignees by skill and workload",
      "Push tasks to Jira",
    ],
    icon: <path d="M4 4h4.5v16H4V4Zm5.75 0h4.5v11h-4.5V4ZM15.5 4H20v7h-4.5V4Z" />,
  },
  {
    stage: "trace",
    label: "Trace",
    title: "Linked to code and tests",
    points: [
      "Requirement → code → test links from your GitHub repository",
      "AI suggests links; people confirm them",
      "Coverage per acceptance criterion",
    ],
    icon: <path d="M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm12-6a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 0a9 9 0 0 1-9 9" />,
  },
];

function Lifecycle() {
  return (
    <section aria-labelledby="lifecycle-title" className="paper border-b border-line">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <Eyebrow id="lifecycle-title">The lifecycle</Eyebrow>
        <p className="mt-2 max-w-2xl text-2xl font-semibold">Four stages, one thread from chat to code.</p>
        <ol className="relative mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {/* The line that connects the stages (wide screens) */}
          <span aria-hidden="true" className="absolute inset-x-6 top-[30px] hidden h-px bg-line-strong lg:block" />
          {LIFECYCLE.map((step, i) => (
            <li
              key={step.stage}
              style={stageVars(step.stage)}
              className="relative flex flex-col rounded-md border border-line bg-panel transition duration-200 hover:-translate-y-1 hover:border-stage/40 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0"
            >
              <div className="flex items-center gap-3 rounded-t-md border-b border-line bg-stage-tint px-4 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-stage/30 bg-panel text-stage">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    {step.icon}
                  </svg>
                </span>
                <div>
                  <p className="font-mono text-[11px] font-semibold tracking-wider text-stage uppercase">
                    {String(i + 1).padStart(2, "0")} · {step.label}
                  </p>
                  <h3 className="font-semibold text-ink">{step.title}</h3>
                </div>
              </div>
              <ul className="space-y-2 px-4 py-3 text-sm text-ink-2">
                {step.points.map((point) => (
                  <li key={point} className="flex gap-2">
                    <span aria-hidden="true" className="mt-2 h-1 w-1 shrink-0 bg-stage" />
                    {point}
                  </li>
                ))}
              </ul>
              {i < LIFECYCLE.length - 1 && (
                <span
                  aria-hidden="true"
                  className="absolute top-[18px] -right-[22px] z-10 hidden h-6 w-6 items-center justify-center rounded-md border border-line-strong bg-panel text-xs text-ink-2 lg:flex"
                >
                  →
                </span>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ---------- How a requirement moves ----------

const JOURNEY: { stage: Stage; title: string; body: React.ReactNode }[] = [
  {
    stage: "collect",
    title: "Message",
    body: <QuoteBlock channel="telegram · Karim">{CLIENT_LINE}</QuoteBlock>,
  },
  {
    stage: "refine",
    title: "Requirement",
    body: (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <IdTag>REQ-017</IdTag>
          <StatusDot tone="warning">vague word</StatusDot>
        </div>
        <p className="text-sm text-ink">The system shall let users log in quickly…</p>
      </div>
    ),
  },
  {
    stage: "refine",
    title: "Clarified",
    body: (
      <div className="space-y-1.5 text-sm">
        <p className="text-ink-2">
          <span className="font-mono text-xs">Q</span> How fast should login be?
        </p>
        <p className="text-ink">
          <span className="font-mono text-xs text-ink-2">A</span> Within 3 seconds.
        </p>
        <StatusDot tone="success">answered</StatusDot>
      </div>
    ),
  },
  {
    stage: "refine",
    title: "Approved",
    body: (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <IdTag>REQ-017</IdTag>
          <IdTag>v2</IdTag>
          <StatusDot tone="success">approved</StatusDot>
        </div>
        <p className="text-sm text-ink">The system shall log users in within 3 seconds.</p>
      </div>
    ),
  },
  {
    stage: "trace",
    title: "Traced",
    body: (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <IdTag>50b0a21</IdTag>
          <span className="font-mono text-xs text-ink">test_reset_password.py</span>
        </div>
        <StatusDot tone="success">Code + tests</StatusDot>
      </div>
    ),
  },
];

function Journey() {
  return (
    <section aria-labelledby="journey-title" className="border-b border-line bg-panel">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <Eyebrow id="journey-title">How a requirement moves</Eyebrow>
        <p className="mt-2 max-w-2xl text-2xl font-semibold">One sentence from a client, followed all the way.</p>
        <ol className="relative mt-8 grid gap-6 border-l border-line-strong pl-6 lg:grid-cols-5 lg:gap-4 lg:border-l-0 lg:pl-0">
          {/* Timeline rule on wide screens */}
          <span aria-hidden="true" className="absolute inset-x-0 top-[11px] hidden h-px bg-line-strong lg:block" />
          {JOURNEY.map((step, i) => (
            <li key={step.title} style={stageVars(step.stage)} className="relative">
              <span
                aria-hidden="true"
                className="absolute top-0 -left-[35px] flex h-[22px] w-[22px] items-center justify-center rounded-md border border-stage bg-stage-tint font-mono text-[11px] font-semibold text-stage lg:static"
              >
                {i + 1}
              </span>
              <h3 className="mt-0 font-semibold text-ink lg:mt-3">
                {step.title}
                <span className="sr-only"> (step {i + 1})</span>
              </h3>
              <div className={`${cardClass} mt-2 border-t-2 border-t-stage p-3`}>{step.body}</div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ---------- Why ----------

const WHY = [
  {
    title: "Nothing is lost",
    text: "Every requirement keeps the client's exact sentence and the message it came from, in Bangla, Banglish or English.",
  },
  {
    title: "AI suggests, people decide",
    text: "Extraction, questions, test cases and trace links start as suggestions. The team lead accepts, edits or rejects each one.",
  },
  {
    title: "Evidence, not guesses",
    text: "Links point at real commits and test functions, and findings are worded with care: a possible conflict, a potential test gap.",
  },
];

const CHAT = [
  { who: "Karim", text: "bhai login ta taratari hote hobe", time: "10:42" },
  { who: "Karim", text: "and OTP o lagbe, sms e", time: "10:42" },
  { who: "Nadia", text: "report ta CSV te export korte chai monthly", time: "11:05" },
  { who: "Karim", text: "ar dark mode o thakle bhalo hoy", time: "11:07" },
  { who: "Nadia", text: "login e Google o rakhen please", time: "14:30" },
];

const CLEAN: { id: string; text: string; tone: "success" | "warning" | "neutral"; status: string }[] = [
  { id: "REQ-017", text: "The system shall log users in within 3 seconds.", tone: "success", status: "approved" },
  {
    id: "REQ-018",
    text: "The system shall verify sign-in with an OTP sent by SMS.",
    tone: "success",
    status: "approved",
  },
  { id: "REQ-019", text: "The admin shall export the monthly report as CSV.", tone: "warning", status: "clarifying" },
  { id: "REQ-020", text: "The system should offer a dark mode.", tone: "neutral", status: "suggested" },
  { id: "REQ-021", text: "The system shall support sign-in with Google.", tone: "neutral", status: "suggested" },
];

function Why() {
  return (
    <section aria-labelledby="why-title" className="paper border-b border-line">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <Eyebrow id="why-title">Why ReqGuard</Eyebrow>
        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {WHY.map((w) => (
            <li key={w.title} className="border-l-2 border-accent pl-4">
              <h3 className="font-semibold text-ink">{w.title}</h3>
              <p className="mt-1 text-sm text-ink-2">{w.text}</p>
            </li>
          ))}
        </ul>

        <div className="mt-10 grid gap-4 lg:grid-cols-[1fr_auto_1fr] lg:items-center">
          {/* Before: the chat as it arrives */}
          <div className={cardClass} style={stageVars("collect")}>
            <p className="border-b border-line px-4 py-2 font-mono text-xs text-ink-2">
              Before · <span className="text-stage">client chat</span>
            </p>
            <ul className="space-y-2 p-4">
              {CHAT.map((m, i) => (
                <li key={i} className={`flex ${m.who === "Nadia" ? "justify-end" : ""}`}>
                  <div className="max-w-[85%] rounded-md bg-stage-tint px-3 py-1.5">
                    <p className="text-[11px] font-medium text-stage">
                      {m.who} <span className="font-mono font-normal text-ink-2">{m.time}</span>
                    </p>
                    <p className="text-sm text-ink">{m.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <span aria-hidden="true" className="justify-self-center font-mono text-ink-2 lg:text-lg">
            <span className="lg:hidden">↓</span>
            <span className="hidden lg:inline">→</span>
          </span>

          {/* After: a requirement list */}
          <div className={cardClass} style={stageVars("refine")}>
            <p className="border-b border-line px-4 py-2 font-mono text-xs text-ink-2">
              After · <span className="text-stage">requirements</span>
            </p>
            <ul className="divide-y divide-line">
              {CLEAN.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-2.5">
                  <IdTag>{r.id}</IdTag>
                  <span className="min-w-0 flex-1 text-sm text-ink">{r.text}</span>
                  <StatusDot tone={r.tone}>{r.status}</StatusDot>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- Call to action ----------

function CallToAction() {
  return (
    <section style={stageVars("refine")} className="border-b border-line bg-stage-tint">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-6 px-4 py-12 sm:px-6">
        <div>
          <p className="text-2xl font-semibold text-ink">Start with one client conversation.</p>
          <p className="mt-1 text-ink-2">Import it, check the requirements, and follow each one to code and tests.</p>
        </div>
        <Link href="/register" className={`${primaryButton} px-5! py-2.5! text-base!`}>
          Start a project
        </Link>
      </div>
    </section>
  );
}
