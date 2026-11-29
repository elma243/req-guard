"use client";

import { usePathname } from "next/navigation";
import { stageForPath, stageVars } from "@/lib/stages";

// Sets the page's lifecycle stage colours (lib/stages.ts) from its route, for everything inside.
export default function StageFrame({ className = "", children }: { className?: string; children: React.ReactNode }) {
  const stage = stageForPath(usePathname());
  return (
    <div data-stage={stage} style={stageVars(stage)} className={className}>
      {children}
    </div>
  );
}
