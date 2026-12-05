import { toast } from "sonner";
import { useAuthStore, getAccessToken } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

const API_URL =
  (import.meta.env.VITE_BACKEND_URL as string | undefined) ??
  (import.meta.env.VITE_API_URL as string | undefined) ??
  "";

if (!API_URL) {
  console.error(
    "[Lampcode] VITE_BACKEND_URL is not set — all API calls will fail. " +
    "Set this env var in Vercel (Settings → Environment Variables → Production) and redeploy.",
  );
}

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

type ApiOptions = RequestInit & {
  /** Suppress the automatic error toast. */
  silent?: boolean;
  /** Override base URL (defaults to VITE_API_URL). */
  baseUrl?: string;
};

/**
 * Fetch wrapper that sends cookies (credentials: 'include') for Better Auth
 * sessions, redirects to /login on 401, and surfaces errors via toast notifications.
 */
export async function api<T = unknown>(path: string, options: ApiOptions = {}): Promise<T> {
  const { silent, baseUrl, headers, ...rest } = options;
  const h = new Headers(headers);
  if (rest.body && !h.has("Content-Type") && !(rest.body instanceof FormData)) {
    h.set("Content-Type", "application/json");
  }

  const url = path.startsWith("http") ? path : `${baseUrl ?? API_URL}${path}`;

  // Attach Supabase access token if available
  const token = await getAccessToken();
  if (token && !h.has("Authorization")) {
    h.set("Authorization", `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(url, { ...rest, headers: h });
  } catch (err) {
    if (!silent) toast.error("Network error. Please try again.");
    throw err;
  }

  // A 401 is not proof the user is signed out — most often it means we sent no
  // credentials. On a fresh tab, getAccessToken() reads the session while
  // Supabase is still restoring it from storage (or mid token-refresh) and
  // returns null, so the request above goes out with no Authorization header at
  // all. Signing out on that first 401 is what made reopening a tab bounce
  // people to /login at random, and it threw away a perfectly valid session.
  //
  // So: ask Supabase to settle the session and retry once. Only a 401 on a
  // request that DID carry a token means the session is genuinely dead.
  if (res.status === 401) {
    // 401 can happen for two reasons:
    // 1. We sent no token (still restoring from storage on fresh tab)
    // 2. We sent an expired token (1-hour JWT lifetime elapsed)
    // In both cases, ask Supabase to refresh/restore the session and retry once.
    try {
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      const freshToken = refreshed?.session?.access_token;
      if (!refreshErr && freshToken) {
        h.set("Authorization", `Bearer ${freshToken}`);
        try {
          res = await fetch(url, { ...rest, headers: h });
        } catch (err) {
          if (!silent) toast.error("Network error. Please try again.");
          throw err;
        }
      }
    } catch {
      // refresh attempt failed
    }

    if (res.status === 401) {
      // Check if Supabase still has an active session before clobbering state
      const { data: sessionData } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      if (!sessionData?.session) {
        useAuthStore.getState().signOut();
        if (
          typeof window !== "undefined" &&
          window.location.pathname !== "/" &&
          !window.location.pathname.startsWith("/login")
        ) {
          window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`;
        }
      }
      throw new ApiError("Unauthorized", 401);
    }
  }

  const contentType = res.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  const payload = isJson ? await res.json().catch(() => null) : await res.text().catch(() => null);

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    if (typeof payload === "string" && payload) {
      message = payload;
    } else if (isJson && payload && typeof payload === "object") {
      const record = payload as Record<string, unknown>;
      if (typeof record["message"] === "string" && record["message"]) {
        message = record["message"];
      } else {
        const nestedError = record["error"];
        if (typeof nestedError === "string" && nestedError) {
          message = nestedError;
        } else if (nestedError && typeof nestedError === "object") {
          const nestedMessage = (nestedError as Record<string, unknown>)["message"];
          if (typeof nestedMessage === "string" && nestedMessage) message = nestedMessage;
        }
      }
    }
    if (!silent) toast.error(message);
    throw new ApiError(message, res.status, payload);
  }

  return payload as T;
}

export const apiGet = <T = unknown>(path: string, opts?: ApiOptions) =>
  api<T>(path, { ...opts, method: "GET" });
export const apiPost = <T = unknown>(path: string, body?: unknown, opts?: ApiOptions) =>
  api<T>(path, { ...opts, method: "POST", body: body == null ? undefined : JSON.stringify(body) });
export const apiPut = <T = unknown>(path: string, body?: unknown, opts?: ApiOptions) =>
  api<T>(path, { ...opts, method: "PUT", body: body == null ? undefined : JSON.stringify(body) });
export const apiPatch = <T = unknown>(path: string, body?: unknown, opts?: ApiOptions) =>
  api<T>(path, { ...opts, method: "PATCH", body: body == null ? undefined : JSON.stringify(body) });
export const apiDelete = <T = unknown>(path: string, opts?: ApiOptions) =>
  api<T>(path, { ...opts, method: "DELETE" });

// ── Clarification types ───────────────────────────────────────────────────────

export type ClarifyQuestion = {
  id: string;
  heading: string;
  reason: string;
  question: string;
  options: string[];
  allowMultiple: boolean;
  allowCustom: boolean;
};

export type ClarifyResponse = {
  needsClarification: boolean;
  questions: ClarifyQuestion[];
};

export type QuestionAnswer = {
  questionId: string;
  selected: string[];
  custom?: string;
};

export async function clarifyPrompt(prompt: string, projectId: string): Promise<ClarifyResponse> {
  return apiPost<ClarifyResponse>("/api/build/clarify", { prompt, projectId });
}

// ── MCP Connection helpers ────────────────────────────────────────────────────

export type ConnectedMcp = { providerSlug: string; connectedAt: string };

export async function getConnectedMcps(): Promise<ConnectedMcp[]> {
  const res = await apiGet<{ connected: ConnectedMcp[] }>("/api/integrations/mcp");
  return res.connected;
}

export async function connectMcp(slug: string, creds: Record<string, string>): Promise<void> {
  await apiPost(`/api/integrations/mcp/${slug}/connect`, { creds });
}

export async function disconnectMcp(slug: string): Promise<void> {
  await apiDelete(`/api/integrations/mcp/${slug}`);
}

// ── Importing code that already exists ───────────────────────────────────────

/**
 * The three doors into analysis, from the frontend's side.
 *
 * The backend has one HTTP route and two tool paths, which is not an oversight
 * but the shape of the problem. A GitHub repository — whether reached through
 * the user's connected account or as a public URL — is fetched by the SERVER
 * inside an agent turn, because that is where the files have somewhere to go:
 * a turn's analysis set. An HTTP request has no turn. So a URL import does not
 * post a repository anywhere; it creates the project and asks the assistant to
 * look at the repository, and the assistant's `ingest_repo` tool does the
 * fetching.
 *
 * An archive is different. The bytes are on the user's machine, so they have
 * to be uploaded before any turn can see them, and that is the one route.
 */

export type ProjectSummary = { id: string; name: string; slug?: string };

export async function createProject(name: string, description?: string): Promise<ProjectSummary> {
  const res = await apiPost<{ project?: ProjectSummary } | ProjectSummary>("/api/projects", {
    name,
    mode: "fast" as const,
    ...(description ? { description } : {}),
  });
  const wrapped = (res as { project?: ProjectSummary }).project;
  return wrapped ?? (res as ProjectSummary);
}

export type IngestUploadResult = {
  ok: true;
  written: number;
  refusedCount: number;
  /** Named, not just counted — a member refused for escaping the destination is
   *  something the uploader should see. */
  refused: string[];
  next: string;
};

/**
 * Upload an archive into a project.
 *
 * Sent as FormData deliberately, and NOT through `apiPost`, which would
 * `JSON.stringify` the body and post the string `"[object FormData]"`. `api()`
 * already leaves the Content-Type unset for a FormData body so the browser can
 * set the multipart boundary itself; setting it by hand omits the boundary and
 * the server cannot parse the body.
 *
 * The field name is `file`, which is what the route requires.
 */
export async function uploadProjectArchive(
  projectId: string,
  file: File,
): Promise<IngestUploadResult> {
  const form = new FormData();
  form.append("file", file);
  return api<IngestUploadResult>(`/api/projects/${projectId}/ingest`, {
    method: "POST",
    body: form,
  });
}

/** Mirrors MAX_UPLOAD_BYTES in the backend's ingest route. Checked here too so
 *  a 70 MB file is refused before it is uploaded rather than after. */
export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

/** Archive formats the sandbox-side extractor handles. */
export const ACCEPTED_ARCHIVE_EXTENSIONS = [".zip", ".tar", ".tar.gz", ".tgz"] as const;

export function archiveRejectionReason(file: File): string | null {
  const name = file.name.toLowerCase();
  if (!ACCEPTED_ARCHIVE_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    return `${file.name} is not an archive. Zip the project folder and upload the .zip (or a .tar.gz).`;
  }
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_ARCHIVE_BYTES) {
    return `That archive is ${Math.round(file.size / 1024 / 1024)} MB; the limit is ${MAX_ARCHIVE_BYTES / 1024 / 1024} MB. Most of the size is usually node_modules or .git — delete those before zipping.`;
  }
  return null;
}

/** The URL shapes the backend's host-locked parser accepts. Checked here so a
 *  GitLab or Bitbucket URL is explained rather than silently failing later. */
const GITHUB_URL_RE =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/\s]+))?\/?$/;

export type ParsedRepoUrl = { owner: string; repo: string; ref?: string };

export function parseGitHubUrl(input: string): ParsedRepoUrl | null {
  const match = GITHUB_URL_RE.exec(input.trim());
  if (!match) return null;
  const [, owner, repo, ref] = match;
  if (!owner || !repo) return null;
  return { owner, repo, ...(ref ? { ref } : {}) };
}

/**
 * Send one message into a project and return the session it started.
 *
 * Deliberately the same `/api/build/fast` entry `PromptComposer` posts to,
 * rather than a second endpoint for analysis. The backend classifies intent
 * when the request arrives: "explain this code and find any bugs" is a `query`
 * and takes the cheap path, while "build me a fitness tracker" is a build. One
 * door, and the server decides — which means an import cannot drift out of
 * step with how a normal message is handled.
 *
 * The response shape is read defensively because the backend wraps it as
 * `{ session: { sessionId } }` and has used flatter shapes before; the composer
 * reads it the same way, and this follows that rather than inventing a second
 * convention.
 */
export async function startAnalysis(
  projectId: string,
  prompt: string,
): Promise<string | undefined> {
  const res = await apiPost<Record<string, unknown>>("/api/build/fast", {
    project_id: projectId,
    prompt,
  });
  const session = res?.["session"] as Record<string, unknown> | undefined;
  const id =
    session?.["sessionId"] ?? session?.["session_id"] ?? res?.["sessionId"] ?? res?.["session_id"];
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

/* ────────────────────────────────────────────────────────────────────────────
 *  Project keys — the credentials a project's own tools may use
 *
 *  The builder can write a small tool for a job no built-in tool covers, which
 *  is the alternative to asking the user to connect and pay for a third-party
 *  integration. Such a tool declares the HOST it may reach and the NAME of a
 *  credential — never a value — and the build waits for approval before it
 *  runs. These four calls are the only way a value gets stored.
 *
 *  Note what is missing: there is no "get value". The server's list endpoint
 *  returns names and dates only, by design, so nothing in this app can read a
 *  stored value back. Replacing one means deleting it and adding it again.
 * ──────────────────────────────────────────────────────────────────────────── */

export interface ProjectKey {
  id: string;
  key: string;
  environment: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** Names and dates only — never values. */
export async function listProjectKeys(
  projectId: string,
  environment = "production",
): Promise<ProjectKey[]> {
  const res = await apiGet<{ vars?: ProjectKey[] }>(
    `/api/projects/${projectId}/env?environment=${environment}`,
    { silent: true },
  );
  return Array.isArray(res?.vars) ? res.vars : [];
}

/** 409 when the name already exists in this environment — the caller says so. */
export async function addProjectKey(
  projectId: string,
  key: string,
  value: string,
  environment = "production",
): Promise<void> {
  await apiPost(`/api/projects/${projectId}/env`, { key, value, environment }, { silent: true });
}

export async function updateProjectKey(
  projectId: string,
  key: string,
  value: string,
  environment = "production",
): Promise<void> {
  await apiPatch(`/api/projects/${projectId}/env/${encodeURIComponent(key)}`, {
    value,
    environment,
  });
}

export async function deleteProjectKey(
  projectId: string,
  key: string,
  environment = "production",
): Promise<void> {
  await apiDelete(
    `/api/projects/${projectId}/env/${encodeURIComponent(key)}?environment=${environment}`,
  );
}
