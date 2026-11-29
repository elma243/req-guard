"use client";

import { useState } from "react";

type Props = {
  id?: string;
  value: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
};

// Text box that turns typed words into tags.
// Enter or comma adds a tag, Backspace on an empty box removes the last one,
// pasting "a, b, c" adds three tags. Duplicates (any letter case) are ignored.
export default function TagInput({ id, value, onChange, placeholder }: Props) {
  const [text, setText] = useState("");

  function addTags(raw: string) {
    const next = [...value];
    for (const part of raw.split(",")) {
      const tag = part.trim().replace(/\s+/g, " ");
      if (tag && !next.some((t) => t.toLowerCase() === tag.toLowerCase())) next.push(tag);
    }
    if (next.length !== value.length) onChange(next);
    setText("");
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTags(text);
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text");
    if (pasted.includes(",")) {
      e.preventDefault();
      addTags(text + pasted);
    }
  }

  return (
    <div className="flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-md border border-line-strong bg-panel px-2 py-1 transition focus-within:border-stage focus-within:ring-2 focus-within:ring-stage/15">
      {value.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-sm border border-stage/25 bg-stage-tint py-px pr-0.5 pl-1.5 font-mono text-xs text-stage"
        >
          {tag}
          <button
            type="button"
            onClick={() => onChange(value.filter((t) => t !== tag))}
            aria-label={`Remove ${tag}`}
            className="rounded-sm px-1 text-stage hover:bg-stage hover:text-on-accent"
          >
            ×
          </button>
        </span>
      ))}
      <input
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onBlur={() => text.trim() && addTags(text)}
        placeholder={value.length ? "" : placeholder}
        className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-sm text-ink outline-none placeholder:text-muted"
      />
    </div>
  );
}
