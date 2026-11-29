// Run with: npm test. Renders the merge dialog to HTML, so a component that is missing or undefined (a removed or
// renamed import) fails here instead of on the Requirements page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Requirement, RequirementStatus } from "@/lib/api";
import MergeDialog from "./MergeDialog";

function requirement(id: number, status: RequirementStatus, statement: string): Requirement {
  return {
    id,
    code: `REQ-${String(id).padStart(3, "0")}`,
    status,
    merged_into_id: null,
    current: { statement },
    sources: [
      {
        message_id: id,
        source_sentence: `client sentence ${id}`,
        source: "whatsapp",
        channel: "Acme",
        author: "Karim",
        sent_at: "2026-11-01T10:00:00Z",
        merged_from_id: null,
        message_kind: "text",
      },
    ],
  } as unknown as Requirement;
}

const target = requirement(1, "accepted", "The customer shall sign in with an email address.");
const others = [
  requirement(2, "suggested", "The customer shall reset the password by email."),
  requirement(3, "edited", "The admin shall export the monthly sales report as CSV."),
  requirement(4, "rejected", "The site shall be fast."),
  requirement(5, "merged", "Already merged elsewhere."),
];

function render(requirements: Requirement[]) {
  return renderToStaticMarkup(
    <MergeDialog
      projectId="1"
      target={target}
      requirements={requirements}
      onMerged={() => undefined}
      onClose={() => undefined}
    />,
  );
}

test("the merge dialog renders every candidate with its status", () => {
  const html = render([target, ...others]);

  assert.match(html, /Merge into REQ-001/);
  for (const [code, status] of [
    ["REQ-002", "suggested"],
    ["REQ-003", "edited"],
    ["REQ-004", "rejected"],
  ]) {
    assert.match(html, new RegExp(code), code);
    assert.match(html, new RegExp(`>${status}<`), status);
  }
  // The target itself and merged requirements are not offered: three candidates, three checkboxes
  assert.doesNotMatch(html, /REQ-005/);
  assert.equal(html.match(/type="checkbox"/g)?.length, 3);
});

test("the status dot uses the fixed status colours", () => {
  const html = render([target, ...others]);

  assert.match(html, /bg-warn/); // suggested: waiting for review
  assert.match(html, /bg-ok/); // edited: user-confirmed
  assert.match(html, /bg-danger/); // rejected
});

test("the merge dialog renders with nothing to merge", () => {
  assert.match(render([target]), /There are no other requirements to merge\./);
});
