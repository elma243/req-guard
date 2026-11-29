// Empty page used until the feature for this section is built.

import { PageHeader } from "@/components/ui";

type Props = {
  title: string;
  description: string;
  step: number; // BUILD_PLAN step that builds this page
};

export default function PlaceholderPage({ title, description, step }: Props) {
  return (
    <>
      <PageHeader crumbs={["Project", "Trace", title]} title={title} description={description} />
      <div className="rounded-md border border-dashed border-line-strong bg-panel p-10 text-center text-sm text-ink-2">
        Coming in Step {step}
      </div>
    </>
  );
}
