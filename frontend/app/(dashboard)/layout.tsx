// Layout for every page that shows the top bar.
// "(dashboard)" is a route group: it is not part of the URL, so pages stay at /projects, /sources, ...
// /login lives outside this group and so has no top bar.

import LifecycleStrip from "@/components/LifecycleStrip";
import StageFrame from "@/components/StageFrame";
import TopBar from "@/components/TopBar";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <StageFrame className="flex min-h-screen flex-col bg-canvas text-ink">
      <div className="sticky top-0 z-20">
        <TopBar />
        <LifecycleStrip />
      </div>
      <main className="paper flex-1">
        <div className="mx-auto w-full max-w-[1400px] min-w-0 px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>
    </StageFrame>
  );
}
