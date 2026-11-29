// Plain label for a message source (whatsapp, email, ...). Not a badge: the source is not a status.

export const SOURCE_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  messenger: "Messenger",
  email: "Email",
  meeting_notes: "Meeting notes",
  voice_upload: "Voice notes",
  jira: "Jira",
  slack: "Slack",
  gmail: "Gmail",
  telegram: "Telegram",
  discord: "Discord",
};

export function sourceLabel(source: string) {
  return SOURCE_LABELS[source] ?? source;
}

export default function SourceBadge({ source }: { source: string }) {
  return <span className="whitespace-nowrap text-xs text-ink-2">{sourceLabel(source)}</span>;
}
