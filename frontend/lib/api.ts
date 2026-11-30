// Small helper for calling the FastAPI backend from the browser.
// Requests go to the same-origin route /api/backend/<path>, which adds the login token
// (kept in an httpOnly cookie) and forwards to FastAPI. See app/api/backend/[...path]/route.ts.

import { messageQuery } from "./messageQuery";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fields: Record<string, string> = {}, // field name -> message, from a validation error
    public retryAfter: number | null = null, // seconds, from a rate limit
  ) {
    super(message);
  }
}

function errorMessage(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  // FastAPI validation errors: [{ loc, msg, ... }]
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  return `Request failed with status ${status}`;
}

function fieldErrors(body: unknown): Record<string, string> {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (!Array.isArray(detail)) return {};
  const fields: Record<string, string> = {};
  for (const error of detail as { loc?: unknown[]; msg?: string }[]) {
    const field = error.loc?.at(-1);
    if (typeof field === "string" && error.msg) fields[field] = error.msg;
  }
  return fields;
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  // For FormData the browser sets "multipart/form-data; boundary=..." itself
  const isForm = init.body instanceof FormData;
  const res = await fetch(url, {
    ...init,
    headers: isForm ? init.headers : { "Content-Type": "application/json", ...init.headers },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const retryAfter = Number(res.headers.get("retry-after")) || null;
    throw new ApiError(res.status, errorMessage(body, res.status), fieldErrors(body), retryAfter);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// Calls FastAPI `${path}` and returns the parsed JSON body.
// Throws ApiError when the response status is not 2xx; on 401 it also sends the user to /login.
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await request<T>(`/api/backend${path}`, init);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && typeof window !== "undefined") {
      const next = window.location.pathname + window.location.search;
      // Full page load (not router.push): this helper is not a component, and it drops all client state
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = `/login?next=${encodeURIComponent(next)}`;
    }
    throw err;
  }
}

const json = (body: unknown) => JSON.stringify(body);

// ---------- Health ----------

export type Health = { status: string; database: string; db_engine: string };

export function getHealth() {
  return apiFetch<Health>("/health");
}

// ---------- Auth ----------

export type User = { id: number; name: string; email: string; created_at: string };

export function login(email: string, password: string, remember: boolean) {
  return request<{ ok: true }>("/api/auth/login", { method: "POST", body: json({ email, password, remember }) });
}

export type Registration = { name: string; email: string; password: string; confirm_password: string };

// These go straight through the backend route: the caller is not logged in, so `apiFetch`'s 401 redirect must not apply.
// The account starts unverified; the emailed code is confirmed on /verify-email.
function publicPost<T>(path: string, body: unknown) {
  return request<T>(`/api/backend/auth/${path}`, { method: "POST", body: json(body) });
}

export function register(data: Registration) {
  return publicPost<User>("register", data);
}

export function verifyEmail(email: string, code: string) {
  return publicPost<{ message: string }>("verify-email", { email, code });
}

export function resendCode(email: string) {
  return publicPost<{ message: string }>("resend-code", { email });
}

export function forgotPassword(email: string) {
  return publicPost<{ message: string }>("forgot-password", { email });
}

export function resetPassword(token: string, password: string, confirmPassword: string) {
  return publicPost<{ message: string }>("reset-password", { token, password, confirm_password: confirmPassword });
}

export function logout() {
  return request<{ ok: true }>("/api/auth/logout", { method: "POST" });
}

export function getMe() {
  return apiFetch<User>("/auth/me");
}

// ---------- Projects ----------

export type Project = {
  id: number;
  name: string;
  description: string;
  scope_text: string;
  modules: ProjectModule[];
  auto_extract: boolean; // extract requirements from auto-synced messages right after the sync
  voice_language: VoiceLanguage; // language of voice notes for transcription
  jira_task_project_key: string | null; // where "Push to Jira" creates issues for tasks
  jira_task_issue_type: string; // e.g. "Task"
  owner_id: number;
  created_at: string;
  updated_at: string;
};

export type ProjectModule = { name: string; description: string };

export const VOICE_LANGUAGES = [
  { value: "auto", label: "Auto" },
  { value: "bn", label: "Bangla" },
  { value: "en", label: "English" },
] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number]["value"];

export type ProjectInput = Pick<Project, "name" | "description" | "scope_text">;

export function listProjects() {
  return apiFetch<Project[]>("/projects");
}

export function createProject(data: ProjectInput) {
  return apiFetch<Project>("/projects", { method: "POST", body: json(data) });
}

export function getProject(id: number | string) {
  return apiFetch<Project>(`/projects/${id}`);
}

export function updateProject(
  id: number | string,
  data: Partial<ProjectInput> &
    Pick<Partial<Project>, "modules" | "auto_extract" | "voice_language" | "jira_task_issue_type"> & {
      jira_task_project_key?: string; // "" clears it
    },
) {
  return apiFetch<Project>(`/projects/${id}`, { method: "PATCH", body: json(data) });
}

export function deleteProject(id: number | string) {
  return apiFetch<void>(`/projects/${id}`, { method: "DELETE" });
}

// Counts along the requirement lifecycle (lifecycle strip, project cards)
export type ProjectSummary = {
  project_id: number;
  messages: number;
  requirements: number; // not rejected or merged
  approved: number;
  tasks: number;
  traced: number; // approved requirements with a live trace link
  last_activity: string;
};

export function getProjectSummary(id: number | string) {
  return apiFetch<ProjectSummary>(`/projects/${id}/summary`);
}

// ---------- Team ----------

export const ROLES = ["lead", "developer", "qa"] as const;
export type Role = (typeof ROLES)[number];

export type TeamMember = {
  id: number;
  project_id: number;
  name: string;
  email: string;
  skills: string[];
  role: Role;
  created_at: string;
};

export type TeamMemberInput = Pick<TeamMember, "name" | "email" | "skills" | "role">;

export function listTeam(projectId: number | string) {
  return apiFetch<TeamMember[]>(`/projects/${projectId}/team`);
}

export function addMember(projectId: number | string, data: TeamMemberInput) {
  return apiFetch<TeamMember>(`/projects/${projectId}/team`, { method: "POST", body: json(data) });
}

export function updateMember(projectId: number | string, memberId: number, data: Partial<TeamMemberInput>) {
  return apiFetch<TeamMember>(`/projects/${projectId}/team/${memberId}`, { method: "PATCH", body: json(data) });
}

export function deleteMember(projectId: number | string, memberId: number) {
  return apiFetch<void>(`/projects/${projectId}/team/${memberId}`, { method: "DELETE" });
}

// ---------- Sources and uploads ----------

export const API_SOURCES = ["jira", "slack", "gmail", "telegram", "discord"] as const;
export const MESSAGE_SOURCES = [
  "whatsapp",
  "messenger",
  "email",
  "meeting_notes",
  "voice_upload",
  ...API_SOURCES,
] as const;
export type MessageSource = (typeof MESSAGE_SOURCES)[number];

export type Source = {
  id: number;
  type: string;
  display_name: string;
  config: Record<string, unknown>;
  last_synced_at: string | null;
  created_at: string;
  sync_status: "ok" | "error" | "needs_auth" | null;
  sync_error: string | null;
  message_count: number;
  needs_auth: boolean; // Gmail source without a connected Google account
  // Automatic sync (API sources)
  auto_sync: boolean;
  sync_interval_minutes: SyncInterval;
  next_sync_at: string | null;
  failure_count: number;
  auto_sync_paused: boolean; // paused after 3 failed syncs in a row
  syncing: boolean; // a sync is running right now
  auto_sync_available: boolean; // false when the server runs with AUTO_SYNC_ENABLED=false
};

export const SYNC_INTERVALS = [1, 5, 15, 60] as const;
export type SyncInterval = (typeof SYNC_INTERVALS)[number];

export type FileImportResult = {
  filename: string;
  type: string | null;
  imported: number;
  duplicates: number;
  skipped: number;
  voice_queued: number; // new voice notes waiting for transcription
  voice_skipped: number; // new voice notes that cannot be transcribed (reason on the message)
  error: string | null;
};

export type UploadResult = {
  imported: number;
  duplicates: number;
  skipped: number;
  voice_queued: number;
  voice_skipped: number;
  files: FileImportResult[];
};

// File types the upload accepts (chat exports, ZIPs "with media", emails, notes, voice notes)
export const UPLOAD_ACCEPT = ".txt,.md,.eml,.json,.zip,.mp3,.m4a,.ogg,.opus,.wav,.webm";

export function listSources(projectId: number | string) {
  return apiFetch<Source[]>(`/projects/${projectId}/sources`);
}

export function uploadFiles(projectId: number | string, files: File[]) {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  return apiFetch<UploadResult>(`/projects/${projectId}/uploads`, { method: "POST", body: form });
}

// Permanently deletes the source and every message imported from it
export function deleteSource(projectId: number | string, sourceId: number) {
  return apiFetch<void>(`/projects/${projectId}/sources/${sourceId}`, { method: "DELETE" });
}

// ---------- API connectors ----------

// `missing_env` holds the names of .env variables the backend still needs (never their values)
export type Connector = { type: string; label: string; configured: boolean; missing_env: string[] };

export type SourceCreate = { type: string; display_name: string; settings: Record<string, unknown> };

export type SyncResult = {
  imported: number;
  duplicates: number;
  voice_queued: number;
  sync_status: string;
  last_synced_at: string | null;
};

export type SourceStatus = {
  id: number;
  type: string;
  configured: boolean;
  needs_auth: boolean;
  sync_status: Source["sync_status"];
  sync_error: string | null;
  last_synced_at: string | null;
  message_count: number;
};

export function listConnectors() {
  return apiFetch<Connector[]>("/connectors");
}

export function createSource(projectId: number | string, data: SourceCreate) {
  return apiFetch<Source>(`/projects/${projectId}/sources`, { method: "POST", body: json(data) });
}

export function syncSource(projectId: number | string, sourceId: number) {
  return apiFetch<SyncResult>(`/projects/${projectId}/sources/${sourceId}/sync`, { method: "POST" });
}

export function getSourceStatus(projectId: number | string, sourceId: number) {
  return apiFetch<SourceStatus>(`/projects/${projectId}/sources/${sourceId}/status`);
}

export function setAutoSync(
  projectId: number | string,
  sourceId: number,
  data: { enabled?: boolean; interval_minutes?: SyncInterval },
) {
  return apiFetch<Source>(`/projects/${projectId}/sources/${sourceId}/auto-sync`, {
    method: "PATCH",
    body: json(data),
  });
}

// Google consent page for a Gmail source; the browser is sent there
export function gmailAuthorizeUrl(projectId: number | string, sourceId: number) {
  return apiFetch<{ url: string }>(`/projects/${projectId}/sources/${sourceId}/gmail/authorize`);
}

// ---------- Messages ----------

// Messages auto-sync imported since the Messages page was last opened (the menu badge)
export function getUnseenMessages(projectId: number | string) {
  return apiFetch<{ count: number }>(`/projects/${projectId}/messages/unseen`);
}

export function markMessagesSeen(projectId: number | string) {
  return apiFetch<{ count: number }>(`/projects/${projectId}/messages/seen`, { method: "POST" });
}

export type TranscriptStatus = "pending" | "transcribing" | "done" | "failed" | "skipped";

export type VoiceInfo = {
  filename: string | null;
  duration: number | null; // seconds
  language: string | null; // final language of the transcript: "bangla", "english", else Whisper's name
  model: string | null;
  requested_language: string | null; // "auto", "bn" or "en"
  detected_language: string | null; // what Whisper heard first, e.g. "hindi"
  retried: boolean; // transcribed again as Bangla because of the detected language or Devanagari text
  retry_reason: string | null;
  previous_transcripts: number; // earlier transcripts kept after Re-transcribe
};

export type Message = {
  id: number;
  source_id: number | null;
  source: string;
  external_id: string;
  channel: string;
  author: string;
  sent_at: string;
  text: string; // the transcript for voice notes ("" until transcribed)
  imported_at: string;
  kind: "text" | "voice";
  transcript_status: TranscriptStatus | null; // null for text messages
  transcript_error: string | null;
  has_audio: boolean; // the audio is stored and can be played
  can_retranscribe: boolean; // the audio is stored or can be downloaded again from the source
  voice: VoiceInfo | null;
};

export type MessagePage = { items: Message[]; total: number; page: number; page_size: number };

export type MessageFilters = {
  source?: string;
  author?: string;
  date_from?: string; // YYYY-MM-DD
  date_to?: string; // YYYY-MM-DD, inclusive
  q?: string;
  page?: number;
  page_size?: number;
};

export function listMessages(projectId: number | string, filters: MessageFilters = {}) {
  // Empty filters and half-typed dates are left out (an empty date_from used to fail the whole list)
  const query = messageQuery(filters).toString();
  return apiFetch<MessagePage>(`/projects/${projectId}/messages${query ? `?${query}` : ""}`);
}

// Retry: queue a voice note that was not transcribed again
export function retryTranscription(projectId: number | string, messageId: number) {
  return apiFetch<Message>(`/projects/${projectId}/messages/${messageId}/transcribe`, { method: "POST" });
}

// Re-transcribe as Bangla / English: a new transcript (the old one is kept), then extraction runs again for it
export function retranscribe(projectId: number | string, messageId: number, language: "bn" | "en") {
  return apiFetch<{ message: Message; extraction: ExtractResult }>(
    `/projects/${projectId}/messages/${messageId}/retranscribe`,
    { method: "POST", body: json({ language }) },
  );
}

// Same-origin URL of a stored voice note (the proxy adds the login token)
export function messageAudioUrl(projectId: number | string, messageId: number) {
  return `/api/backend/projects/${projectId}/messages/${messageId}/audio`;
}

export function deleteMessage(projectId: number | string, messageId: number) {
  return apiFetch<void>(`/projects/${projectId}/messages/${messageId}`, { method: "DELETE" });
}

// ---------- Requirements ----------

export const REQUIREMENT_STATUSES = ["suggested", "accepted", "edited", "rejected", "merged"] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];
export type RequirementType = "functional" | "non_functional";
export type NfrCategory = "performance" | "security" | "usability" | "reliability" | "other";

export type RequirementVersion = {
  version: number;
  statement: string;
  type: RequirementType;
  nfr_category: NfrCategory | null;
  actor: string;
  confidence: number | null; // AI confidence 0-1; null for versions written by a user
  ai_model: string | null; // "provider:model" or "rule-based"; null for versions written by a user
  origin: "ai" | "user";
  created_by_id: number | null;
  created_by_name: string | null; // null for AI versions and deleted users
  created_at: string;
};

export type RequirementSource = {
  message_id: number;
  source_sentence: string; // exactly as the client wrote it
  source: string;
  channel: string;
  author: string;
  sent_at: string;
  merged_from_id: number | null; // the requirement this sentence came from through a merge
  message_kind: "text" | "voice"; // "voice": the sentence comes from a transcribed voice note
};

export type Requirement = {
  id: number;
  code: string;
  origin: "ai" | "user";
  status: RequirementStatus;
  merged_into_id: number | null;
  reject_reason: string | null; // only while rejected
  created_at: string;
  updated_at: string;
  current: RequirementVersion;
  version_count: number;
  sources: RequirementSource[];
  quality_score: number | null; // 0-100; null until the first validation
  quality_failed: FailedCriterion[];
  module_name: string | null; // best-matching module
  module_score: number | null; // 0-1
  open_findings: number; // findings not rejected by a person
  has_issues: boolean; // open requirement with findings or failed criteria
  change_request_for: { id: number; code: string } | null; // the accepted requirement this one may change
  approval: Approval | null; // the approval in force (for the current version)
  open_high_findings: number; // approving over them needs a reason
  open_questions: number; // clarification questions not answered yet
  new_answers: number; // client answers the lead has not seen
  test_case_count: number; // test cases not rejected
  accepted_test_cases: number; // accepted or edited by a person
  test_cases_need_review: number; // written for an older version of the requirement
  task: RequirementTask | null; // Step 9: its task, once it was approved and grouped
};

export type RequirementDetail = Omit<Requirement, "sources"> & {
  sources: (RequirementSource & { message_text: string; has_audio: boolean; voice: VoiceInfo | null })[];
  versions: RequirementVersion[]; // oldest first
  findings: ValidationFinding[];
  questions: ClarificationQuestion[];
  answers: ClarificationAnswer[]; // the Q&A thread, oldest first
  proposals: Proposal[];
};

export type RequirementUpdate = {
  statement?: string;
  type?: RequirementType;
  nfr_category?: NfrCategory | null;
  actor?: string;
};

export type FailedCriterion = { criterion: string; points: number; reason: string };

export type FindingCategory =
  | "vague"
  | "missing_info"
  | "out_of_scope"
  | "module_alignment"
  | "duplicate"
  | "conflict"
  | "change_request";
// Findings about a pair of requirements: related_* is the other, older one
export const PAIR_CATEGORIES: readonly FindingCategory[] = ["duplicate", "conflict", "change_request"];
export type FindingSeverity = "low" | "medium" | "high";

export type ValidationFinding = {
  id: number;
  requirement_id: number;
  version: number; // the requirement version that was checked
  category: FindingCategory;
  rule: string;
  severity: FindingSeverity;
  reason: string;
  evidence: string; // the matched word or the client's sentence; for a pair, the other statement when checked
  related_requirement_id: number | null; // pair findings only
  related_code: string | null;
  related_statement: string | null; // the other requirement's current statement
  score: number | null; // similarity, or contradiction probability for a conflict (0-1)
  // Pair findings: "confirmed" when the AI checked the pair and agreed, "unconfirmed" when no AI answered
  confirmation: "confirmed" | "unconfirmed" | null;
  explanation: string | null; // the AI's one-sentence reason
  origin: "ai" | "user";
  status: "suggested" | "accepted" | "edited" | "rejected";
  created_at: string;
};

export type ValidateResult = {
  validated: number;
  with_issues: number;
  findings: number;
  similarity_unavailable_reason: string | null; // why duplicate / conflict checks could not run
};

export const SIMILARITY_UNAVAILABLE = "Similarity checks unavailable";

export const BULK_LIMIT = 200;
export type BulkAction = "accept" | "reject" | "undo";

export type BulkResult = {
  updated: Requirement[];
  skipped: { id: number; code: string; reason: string }[]; // merged, already in that status, nothing to undo
};

export type ExtractResult = {
  messages_processed: number;
  messages_small_talk: number;
  messages_remaining: number;
  requirements_created: number;
  llm_calls: number;
  rule_based_batches: number; // batches done with cue-word rules because no AI model answered
  notice: string | null; // "AI unavailable — used rule-based extraction." when rules were used
  ai_error: string | null; // why the AI was not used
  similarity_unavailable_reason: string | null; // why duplicate / conflict checks could not run
};

// ai_model of requirements found by the rule-based fallback (text = the client's sentence)
export const RULE_BASED_MODEL = "rule-based";
export const RULE_BASED_NOTICE = "AI unavailable — used rule-based extraction.";

// Reads messages not processed yet; force=true reads all again (only untouched AI suggestions are replaced)
export function extractRequirements(projectId: number | string, options: { force?: boolean } = {}) {
  return apiFetch<ExtractResult>(`/projects/${projectId}/requirements/extract`, {
    method: "POST",
    body: json({ force: options.force ?? false }),
  });
}

// Runs the validation rules on every requirement of the project
export function validateRequirements(projectId: number | string) {
  return apiFetch<ValidateResult>(`/projects/${projectId}/requirements/validate`, { method: "POST" });
}

export function listRequirements(
  projectId: number | string,
  filters: { status?: RequirementStatus; type?: RequirementType } = {},
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  return apiFetch<Requirement[]>(`/projects/${projectId}/requirements?${params}`);
}

// Every validation finding of the project (GET /requirements/findings); "rejected" ones a person dismissed
export function listFindings(projectId: number | string) {
  return apiFetch<(ValidationFinding & { status: "suggested" | "accepted" | "edited" | "rejected" })[]>(
    `/projects/${projectId}/requirements/findings`,
  );
}

export function getRequirement(projectId: number | string, id: number) {
  return apiFetch<RequirementDetail>(`/projects/${projectId}/requirements/${id}`);
}

// Saved as a new version; the older versions stay as they are
export function editRequirement(projectId: number | string, id: number, data: RequirementUpdate) {
  return apiFetch<RequirementDetail>(`/projects/${projectId}/requirements/${id}`, {
    method: "PATCH",
    body: json(data),
  });
}

function requirementAction(projectId: number | string, id: number, action: string, body?: unknown) {
  return apiFetch<RequirementDetail>(`/projects/${projectId}/requirements/${id}/${action}`, {
    method: "POST",
    body: body === undefined ? undefined : json(body),
  });
}

export function acceptRequirement(projectId: number | string, id: number) {
  return requirementAction(projectId, id, "accept");
}

export function rejectRequirement(projectId: number | string, id: number, reason: string) {
  return requirementAction(projectId, id, "reject", { reason });
}

// Takes back the last accept / reject: the status returns to what it was
export function undoRequirement(projectId: number | string, id: number) {
  return requirementAction(projectId, id, "undo");
}

// Rejected or merged back to "suggested"
export function restoreRequirement(projectId: number | string, id: number) {
  return requirementAction(projectId, id, "restore");
}

// Folds `otherIds` into `id`; their source sentences are kept on it
export function mergeRequirements(projectId: number | string, id: number, otherIds: number[]) {
  return requirementAction(projectId, id, "merge", { other_ids: otherIds });
}

export function bulkRequirements(projectId: number | string, ids: number[], action: BulkAction, reason?: string) {
  return apiFetch<BulkResult>(`/projects/${projectId}/requirements/bulk`, {
    method: "POST",
    body: json({ ids, action, reason }),
  });
}

// ---------- Approval ----------

export type Approval = {
  id: number;
  version: number;
  approved_by_name: string | null;
  approved_at: string;
  override_reason: string | null; // set when open High findings were approved over
  open_high_finding_ids: number[];
};

// Only accepted or edited requirements; with open High findings an override reason is needed
export function approveRequirement(projectId: number | string, id: number, overrideReason?: string) {
  return requirementAction(projectId, id, "approve", overrideReason ? { override_reason: overrideReason } : undefined);
}

export function unapproveRequirement(projectId: number | string, id: number) {
  return requirementAction(projectId, id, "unapprove");
}

// ---------- Clarifications ----------

// draft: in no active link; shared: in an active link; answered: the client answered it
export type QuestionState = "draft" | "shared" | "answered";

export type ClarificationQuestion = {
  id: number;
  requirement_id: number;
  requirement_code: string;
  finding_id: number | null; // null: written without a finding, or the finding was resolved by a re-validation
  finding_category: FindingCategory | null;
  finding_reason: string | null;
  text: string;
  origin: "ai" | "user";
  status: "suggested" | "edited" | "accepted" | "rejected";
  ai_model: string | null;
  state: QuestionState;
  answer_count: number;
  created_at: string;
  updated_at: string;
};

export type ClarificationAnswer = {
  id: number;
  question_id: number;
  question_text: string;
  requirement_id: number;
  link_id: number | null;
  text: string; // exactly as the client wrote it
  answered_at: string;
  seen_at: string | null; // null: new
};

export type Proposal = {
  id: number;
  requirement_id: number;
  based_on_version: number;
  answer_ids: number[];
  statement: string | null; // null when the AI found not enough information
  reason: string;
  not_enough_information: boolean;
  ai_model: string | null;
  origin: "ai" | "user";
  status: "suggested" | "accepted" | "edited" | "rejected";
  decided_at: string | null;
  version_id: number | null;
  created_at: string;
};

export type GenerateQuestionsResult = {
  created: number;
  items: { requirement_id: number; code: string; created: number; not_enough_information: boolean }[];
  error: string | null; // a later batch failed; the earlier questions were kept
};

export type LinkState = "active" | "expired" | "revoked" | "answered";

export type ClarificationLink = {
  id: number;
  state: LinkState;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  submitted_at: string | null;
  questions: { id: number; requirement_id: number; requirement_code: string; text: string }[];
};

// The only time the address is shown: just a hash of its token is stored
export type CreatedLink = ClarificationLink & { url: string };

export const MAX_LINK_QUESTIONS = 20;
export const MAX_QUESTION_CHARS = 300;
export const MAX_ANSWER_CHARS = 2000;

// Every open requirement whose findings have no question yet
export function generateAllQuestions(projectId: number | string) {
  return apiFetch<GenerateQuestionsResult>(`/projects/${projectId}/clarifications/generate`, { method: "POST" });
}

// This requirement's untouched AI questions are written again; edited, shared and answered ones stay
export function generateQuestions(projectId: number | string, requirementId: number) {
  return apiFetch<GenerateQuestionsResult>(`/projects/${projectId}/requirements/${requirementId}/questions/generate`, {
    method: "POST",
  });
}

export function listQuestions(projectId: number | string) {
  return apiFetch<ClarificationQuestion[]>(`/projects/${projectId}/clarifications/questions`);
}

export function addQuestion(projectId: number | string, requirementId: number, text: string, findingId?: number) {
  return apiFetch<ClarificationQuestion>(`/projects/${projectId}/requirements/${requirementId}/questions`, {
    method: "POST",
    body: json({ text, finding_id: findingId ?? null }),
  });
}

export function editQuestion(projectId: number | string, questionId: number, text: string) {
  return apiFetch<ClarificationQuestion>(`/projects/${projectId}/clarifications/questions/${questionId}`, {
    method: "PATCH",
    body: json({ text }),
  });
}

export function deleteQuestion(projectId: number | string, questionId: number) {
  return apiFetch<void>(`/projects/${projectId}/clarifications/questions/${questionId}`, { method: "DELETE" });
}

export function createLink(projectId: number | string, questionIds: number[]) {
  return apiFetch<CreatedLink>(`/projects/${projectId}/clarifications/links`, {
    method: "POST",
    body: json({ question_ids: questionIds }),
  });
}

export function listLinks(projectId: number | string) {
  return apiFetch<ClarificationLink[]>(`/projects/${projectId}/clarifications/links`);
}

export function revokeLink(projectId: number | string, linkId: number) {
  return apiFetch<ClarificationLink>(`/projects/${projectId}/clarifications/links/${linkId}/revoke`, {
    method: "POST",
  });
}

export function getUnseenAnswers(projectId: number | string) {
  return apiFetch<{ count: number }>(`/projects/${projectId}/clarifications/unseen`);
}

export function markAnswersSeen(projectId: number | string, requirementId: number) {
  return requirementAction(projectId, requirementId, "answers/seen");
}

// The AI proposes an updated statement from the answers not used yet
export function proposeUpdate(projectId: number | string, requirementId: number) {
  return requirementAction(projectId, requirementId, "proposals");
}

// statement: the lead's edited text; omitted to accept the AI's text as it is
export function acceptProposal(
  projectId: number | string,
  requirementId: number,
  proposalId: number,
  statement?: string,
) {
  return requirementAction(
    projectId,
    requirementId,
    `proposals/${proposalId}/accept`,
    statement ? { statement } : undefined,
  );
}

export function rejectProposal(projectId: number | string, requirementId: number, proposalId: number) {
  return requirementAction(projectId, requirementId, `proposals/${proposalId}/reject`);
}

// ---------- Acceptance criteria and test cases ----------

export const ITEM_STATUSES = ["suggested", "accepted", "edited", "rejected"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export const TEST_CASE_TYPES = ["positive", "negative", "edge"] as const;
export type TestCaseType = (typeof TEST_CASE_TYPES)[number];

export type CriterionVersion = {
  version: number;
  text: string;
  origin: "ai" | "user";
  created_by_name: string | null;
  created_at: string;
};

export type AcceptanceCriterion = {
  id: number;
  requirement_id: number;
  code: string; // AC-1, AC-2 ... within the requirement
  text: string;
  origin: "ai" | "user";
  status: ItemStatus;
  needs_review: boolean; // the requirement changed after it was written
  requirement_version: number;
  ai_model: string | null;
  test_case_count: number; // test cases (not rejected) that verify it
  versions: CriterionVersion[]; // oldest first
  created_at: string;
  updated_at: string;
};

export type TestCaseVersion = {
  version: number;
  title: string;
  type: TestCaseType;
  given: string;
  when: string;
  then: string;
  criterion_id: number | null;
  origin: "ai" | "user";
  created_by_name: string | null;
  created_at: string;
};

export type TestCase = Omit<TestCaseVersion, "version" | "created_by_name"> & {
  id: number;
  requirement_id: number;
  code: string; // TC-1, TC-2 ... within the requirement
  criterion_code: string | null; // null: none, or removed by a regeneration
  criterion_status: ItemStatus | null;
  status: ItemStatus;
  needs_review: boolean;
  requirement_version: number;
  ai_model: string | null;
  versions: TestCaseVersion[]; // oldest first
  created_at: string;
  updated_at: string;
};

export type TestCaseGroup = {
  requirement: { id: number; code: string; statement: string; version: number; status: string; approved: boolean };
  criteria: AcceptanceCriterion[];
  test_cases: TestCase[];
};

export type GenerateTestCasesResult = {
  created_test_cases: number;
  created_criteria: number;
  items: {
    requirement_id: number;
    code: string;
    created_test_cases: number;
    created_criteria: number;
    not_enough_information: boolean;
    reason: string;
  }[];
  skipped: string[]; // not reached before the time limit: run again
  error: string | null; // a later call failed; the earlier results were kept
};

export type TestCaseFilters = {
  status?: ItemStatus;
  type?: TestCaseType;
  requirement_id?: number;
  needs_review?: boolean;
};

export type TestCaseInput = {
  title: string;
  type: TestCaseType;
  given: string;
  when: string;
  then: string;
  criterion_id: number | null;
};

// This requirement's untouched AI suggestions are written again; reviewed and hand-written ones stay
export function generateTestCases(projectId: number | string, requirementId: number) {
  return apiFetch<GenerateTestCasesResult>(`/projects/${projectId}/requirements/${requirementId}/test-cases/generate`, {
    method: "POST",
  });
}

// Approved requirements with no test cases yet, or with untouched suggestions written for an older version
export function generateAllTestCases(projectId: number | string) {
  return apiFetch<GenerateTestCasesResult>(`/projects/${projectId}/test-cases/generate`, { method: "POST" });
}

export function listTestCases(projectId: number | string, filters: TestCaseFilters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const query = params.toString();
  return apiFetch<TestCaseGroup[]>(`/projects/${projectId}/test-cases${query ? `?${query}` : ""}`);
}

export function addTestCase(projectId: number | string, requirementId: number, data: TestCaseInput) {
  return apiFetch<TestCaseGroup>(`/projects/${projectId}/requirements/${requirementId}/test-cases`, {
    method: "POST",
    body: json(data),
  });
}

// Saved as a new version written by you
export function editTestCase(projectId: number | string, testCaseId: number, data: TestCaseInput) {
  return apiFetch<TestCaseGroup>(`/projects/${projectId}/test-cases/${testCaseId}`, {
    method: "PATCH",
    body: json(data),
  });
}

export function reviewTestCase(projectId: number | string, testCaseId: number, action: "accept" | "reject") {
  return apiFetch<TestCaseGroup>(`/projects/${projectId}/test-cases/${testCaseId}/${action}`, { method: "POST" });
}

export function addCriterion(projectId: number | string, requirementId: number, text: string) {
  return apiFetch<TestCaseGroup>(`/projects/${projectId}/requirements/${requirementId}/criteria`, {
    method: "POST",
    body: json({ text }),
  });
}

export function editCriterion(projectId: number | string, criterionId: number, text: string) {
  return apiFetch<TestCaseGroup>(`/projects/${projectId}/criteria/${criterionId}`, {
    method: "PATCH",
    body: json({ text }),
  });
}

export function reviewCriterion(projectId: number | string, criterionId: number, action: "accept" | "reject") {
  return apiFetch<TestCaseGroup>(`/projects/${projectId}/criteria/${criterionId}/${action}`, { method: "POST" });
}

// A plain link: the browser downloads the file through the same-origin backend route
export function testCaseExportUrl(projectId: number | string, format: "csv" | "pdf") {
  return `/api/backend/projects/${projectId}/test-cases/export.${format}`;
}

// ---------- Tasks (Step 9) ----------

export const TASK_STATUSES = ["suggested", "assigned", "in_progress", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  suggested: "Not assigned",
  assigned: "Assigned",
  in_progress: "In progress",
  done: "Done",
};

export type RequirementTask = {
  id: number;
  code: string; // T-001
  status: TaskStatus;
  assignee_name: string | null;
  needs_review: boolean;
};

export type MemberRef = { id: number; name: string };

export type TaskSuggestion = {
  member: MemberRef | null;
  alternative: MemberRef | null; // the second best
  reason: string; // e.g. "Python, FastAPI skills; 2 open tasks"
  score: number | null;
  status: "suggested" | "accepted" | "changed" | "rejected";
};

export type Task = {
  id: number;
  code: string;
  group_id: number;
  status: TaskStatus;
  requirement: {
    id: number;
    code: string;
    statement: string;
    version: number;
    approved: boolean;
    module_name: string | null;
  };
  test_cases: { total: number; accepted: number; codes: string[] };
  grouping_reason: string;
  group_origin: "ai" | "user"; // "user" after the lead moved it
  assignee: MemberRef | null; // set only by the lead
  suggestion: TaskSuggestion | null;
  needs_review: boolean;
  needs_review_reason: string | null;
  requirement_version: number;
  jira_issue_key: string | null;
  jira_url: string | null;
  created_at: string;
  updated_at: string;
};

export type TaskGroup = {
  id: number;
  name: string;
  kind: "module" | "cluster" | "unmatched";
  module_name: string | null;
  reason: string;
  origin: "ai" | "user";
  status: "suggested" | "accepted" | "edited";
  ai_model: string | null; // "rule-based" when named from the most frequent words
  tasks: Task[];
};

export type MemberWorkload = {
  member: { id: number; name: string; role: Role; skills: string[] };
  assigned: number;
  in_progress: number;
  done: number;
  pending_suggestions: number;
};

export type TaskBoard = {
  groups: TaskGroup[];
  workload: MemberWorkload[];
  modules: string[];
  total_tasks: number;
  jira: { configured: boolean; project_key: string | null; issue_type: string; missing_env: string[] };
};

export type TaskFilters = { member_id?: string; status?: TaskStatus | ""; module?: string; needs_review?: boolean };

export type GroupResult = {
  created_tasks: number;
  created_groups: number;
  suggested: number;
  items: { task_code: string; requirement_code: string; group_name: string; reason: string }[];
  notices: string[];
};

export type JiraPushResult = {
  pushed: { task_id: number; code: string; key: string }[];
  skipped: { task_id: number; code: string; reason: string }[];
  error: string | null;
};

export function listTasks(projectId: number | string, filters: TaskFilters = {}) {
  const params = new URLSearchParams();
  if (filters.member_id) params.set("member_id", filters.member_id);
  if (filters.status) params.set("status", filters.status);
  if (filters.module) params.set("module", filters.module);
  if (filters.needs_review) params.set("needs_review", "true");
  const query = params.toString();
  return apiFetch<TaskBoard>(`/projects/${projectId}/tasks${query ? `?${query}` : ""}`);
}

export function groupRequirements(projectId: number | string) {
  return apiFetch<GroupResult>(`/projects/${projectId}/tasks/group`, { method: "POST" });
}

export function suggestAssignees(projectId: number | string) {
  return apiFetch<{ suggested: number; notices: string[] }>(`/projects/${projectId}/tasks/suggest`, { method: "POST" });
}

export function acceptAllSuggestions(projectId: number | string) {
  return apiFetch<{ accepted: number; skipped_needs_review: number }>(
    `/projects/${projectId}/tasks/accept-suggestions`,
    { method: "POST" },
  );
}

export function acceptSuggestion(projectId: number | string, taskId: number) {
  return apiFetch<Task>(`/projects/${projectId}/tasks/${taskId}/suggestion/accept`, { method: "POST" });
}

export function rejectSuggestion(projectId: number | string, taskId: number) {
  return apiFetch<Task>(`/projects/${projectId}/tasks/${taskId}/suggestion/reject`, { method: "POST" });
}

export function suggestAgain(projectId: number | string, taskId: number) {
  return apiFetch<Task>(`/projects/${projectId}/tasks/${taskId}/suggest`, { method: "POST" });
}

export function assignTask(projectId: number | string, taskId: number, memberId: number) {
  return apiFetch<Task>(`/projects/${projectId}/tasks/${taskId}/assign`, {
    method: "POST",
    body: json({ member_id: memberId }),
  });
}

export function updateTask(projectId: number | string, taskId: number, data: { status?: TaskStatus; group_id?: number }) {
  return apiFetch<Task>(`/projects/${projectId}/tasks/${taskId}`, { method: "PATCH", body: json(data) });
}

export function markTaskReviewed(projectId: number | string, taskId: number) {
  return apiFetch<Task>(`/projects/${projectId}/tasks/${taskId}/reviewed`, { method: "POST" });
}

export function renameTaskGroup(projectId: number | string, groupId: number, name: string) {
  return apiFetch<TaskGroup>(`/projects/${projectId}/task-groups/${groupId}`, {
    method: "PATCH",
    body: json({ name }),
  });
}

// Creates Jira issues: only ever called from the push dialog's button
export function pushTasksToJira(projectId: number | string, taskIds: number[]) {
  return apiFetch<JiraPushResult>(`/projects/${projectId}/tasks/jira-push`, {
    method: "POST",
    body: json({ task_ids: taskIds }),
  });
}

export function taskExportUrl(projectId: number | string) {
  return `/api/backend/projects/${projectId}/tasks/export.csv`;
}

// ---------- Repository and traceability (Step 10) ----------

export type AnalysisResult = {
  head_sha: string;
  head_changed: boolean;
  new_commits: number;
  commit_files_pending: number;
  pulls_updated: number;
  files: number;
  python_files: number;
  test_functions: number;
  explicit_added: number;
  suggested_added: number;
  dismissed: number;
  unchecked: number;
  rate_limit_remaining: number | null;
  github_requests: number;
  notices: string[];
  // Step 11: the change detection run made after the analysis
  drift_run_id?: number | null;
  drift_open?: number;
  drift_high?: number;
};

export type Repo = {
  full_name: string;
  owner: string;
  name: string;
  url: string;
  default_branch: string;
  private: boolean;
  head_sha: string | null;
  last_analyzed_at: string | null;
  last_result: AnalysisResult | null;
  token_configured: boolean;
};

// The GitHub token itself never reaches the browser: only whether it is set
export type RepoState = { repo: Repo | null; token_configured: boolean };

export type RepoCommit = {
  sha: string;
  title: string;
  author: string;
  committed_at: string | null;
  files: string[];
  files_fetched: boolean;
  url: string;
};

export type RepoPull = { number: number; title: string; state: string; merged: boolean; author: string; head_ref: string; url: string };

export type RepoSnapshot = {
  commit_sha: string | null;
  file_count: number;
  python_files: number;
  test_functions: number;
  truncated: boolean;
  python: { path: string; kind: "code" | "test"; tests: number; url: string; parse_error: string | null }[];
  commits: RepoCommit[];
  pulls: RepoPull[];
};

export const COVERAGE_LEVELS = ["not_started", "code_only", "tests_only", "code_and_tests", "verified"] as const;
export type Coverage = (typeof COVERAGE_LEVELS)[number];
export const COVERAGE_LABELS: Record<Coverage, string> = {
  not_started: "Not started",
  code_only: "Code only",
  tests_only: "Tests only",
  code_and_tests: "Code + tests",
  verified: "Verified",
};

export type LinkType = "implements" | "verifies";
export type TargetType = "file" | "commit" | "pr" | "test_file" | "test_function";
export const TARGET_TYPE_LABELS: Record<TargetType, string> = {
  file: "Code file",
  commit: "Commit",
  pr: "Pull request",
  test_file: "Test file",
  test_function: "Test",
};

export type TraceLink = {
  id: number;
  link_type: LinkType;
  target_type: TargetType;
  target_key: string;
  target_label: string;
  target_detail: string | null;
  url: string;
  origin: "explicit" | "ai" | "user";
  status: "suggested" | "accepted" | "rejected";
  confidence: number | null;
  similarity: number | null;
  reason: string;
  evidence: string | null;
  ai_model: string | null;
  llm_checked: boolean;
  live: boolean;
  present: boolean;
  test_cases: string[];
  decided_by: string | null;
  decided_at: string | null;
};

export type TraceRow = {
  requirement: { id: number; code: string; statement: string; module_name: string | null };
  coverage: Coverage;
  coverage_reason: string;
  criteria: { code: string; text: string; covered: boolean; test_cases: string[] }[];
  pending: number;
  implements: TraceLink[];
  verifies: TraceLink[];
  // Step 11: findings of the current change detection run that are not dismissed
  drift: DriftBadge | null;
};

export type TraceMatrix = {
  repo: Repo | null;
  summary: { total: number; counts: Record<Coverage, number>; pending: number };
  modules: string[];
  rows: TraceRow[];
};

export type TraceFilters = { module?: string; coverage?: Coverage | ""; link_type?: LinkType | ""; pending?: boolean };

export type RecoverResult = {
  explicit_added: number;
  suggested_added: number;
  dismissed: number;
  unchecked: number;
  notices: string[];
};

export type LinkTarget = {
  target_type: TargetType;
  link_type: LinkType;
  key: string;
  label: string;
  detail: string | null;
  url: string;
};

export function getRepo(projectId: number | string) {
  return apiFetch<RepoState>(`/projects/${projectId}/repo`);
}

export function connectRepo(projectId: number | string, repository: string) {
  return apiFetch<RepoState>(`/projects/${projectId}/repo`, { method: "PUT", body: json({ repository }) });
}

export function disconnectRepo(projectId: number | string) {
  return apiFetch<void>(`/projects/${projectId}/repo`, { method: "DELETE" });
}

export function analyzeRepo(projectId: number | string) {
  return apiFetch<AnalysisResult>(`/projects/${projectId}/repo/analyze`, { method: "POST" });
}

export function getRepoSnapshot(projectId: number | string) {
  return apiFetch<RepoSnapshot>(`/projects/${projectId}/repo/snapshot`);
}

export function getTrace(projectId: number | string, filters: TraceFilters = {}) {
  const params = new URLSearchParams();
  if (filters.module) params.set("module", filters.module);
  if (filters.coverage) params.set("coverage", filters.coverage);
  if (filters.link_type) params.set("link_type", filters.link_type);
  if (filters.pending) params.set("pending", "true");
  const query = params.toString();
  return apiFetch<TraceMatrix>(`/projects/${projectId}/trace${query ? `?${query}` : ""}`);
}

export function recoverLinks(projectId: number | string) {
  return apiFetch<RecoverResult>(`/projects/${projectId}/trace/recover`, { method: "POST" });
}

export function confirmLink(projectId: number | string, linkId: number) {
  return apiFetch<TraceLink>(`/projects/${projectId}/trace/links/${linkId}/confirm`, { method: "POST" });
}

export function rejectLink(projectId: number | string, linkId: number) {
  return apiFetch<TraceLink>(`/projects/${projectId}/trace/links/${linkId}/reject`, { method: "POST" });
}

export function addLink(projectId: number | string, requirementId: number, targetType: TargetType, targetKey: string) {
  return apiFetch<TraceLink>(`/projects/${projectId}/trace/links`, {
    method: "POST",
    body: json({ requirement_id: requirementId, target_type: targetType, target_key: targetKey }),
  });
}

export function searchTargets(projectId: number | string, q: string, targetType?: TargetType) {
  const params = new URLSearchParams({ q });
  if (targetType) params.set("target_type", targetType);
  return apiFetch<LinkTarget[]>(`/projects/${projectId}/trace/targets?${params}`);
}

export function getRequirementTrace(projectId: number | string, requirementId: number) {
  return apiFetch<TraceRow>(`/projects/${projectId}/trace/requirements/${requirementId}`);
}

export function traceExportUrl(projectId: number | string) {
  return `/api/backend/projects/${projectId}/trace/export.csv`;
}

// ---------- Change impact, drift and risk findings (Step 11) ----------
// (AnalysisResult above is the repository analysis; these are the comparison of two analysed commits.)

export type DriftBadge = { count: number; open: number; severity: FindingSeverity; finding_id: number };

export const DRIFT_CATEGORIES = [
  "requirement_drift",
  "code_drift",
  "test_gap",
  "broken_link",
  "dependency_change",
  "wide_impact",
  "critical_change",
  "traceability_gap",
] as const;
export type DriftCategory = (typeof DRIFT_CATEGORIES)[number];
export const DRIFT_CATEGORY_LABELS: Record<DriftCategory, string> = {
  requirement_drift: "Requirement drift",
  code_drift: "Code drift",
  test_gap: "Test gap",
  broken_link: "Broken link",
  dependency_change: "Dependency change",
  wide_impact: "Wide impact",
  critical_change: "Critical change",
  traceability_gap: "Traceability gap",
};

export const DRIFT_STATUSES = ["open", "acknowledged", "dismissed"] as const;
export type DriftStatus = (typeof DRIFT_STATUSES)[number];
export const DRIFT_STATUS_LABELS: Record<DriftStatus, string> = {
  open: "Open",
  acknowledged: "Acknowledged",
  dismissed: "Dismissed",
};

export type ChangedFile = {
  path: string;
  change: string; // added | modified | deleted | renamed | unchanged | missing | source
  kind?: string | null;
  old_path?: string | null;
  content_changed?: boolean | null;
};

export type ChangedFunction = {
  path: string;
  qualname: string;
  kind: string; // function | class | test
  change: string;
  old_qualname?: string | null;
  old_path?: string | null;
  line?: number | null;
};

export type AffectedComponent = { path: string; module: string; kind: string; depth: number; via: string; source: string };

export type DriftEvidence = {
  requirement: { id: number; code: string; version: number; statement: string } | null;
  base_sha: string | null;
  head_sha: string | null;
  files: ChangedFile[];
  functions: ChangedFunction[];
  commits: string[];
  links: { id: number; target_type: string; key: string }[];
  tests: { key: string; changed: boolean }[];
  affected: AffectedComponent[];
  affected_count: number | null;
  renamed_to: string | null;
  requirement_changed_at: string | null;
  code_last_changed_at: string | null;
};

export type DriftFinding = {
  id: number;
  run_id: number;
  category: DriftCategory;
  rule: string;
  severity: FindingSeverity;
  risk_rules: string[];
  title: string;
  message: string;
  recommended_check: string;
  requirement_id: number | null;
  evidence: DriftEvidence;
  origin: string;
  status: DriftStatus;
  note: string | null;
  evidence_changed: boolean;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ChangeImpact = {
  depth: number;
  files: ChangedFile[];
  functions: ChangedFunction[];
  affected: AffectedComponent[];
  requirements: { id: number; code: string; direct: boolean; paths: string[] }[];
  dependency_files: string[];
  counts: Record<string, number>;
};

export type AnalysisRun = {
  id: number;
  base_sha: string | null;
  head_sha: string;
  base_title: string | null;
  head_title: string | null;
  trigger: "analyze" | "manual";
  created_at: string;
  updated_at: string;
  repo_url: string;
  impact: ChangeImpact;
  summary: {
    total?: number;
    by_severity?: Record<FindingSeverity, number>;
    by_status?: Record<DriftStatus, number>;
    by_category?: Partial<Record<DriftCategory, number>>;
  };
  notices: string[];
  findings: DriftFinding[];
};

export type AnalysedCommit = {
  sha: string;
  title: string | null;
  committed_at: string | null;
  analyzed_at: string;
  current_parser: boolean;
  is_head: boolean;
};

export type RuleId =
  | "requirement_drift"
  | "code_drift"
  | "test_gap"
  | "broken_link"
  | "untested_change"
  | "critical_path"
  | "wide_impact"
  | "approved_requirement"
  | "dependency_change"
  | "unlinked_change";

export type RuleInfo = {
  id: RuleId;
  kind: "drift" | "severity" | "finding" | "both";
  label: string;
  description: string;
  severity: FindingSeverity | null;
};

export type RuleSettings = {
  disabled: RuleId[];
  impact_depth: number;
  wide_impact_threshold: number;
  critical_paths: string[];
};

export type AnalysisOverview = {
  repo: Repo | null;
  snapshots: AnalysedCommit[];
  run: AnalysisRun | null;
  settings: RuleSettings & { rules: RuleInfo[] };
};

export function getAnalysis(projectId: number | string) {
  return apiFetch<AnalysisOverview>(`/projects/${projectId}/analysis`);
}

export function runAnalysis(projectId: number | string, baseSha?: string | null, headSha?: string | null) {
  return apiFetch<AnalysisRun>(`/projects/${projectId}/analysis/run`, {
    method: "POST",
    body: json({ base_sha: baseSha || null, head_sha: headSha || null }),
  });
}

export function decideFinding(
  projectId: number | string,
  findingId: number,
  action: "acknowledge" | "dismiss" | "reopen",
  note?: string | null,
) {
  return apiFetch<DriftFinding>(`/projects/${projectId}/analysis/findings/${findingId}/${action}`, {
    method: "POST",
    body: json({ note: note ?? null }),
  });
}

export function saveAnalysisSettings(projectId: number | string, settings: RuleSettings) {
  return apiFetch<RuleSettings & { rules: RuleInfo[] }>(`/projects/${projectId}/analysis/settings`, {
    method: "PUT",
    body: json(settings),
  });
}

// ---------- The client's clarification page (no login) ----------

export type PublicClarification = {
  project_name: string;
  expires_at: string;
  questions: { id: number; text: string }[];
};

// Straight through the backend route without apiFetch's 401 redirect: the client has no account
export function getPublicClarification(token: string) {
  return request<PublicClarification>(`/api/backend/public/clarify/${encodeURIComponent(token)}`);
}

export function submitClarificationAnswers(token: string, answers: { question_id: number; text: string }[]) {
  return request<{ answered: number }>(`/api/backend/public/clarify/${encodeURIComponent(token)}/answers`, {
    method: "POST",
    body: json({ answers }),
  });
}
