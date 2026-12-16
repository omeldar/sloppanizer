import type { IssueState } from "@organizer/shared";
import type { Ctx } from "./context.ts";
import { getTodo } from "./todos.ts";

/**
 * The state of GitHub and GitLab issues, pull requests and merge requests a todo links to (S5#20).
 *
 * Only links that parse as an issue or pull/merge request on github.com, gitlab.com or a GitLab host
 * listed in SLOPPANIZER_GITLAB_HOSTS are looked up, and only at that service's own API: nothing a user
 * typed ever picks the host or path of a request beyond those (owner, project and number are checked
 * and encoded). Answers are kept for a few minutes, so a todo page does not use up GitHub's 60 requests
 * an hour for callers without a token.
 */

export interface IssueSettings {
  /** SLOPPANIZER_GITHUB_TOKEN: read-only token for private repositories; sent to api.github.com only. */
  githubToken: string | null;
  /** gitlab.com plus SLOPPANIZER_GITLAB_HOSTS; each token is sent to its own host only. */
  gitlabHosts: { host: string; token: string | null }[];
}

export interface IssueRef {
  provider: IssueState["provider"];
  kind: IssueState["kind"];
  ref: string;
  /** The API URL to ask. */
  api: string;
  headers: Record<string, string>;
}

const SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;
const NUMBER = /^[1-9]\d{0,9}$/;
const TTL_MS = 5 * 60_000;
const ERROR_TTL_MS = 60_000;
const MAX_CACHE = 2000;
const TIMEOUT_MS = 5000;

/** The issue or pull/merge request a URL points to, or null when it is none we can look up. */
export function parseIssueUrl(raw: string, settings: IssueSettings): IssueRef | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "github.com" || host === "www.github.com") {
    const [owner, repo, what, number] = parts;
    if (!owner || !repo || !number || !SEGMENT.test(owner) || !SEGMENT.test(repo) || !NUMBER.test(number)) {
      return null;
    }
    if (what !== "issues" && what !== "pull") return null;
    const headers: Record<string, string> = {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "sloppanizer",
    };
    if (settings.githubToken) headers.authorization = `Bearer ${settings.githubToken}`;
    return {
      provider: "github",
      kind: what === "pull" ? "pull" : "issue",
      ref: `${owner}/${repo}#${number}`,
      // The issues endpoint answers for pull requests too and says whether one was merged.
      api: `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${number}`,
      headers,
    };
  }

  const gitlab = settings.gitlabHosts.find((h) => h.host === host);
  if (gitlab) {
    // https://host/group/sub/project/-/issues/12 or /-/merge_requests/3
    const dash = parts.indexOf("-");
    if (dash < 2) return null;
    const path = parts.slice(0, dash);
    const [what, number] = parts.slice(dash + 1);
    if (!number || !NUMBER.test(number) || !path.every((p) => SEGMENT.test(p))) return null;
    if (what !== "issues" && what !== "merge_requests") return null;
    const headers: Record<string, string> = { accept: "application/json", "user-agent": "sloppanizer" };
    if (gitlab.token) headers["private-token"] = gitlab.token;
    const project = path.join("/");
    return {
      provider: "gitlab",
      kind: what === "issues" ? "issue" : "pull",
      ref: `${project}${what === "issues" ? "#" : "!"}${number}`,
      api: `https://${gitlab.host}/api/v4/projects/${encodeURIComponent(project)}/${what}/${number}`,
      headers,
    };
  }
  return null;
}

type Looked = Pick<IssueState, "state" | "title" | "problem">;

function stateOf(ref: IssueRef, body: unknown): Looked {
  const data = (body ?? {}) as Record<string, unknown>;
  const title = typeof data.title === "string" ? data.title.slice(0, 300) : null;
  if (ref.provider === "github") {
    const pull = data.pull_request as { merged_at?: unknown } | undefined;
    if (pull && typeof pull.merged_at === "string") return { state: "merged", title, problem: null };
    if (data.state === "open" || data.state === "closed") return { state: data.state, title, problem: null };
  } else {
    if (data.state === "opened") return { state: "open", title, problem: null };
    if (data.state === "merged") return { state: "merged", title, problem: null };
    if (data.state === "closed" || data.state === "locked") return { state: "closed", title, problem: null };
  }
  return { state: "unknown", title, problem: "unavailable" };
}

export interface IssueStatesOptions {
  settings: IssueSettings;
  fetch?: typeof fetch;
  /** Milliseconds now, for the cache. */
  now?: () => number;
}

/** Looks issues up with a small cache shared by every account (the cache key is the API URL plus whether a token went along). */
export function createIssueStates(options: IssueStatesOptions) {
  const doFetch = options.fetch ?? fetch;
  const clock = options.now ?? Date.now;
  const cache = new Map<string, { until: number; value: Looked }>();

  async function look(ref: IssueRef): Promise<Looked> {
    const key = `${ref.api} ${ref.headers.authorization || ref.headers["private-token"] ? "t" : "-"}`;
    const hit = cache.get(key);
    if (hit && hit.until > clock()) return hit.value;
    let value: Looked;
    try {
      const res = await doFetch(ref.api, {
        headers: ref.headers,
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 404 || res.status === 401 || res.status === 410) {
        value = { state: "unknown", title: null, problem: "not_found" };
      } else if (!res.ok) {
        value = { state: "unknown", title: null, problem: "unavailable" };
      } else {
        value = stateOf(ref, await res.json());
      }
    } catch {
      value = { state: "unknown", title: null, problem: "unavailable" };
    }
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(key, { until: clock() + (value.problem === "unavailable" ? ERROR_TTL_MS : TTL_MS), value });
    return value;
  }

  return {
    /** The issue links of one todo (which the caller must be able to see), in the todo's link order. */
    async forTodo(ctx: Ctx, todoId: number): Promise<IssueState[]> {
      const todo = getTodo({ db: ctx.db, accountId: ctx.accountId }, todoId);
      const refs = todo.urls
        .map((link) => ({ link, ref: parseIssueUrl(link.url, options.settings) }))
        .filter((x): x is { link: (typeof todo.urls)[number]; ref: IssueRef } => x.ref !== null);
      return Promise.all(
        refs.map(async ({ link, ref }) => {
          const { state, title, problem } = await look(ref);
          return {
            urlId: link.id,
            provider: ref.provider,
            kind: ref.kind,
            ref: ref.ref,
            state,
            title,
            problem,
          };
        }),
      );
    },
  };
}

export type IssueStates = ReturnType<typeof createIssueStates>;
