// Colour per lifecycle stage: the one place that maps routes to stages and stages to colours.
// Components read the colours through CSS variables (Tailwind: text-stage, bg-stage, bg-stage-tint, bg-stage-wash),
// so a page gets its stage's colours from its route, and a nav group or strip step can set its own.
// Status colours (green / amber / red in app/globals.css) do not depend on the stage.
//
// WCAG AA, checked for every stage: white on accent >= 5.0:1, accent on tint >= 4.68:1, accent on white >= 5.0:1,
// ink-2 (#4B5563) on tint >= 6.7:1. Gray `muted` text on a tint is only ~4.3:1, so tinted areas use ink-2.

export type Stage = "collect" | "refine" | "deliver" | "trace" | "neutral";

type StageColors = {
  accent: string; // text, underlines, primary buttons
  accentHover: string; // primary button hover
  tint: string; // chips, active nav item, page header band
  wash: string; // page background: half tint, half white
};

export const STAGE_COLORS: Record<Stage, StageColors> = {
  collect: { accent: "#0F766E", accentHover: "#0B5F58", tint: "#ECF7F5", wash: "#F6FBFA" },
  refine: { accent: "#1F4FD1", accentHover: "#1A43B3", tint: "#EEF2FC", wash: "#F7F9FE" },
  deliver: { accent: "#B45309", accentHover: "#92400E", tint: "#FDF6EC", wash: "#FEFBF6" },
  trace: { accent: "#5B4BA8", accentHover: "#4A3D8C", tint: "#F3F1FA", wash: "#F9F8FD" },
  // Projects and account pages
  neutral: { accent: "#4B5563", accentHover: "#374151", tint: "#F3F4F6", wash: "#F9FAFB" },
};

const STAGE_ROUTES: Record<Exclude<Stage, "neutral">, string[]> = {
  collect: ["/sources", "/messages"],
  refine: ["/requirements", "/clarifications", "/test-cases"],
  deliver: ["/tasks"],
  trace: ["/repository", "/traceability", "/analysis", "/reports"],
};

export function stageForPath(pathname: string): Stage {
  for (const [stage, routes] of Object.entries(STAGE_ROUTES) as [Stage, string[]][]) {
    if (routes.some((r) => pathname === r || pathname.startsWith(`${r}/`))) return stage;
  }
  return "neutral";
}

// Inline style that sets the stage variables for an element and everything inside it
export function stageVars(stage: Stage): React.CSSProperties {
  const c = STAGE_COLORS[stage];
  return {
    "--stage-accent": c.accent,
    "--stage-accent-hover": c.accentHover,
    "--stage-tint": c.tint,
    "--stage-wash": c.wash,
  } as React.CSSProperties;
}
