// Shared styles and small building blocks for the dashboard.
// Use the semantic colour tokens from app/globals.css (canvas, panel, line, ink, muted, accent, ok, warn, danger,
// and stage / stage-tint for the page's lifecycle stage colours from lib/stages.ts);
// do not use `white` or `zinc-*` here, they are remapped for old pages.

export const inputClass =
  "w-full rounded-md border border-line-strong bg-panel px-2.5 py-1.5 text-sm text-ink placeholder:text-muted outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15 disabled:bg-subtle disabled:text-muted";

const buttonBase =
  "inline-flex items-center justify-center gap-1.5 rounded-md text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50";

// In the page's lifecycle stage accent (lib/stages.ts); brand blue outside a stage
export const primaryButton = `${buttonBase} border border-stage bg-stage px-3 py-1.5 text-on-accent hover:border-stage-hover hover:bg-stage-hover`;

export const secondaryButton = `${buttonBase} border border-line-strong bg-panel px-3 py-1.5 text-ink hover:bg-subtle`;

export const dangerButton = `${buttonBase} border border-line-strong bg-panel px-3 py-1.5 text-danger hover:bg-danger-soft`;

export const ghostButton = `${buttonBase} border border-transparent px-2 py-1 text-ink-2 hover:bg-subtle hover:text-ink`;

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: primaryButton,
  secondary: secondaryButton,
  danger: dangerButton,
  ghost: ghostButton,
};

export function Button({
  variant = "secondary",
  size = "md",
  type = "button",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "sm" | "md" }) {
  const sizeClass = size === "sm" ? "px-2! py-0.5! text-xs!" : "";
  return <button type={type} className={`${BUTTON_VARIANTS[variant]} ${sizeClass} ${className}`} {...props} />;
}

// Status colours only where they carry meaning: success = approved/verified, warning = needs attention,
// danger = conflict/rejected. Everything else is neutral (or plain text).
// "stage" follows the page's lifecycle stage colour (lib/stages.ts); the others are fixed
export type BadgeTone = "neutral" | "accent" | "stage" | "success" | "warning" | "danger";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "border-line bg-subtle text-ink-2",
  accent: "border-accent/20 bg-accent-soft text-accent",
  stage: "border-stage/20 bg-stage-tint text-stage",
  success: "border-ok/20 bg-ok-soft text-ok",
  warning: "border-warn/20 bg-warn-soft text-warn",
  danger: "border-danger/20 bg-danger-soft text-danger",
};

export function badgeClass(tone: BadgeTone = "neutral") {
  return `inline-flex items-center whitespace-nowrap rounded-sm border px-1.5 py-px text-xs font-medium ${BADGE_TONES[tone]}`;
}

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: React.ReactNode }) {
  return <span className={badgeClass(tone)}>{children}</span>;
}

export const cardClass = "rounded-md border border-line bg-panel";

export function Card({
  title,
  actions,
  className = "",
  children,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`${cardClass} ${className}`}>
      {(title || actions) && (
        <header className="flex items-center gap-3 border-b border-line px-4 py-2.5">
          {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
          {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

// Dense table: thin dividers, small header, compact rows.
export const tableClass = "w-full border-collapse text-sm";
export const theadClass = "border-b border-line bg-subtle text-left text-xs text-muted";
export const thClass = "px-3 py-2 font-medium";
export const tbodyClass = "divide-y divide-line";
export const trClass = "hover:bg-subtle/60";
export const tdClass = "px-3 py-1.5 align-top text-ink";

export function Table({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={`overflow-x-auto ${cardClass} ${className}`}>
      <table className={tableClass}>{children}</table>
    </div>
  );
}

export function THead({ children }: { children: React.ReactNode }) {
  return (
    <thead className={theadClass}>
      <tr>{children}</tr>
    </thead>
  );
}

export function TH({ className = "", children }: { className?: string; children?: React.ReactNode }) {
  return <th className={`${thClass} ${className}`}>{children}</th>;
}

export function TBody({ children }: { children: React.ReactNode }) {
  return <tbody className={tbodyClass}>{children}</tbody>;
}

export function TR({ className = "", children, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr className={`${trClass} ${className}`} {...props}>
      {children}
    </tr>
  );
}

export function TD({ className = "", children, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={`${tdClass} ${className}`} {...props}>
      {children}
    </td>
  );
}

// IDs such as REQ-017, SCRUM-7 and commit hashes: mono on a faint gray tag
export const idTagClass =
  "inline-block whitespace-nowrap rounded-sm border border-line bg-subtle px-1 font-mono text-[0.85em] leading-[1.5] text-ink";

export function IdTag({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <span className={`${idTagClass} ${className}`}>{children}</span>;
}

// Status as a small coloured dot and plain text, instead of a filled pill
const DOT_TONES: Record<BadgeTone, string> = {
  neutral: "bg-muted",
  accent: "bg-accent",
  stage: "bg-stage",
  success: "bg-ok",
  warning: "bg-warn",
  danger: "bg-danger",
};

export function StatusDot({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-2 ${className}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_TONES[tone]}`} />
      {children}
    </span>
  );
}

// A client's words, quoted as received, with the channel it came from
export function QuoteBlock({
  channel,
  meta,
  className = "",
  children,
}: {
  channel?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <figure className={`border-l-2 border-line-strong bg-panel py-1 pl-3 ${className}`}>
      {(channel || meta) && (
        <figcaption className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
          {channel && <span className="font-mono text-ink-2">{channel}</span>}
          {meta}
        </figcaption>
      )}
      <blockquote className="whitespace-pre-wrap text-sm text-ink">{children}</blockquote>
    </figure>
  );
}

// Page header like a spec document: mono breadcrumb, title, one-line description, actions on the right.
// Sits on a full-width band in the page's stage tint; text on the tint uses ink / ink-2 (muted is below AA there).
export function PageHeader({
  crumbs,
  title,
  description,
  actions,
}: {
  crumbs: string[];
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="stage-band -mt-6 mb-6 flex flex-wrap items-end gap-x-6 gap-y-3 pt-4 pb-4">
      <div className="min-w-0 flex-1">
        <nav aria-label="Breadcrumb" className="font-mono text-[11px] tracking-wider text-ink-2 uppercase">
          {crumbs.map((c, i) => (
            <span key={`${c}-${i}`}>
              {i > 0 && <span className="px-1.5 text-stage/50">/</span>}
              <span className={i === crumbs.length - 1 ? "font-medium text-stage" : ""}>{c}</span>
            </span>
          ))}
        </nav>
        <div className="mt-2 border-l-[3px] border-stage pl-3">
          <h1 className="text-2xl leading-tight font-semibold text-ink">{title}</h1>
          {description && <p className="mt-1 text-sm text-ink-2">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

// Empty state: one helpful sentence and at most one action, no illustration
export function EmptyState({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-line-strong bg-panel px-4 py-3.5">
      <p className="text-sm text-ink-2">{children}</p>
      {action}
    </div>
  );
}

export function Label({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-ink">
      {children}
    </label>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2 text-sm text-danger">{message}</p>
  );
}

// A warning that is not an error, e.g. "AI unavailable — used rule-based extraction."
export function NoticeBanner({ message, detail }: { message: string; detail?: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-md border border-warn/25 bg-warn-soft px-3 py-2 text-sm text-warn">
      <p>{message}</p>
      {detail && <p className="mt-1 text-xs text-warn/80">{detail}</p>}
    </div>
  );
}

export function errorText(err: unknown) {
  return err instanceof Error ? err.message : "Something went wrong.";
}
