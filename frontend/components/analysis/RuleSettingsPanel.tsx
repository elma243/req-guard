"use client";

// Rule settings of the project (Step 11): which drift and risk rules are on, how far the import graph counts as
// affected, when a change counts as wide, and which paths are critical. Saved per project; the page then runs the
// current comparison again so the findings follow the new settings.

import { useState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { RuleId, RuleInfo, RuleSettings } from "@/lib/api";

const KIND_LABELS: Record<RuleInfo["kind"], string> = {
  drift: "Drift rule",
  severity: "Raises severity",
  finding: "Adds findings",
  both: "Raises severity and adds findings",
};

export default function RuleSettingsPanel({
  settings,
  rules,
  busy,
  onSave,
}: {
  settings: RuleSettings;
  rules: RuleInfo[];
  busy: boolean;
  onSave: (settings: RuleSettings) => void;
}) {
  const [disabled, setDisabled] = useState<RuleId[]>(settings.disabled);
  const [depth, setDepth] = useState(String(settings.impact_depth));
  const [threshold, setThreshold] = useState(String(settings.wide_impact_threshold));
  const [paths, setPaths] = useState(settings.critical_paths.join("\n"));

  const depthValue = Number(depth);
  const thresholdValue = Number(threshold);
  const valid =
    Number.isInteger(depthValue) && depthValue >= 1 && depthValue <= 5 &&
    Number.isInteger(thresholdValue) && thresholdValue >= 1 && thresholdValue <= 1000;

  function toggle(id: RuleId, on: boolean) {
    setDisabled((current) => (on ? current.filter((r) => r !== id) : [...current, id]));
  }

  function save() {
    onSave({
      disabled,
      impact_depth: depthValue,
      wide_impact_threshold: thresholdValue,
      critical_paths: paths
        .split("\n")
        .map((p) => p.trim())
        .filter(Boolean),
    });
  }

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink">Rules</legend>
        <ul className="grid gap-2 md:grid-cols-2">
          {rules.map((rule) => (
            <li key={rule.id}>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!disabled.includes(rule.id)}
                  onChange={(e) => toggle(rule.id, e.target.checked)}
                  className="mt-0.5 size-4 accent-stage"
                />
                <span>
                  <span className="font-medium text-ink">{rule.label}</span>{" "}
                  <span className="text-xs text-muted">
                    {KIND_LABELS[rule.kind]}
                    {rule.kind !== "drift" && rule.severity ? ` · ${rule.severity}` : ""}
                  </span>
                  <span className="block text-xs text-ink-2">{rule.description}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <label htmlFor="impact-depth" className="mb-1 block text-sm font-medium text-ink">
            Import steps that count as affected
          </label>
          <input
            id="impact-depth"
            type="number"
            min={1}
            max={5}
            value={depth}
            onChange={(e) => setDepth(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="wide-threshold" className="mb-1 block text-sm font-medium text-ink">
            Wide impact from (components)
          </label>
          <input
            id="wide-threshold"
            type="number"
            min={1}
            max={1000}
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="critical-paths" className="mb-1 block text-sm font-medium text-ink">
            Critical paths (one per line)
          </label>
          <textarea
            id="critical-paths"
            rows={3}
            value={paths}
            placeholder={"app/payments/\napp/auth.py"}
            onChange={(e) => setPaths(e.target.value)}
            className={`${inputClass} font-mono text-xs`}
          />
          <p className="mt-1 text-xs text-ink-2">A path ending in / means the whole folder; * matches any text.</p>
        </div>
      </div>
      <Button variant="primary" disabled={busy || !valid} onClick={save}>
        {busy ? "Saving…" : "Save and run again"}
      </Button>
    </div>
  );
}
