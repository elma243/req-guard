"""Jira Cloud connector (REST API v3, email + API token).

Imports the issues of one project: each issue becomes one message (summary + description) and each
comment becomes one message. Jira v3 returns rich text as Atlassian Document Format (ADF);
`adf_to_text` turns it into plain text.

Voice notes: every audio attachment of an issue becomes a voice message (Jira keeps comment attachments on the
issue too). When a comment shows the file (an ADF media node with the file name), `raw["comment_id"]` links it to
that comment. The audio is downloaded from the attachment's content URL with the API token.
"""

import re
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from pydantic import BaseModel, field_validator

from app.connectors.base import AudioAttachment, NormalizedMessage, as_utc, audio_mime, voice_message
from app.connectors.http import MAX_PAGES, ApiConnector, ConnectorError, download, json_body, send

SOURCE = "jira"
SERVICE = "Jira"
AUTH_HINT = "Check JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN in backend/.env."
PAGE_SIZE = 100
# JQL dates have minute precision and use the Jira user's time zone, so look back a bit further
SINCE_MARGIN = timedelta(days=1)
# Label on every issue ReqGuard creates for a task ("Push to Jira"); the connector never imports these issues
REQGUARD_LABEL = "reqguard-task"

# ---------------------------------------------------------------------------
# Atlassian Document Format → plain text
# ---------------------------------------------------------------------------

_LISTS = {"bulletList", "orderedList"}
_SKIP = {"rule", "media", "mediaSingle", "mediaGroup", "mediaInline"}


def _inline(nodes: list[dict] | None) -> str:
    parts: list[str] = []
    for node in nodes or []:
        kind = node.get("type")
        attrs = node.get("attrs") or {}
        if kind == "text":
            parts.append(node.get("text", ""))
        elif kind == "hardBreak":
            parts.append("\n")
        elif kind in ("mention", "emoji", "status"):
            parts.append(attrs.get("text") or attrs.get("shortName") or "")
        elif kind == "inlineCard":
            parts.append(attrs.get("url", ""))
        elif kind == "date":
            try:
                day = datetime.fromtimestamp(int(attrs["timestamp"]) / 1000, tz=timezone.utc)
                parts.append(day.strftime("%Y-%m-%d"))
            except (KeyError, ValueError, TypeError):
                pass
        elif kind not in _SKIP:
            parts.append(_inline(node.get("content")))
    return "".join(parts)


def _blocks(nodes: list[dict] | None, depth: int = 0) -> list[str]:
    out: list[str] = []
    for node in nodes or []:
        kind = node.get("type")
        content = node.get("content")
        if kind in ("paragraph", "heading", "codeBlock"):
            out.append(_inline(content))
        elif kind in _LISTS:
            start = (node.get("attrs") or {}).get("order", 1)
            lines: list[str] = []
            for i, item in enumerate(content or []):
                marker = f"{start + i}." if kind == "orderedList" else "-"
                first, *rest = _blocks(item.get("content"), depth + 1) or [""]
                lines.append(f"{'  ' * depth}{marker} {first}")
                lines.extend(rest)  # nested lists are already indented
            out.append("\n".join(lines))
        elif kind == "table":
            rows = []
            for row in content or []:
                cells = [" ".join(_blocks(cell.get("content"), depth)) for cell in row.get("content") or []]
                rows.append(" | ".join(cells))
            out.append("\n".join(rows))
        elif kind in _SKIP:
            continue
        elif kind in ("text", "hardBreak", "mention", "emoji", "status", "inlineCard", "date"):
            out.append(_inline([node]))
        else:  # doc, blockquote, panel, expand, unknown containers
            out.extend(_blocks(content, depth))
    return [block for block in out if block.strip()]


def adf_to_text(value: Any) -> str:
    """Plain text of an ADF document. Plain strings (older API versions) are returned as they are."""
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    if not isinstance(value, dict):
        return ""
    text = "\n\n".join(_blocks([value]))
    return re.sub(r"\n{3,}", "\n\n", text).strip()


# ---------------------------------------------------------------------------
# Connector
# ---------------------------------------------------------------------------


class JiraSettings(BaseModel):
    project_key: str

    @field_validator("project_key")
    @classmethod
    def check_key(cls, value: str) -> str:
        value = value.strip().upper()
        if not re.fullmatch(r"[A-Z][A-Z0-9_]{0,29}", value):
            raise ValueError("Jira project key looks like ACME or WEB2 (letters, digits, underscore)")
        return value


def _jira_date(value: str | None) -> datetime | None:
    if not value:
        return None
    for fmt in ("%Y-%m-%dT%H:%M:%S.%f%z", "%Y-%m-%dT%H:%M:%S%z"):
        try:
            return as_utc(datetime.strptime(value, fmt))
        except ValueError:
            continue
    return None


def media_names(value: Any) -> set[str]:
    """File names shown by ADF media nodes (their `alt`) anywhere in a document."""
    names: set[str] = set()
    if isinstance(value, dict):
        if value.get("type") in ("media", "mediaInline"):
            alt = (value.get("attrs") or {}).get("alt")
            if alt:
                names.add(str(alt))
        for child in value.get("content") or []:
            names |= media_names(child)
    return names


def _person(value: dict | None) -> str:
    value = value or {}
    return str(value.get("displayName") or value.get("emailAddress") or value.get("accountId") or "")


class JiraConnector(ApiConnector):
    source = SOURCE
    label = "Jira"
    required_env = ("JIRA_BASE_URL", "JIRA_EMAIL", "JIRA_API_TOKEN")
    Settings = JiraSettings

    def __init__(
        self,
        settings: JiraSettings,
        *,
        base_url: str,
        email: str,
        api_token: str,
        client: httpx.Client | None = None,
        state: dict | None = None,
        skip_keys: set[str] | None = None,
    ):
        super().__init__(client, state)
        self.settings = settings
        # Keys of issues ReqGuard pushed for tasks (set by the sync); skipped like issues with REQGUARD_LABEL
        self.skip_keys: set[str] = set(skip_keys or ())
        self.base_url = base_url.rstrip("/")
        self.auth = httpx.BasicAuth(email, api_token)

    def _get(self, path: str, params: dict[str, Any]) -> Any:
        response = send(
            self.client,
            "GET",
            f"{self.base_url}{path}",
            service=SERVICE,
            auth_hint=AUTH_HINT,
            params=params,
            auth=self.auth,
            headers={"Accept": "application/json"},
        )
        return json_body(response, SERVICE)

    def _issues(self, since: datetime | None) -> list[dict]:
        jql = f'project = "{self.settings.project_key}"'
        if since is not None:
            jql += f' AND updated >= "{(since - SINCE_MARGIN).strftime("%Y/%m/%d %H:%M")}"'
        jql += " ORDER BY created ASC"
        params: dict[str, Any] = {
            "jql": jql,
            "fields": "summary,description,reporter,creator,created,updated,attachment,labels",
            "maxResults": PAGE_SIZE,
        }
        issues: list[dict] = []
        for _ in range(MAX_PAGES):
            data = self._get("/rest/api/3/search/jql", params)
            issues.extend(data.get("issues") or [])
            token = data.get("nextPageToken")
            if data.get("isLast", True) or not token:
                break
            params["nextPageToken"] = token
        return issues

    def _comments(self, issue_key: str) -> list[dict]:
        comments: list[dict] = []
        start = 0
        for _ in range(MAX_PAGES):
            data = self._get(f"/rest/api/3/issue/{issue_key}/comment", {"startAt": start, "maxResults": PAGE_SIZE})
            page = data.get("comments") or []
            comments.extend(page)
            start += len(page)
            if not page or start >= int(data.get("total", 0)):
                break
        return comments

    def _voice_messages(
        self, issue: dict, key: str, issue_created: datetime, comments: list[dict]
    ) -> list[NormalizedMessage]:
        """One voice message per audio attachment, linked to the comment that shows it, if any."""
        found: list[NormalizedMessage] = []
        shown_in = {name: c for c in comments for name in media_names(c.get("body"))}
        for item in (issue.get("fields") or {}).get("attachment") or []:
            filename = str(item.get("filename") or "")
            mime = audio_mime(filename, item.get("mimeType"))
            if mime is None or not item.get("id"):
                continue
            comment = shown_in.get(filename)
            attachment = AudioAttachment(
                file_id=str(item["id"]),
                filename=filename,
                mime_type=mime,
                size=item.get("size") if isinstance(item.get("size"), int) else None,
                url=item.get("content"),
            )
            raw: dict[str, Any] = {"type": "attachment", "issue_key": key, "attachment": item}
            if comment is not None:
                raw["comment_id"] = comment.get("id")
            found.append(
                voice_message(
                    source=SOURCE,
                    # Always the issue: the id stays the same if a comment shows the file later
                    parent_id=f"issue:{issue['id']}",
                    channel=key,
                    author=_person(item.get("author") or (comment or {}).get("author")),
                    sent_at=_jira_date(item.get("created")) or issue_created,
                    attachment=attachment,
                    raw=raw,
                )
            )
        return found

    def download_audio(self, attachment: AudioAttachment) -> bytes:
        """The attachment's content URL with the API token (Jira redirects to its media service)."""
        if attachment.data is not None:
            return attachment.data
        url = attachment.url or f"{self.base_url}/rest/api/3/attachment/content/{attachment.file_id}"
        return download(self.client, url, service=SERVICE, auth_hint=AUTH_HINT, auth=self.auth)

    def is_pushed_task(self, issue: dict) -> bool:
        """An issue ReqGuard created for a task: not a client message, so it is not imported (no loop)."""
        key = str(issue.get("key") or "")
        labels = (issue.get("fields") or {}).get("labels") or []
        return REQGUARD_LABEL in labels or (bool(key) and key in self.skip_keys)

    def fetch(self, since: datetime | None = None) -> list[NormalizedMessage]:
        messages: list[NormalizedMessage] = []
        for issue in self._issues(since):
            if self.is_pushed_task(issue):
                continue  # with its comments and attachments
            key = str(issue.get("key") or issue.get("id"))
            fields = issue.get("fields") or {}
            created = _jira_date(fields.get("created"))
            if created is None:
                raise ConnectorError(f"Jira issue {key} has no valid creation date.")
            summary = " ".join(str(fields.get("summary") or "").split())
            description = adf_to_text(fields.get("description"))
            text = f"{summary}\n\n{description}".strip()
            if text:
                messages.append(
                    NormalizedMessage(
                        source=SOURCE,
                        external_id=f"issue:{issue['id']}",
                        channel=key,
                        author=_person(fields.get("reporter") or fields.get("creator")),
                        sent_at=created,
                        text=text,
                        raw={"type": "issue", "key": key, "issue": issue},
                    )
                )
            comments = self._comments(key)
            messages.extend(self._voice_messages(issue, key, created, comments))
            for comment in comments:
                body = adf_to_text(comment.get("body"))
                sent_at = _jira_date(comment.get("created"))
                if not body or sent_at is None:
                    continue
                messages.append(
                    NormalizedMessage(
                        source=SOURCE,
                        external_id=f"comment:{comment['id']}",
                        channel=key,
                        author=_person(comment.get("author")),
                        sent_at=sent_at,
                        text=body,
                        raw={"type": "comment", "issue_key": key, "comment": comment},
                    )
                )
        return sorted(messages, key=lambda m: m.sent_at)


# ---------------------------------------------------------------------------
# Creating issues (Step 9: "Push to Jira" for tasks; only ever on the user's click)
# ---------------------------------------------------------------------------

MAX_SUMMARY_CHARS = 255


def _paragraph(text: str) -> dict:
    return {"type": "paragraph", "content": [{"type": "text", "text": text}]} if text else {"type": "paragraph"}


def to_adf(sections: list[tuple[str, list[str]]]) -> dict:
    """An ADF document: each section is a bold heading line followed by a bullet list (or a paragraph)."""
    content: list[dict] = []
    for heading, lines in sections:
        if heading:
            content.append(
                {"type": "paragraph", "content": [{"type": "text", "text": heading, "marks": [{"type": "strong"}]}]}
            )
        lines = [line for line in lines if line]
        if len(lines) == 1:
            content.append(_paragraph(lines[0]))
        elif lines:
            content.append(
                {
                    "type": "bulletList",
                    "content": [{"type": "listItem", "content": [_paragraph(line)]} for line in lines],
                }
            )
    return {"type": "doc", "version": 1, "content": content}


def summary_text(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= MAX_SUMMARY_CHARS else text[: MAX_SUMMARY_CHARS - 1].rstrip() + "…"


def _error_detail(response: httpx.Response) -> str:
    try:
        body = response.json()
    except ValueError:
        return ""
    messages = [str(m) for m in body.get("errorMessages") or []]
    messages += [f"{field}: {message}" for field, message in (body.get("errors") or {}).items()]
    return "; ".join(messages)[:300]


def _rejects_labels(response: httpx.Response) -> bool:
    try:
        errors = response.json().get("errors") or {}
    except (ValueError, AttributeError):
        return False
    return isinstance(errors, dict) and "labels" in errors


class JiraIssueCreator:
    """Creates issues with POST /rest/api/3/issue, using the same credentials as the connector."""

    def __init__(self, *, base_url: str, email: str, api_token: str, client: httpx.Client | None = None):
        self.base_url = base_url.rstrip("/")
        self.auth = httpx.BasicAuth(email, api_token)
        self._own_client = client is None
        self.client = client or httpx.Client(timeout=30.0)

    def close(self) -> None:
        if self._own_client:
            self.client.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def issue_url(self, key: str) -> str:
        return f"{self.base_url}/browse/{key}"

    def _post_issue(self, fields: dict) -> httpx.Response:
        return send(
            self.client,
            "POST",
            f"{self.base_url}/rest/api/3/issue",
            service=SERVICE,
            auth_hint=AUTH_HINT,
            allow_status=(400,),
            json={"fields": fields},
            auth=self.auth,
            headers={"Accept": "application/json"},
        )

    def create(self, *, project_key: str, issue_type: str, summary: str, description: dict) -> str:
        """The new issue's key (e.g. DEV-12). Raises ConnectorError with Jira's reason.

        The issue gets the REQGUARD_LABEL label, so the Jira connector does not import it as a client message. When
        the project's create screen has no labels field, Jira refuses it; the issue is then created without the label
        (the sync still skips it by its key, which is stored on the task).
        """
        fields = {
            "project": {"key": project_key},
            "issuetype": {"name": issue_type},
            "summary": summary_text(summary),
            "description": description,
            "labels": [REQGUARD_LABEL],
        }
        response = self._post_issue(fields)
        if response.status_code == 400 and _rejects_labels(response):
            fields.pop("labels")
            response = self._post_issue(fields)
        if response.status_code == 400:
            detail = _error_detail(response)
            raise ConnectorError(
                f"Jira refused the issue (HTTP 400){': ' + detail if detail else ''}. "
                "Check the Jira project key and issue type on the project page."
            )
        key = json_body(response, SERVICE).get("key")
        if not key:
            raise ConnectorError("Jira created no issue key. Try again.")
        return str(key)
