import type { IssueState, Todo } from "@organizer/shared";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { parseIssueUrl } from "../src/services/issues.ts";
import { json, makeApp } from "./helpers.ts";

const settings = {
  githubToken: null,
  gitlabHosts: [
    { host: "gitlab.com", token: null },
    { host: "git.example.ch", token: "glpat-secret" },
  ],
};

/** A fake api.github.com / GitLab: answers by URL and records every call with its headers. */
function fakeApis(answers: Record<string, { status: number; body?: unknown } | "throw">) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const answer = answers[url];
    if (answer === "throw") throw new TypeError("fetch failed");
    if (!answer) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(answer.body ?? {}), {
      status: answer.status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { fetchFake, calls };
}

describe("parseIssueUrl", () => {
  it("reads GitHub issues and pull requests, and GitLab issues and merge requests", () => {
    expect(parseIssueUrl("https://github.com/omeldar/sloppanizer/issues/12", settings)).toMatchObject({
      provider: "github",
      kind: "issue",
      ref: "omeldar/sloppanizer#12",
      api: "https://api.github.com/repos/omeldar/sloppanizer/issues/12",
    });
    expect(parseIssueUrl("https://github.com/o/r/pull/7/files#diff", settings)).toMatchObject({
      kind: "pull",
      ref: "o/r#7",
      api: "https://api.github.com/repos/o/r/issues/7",
    });
    expect(parseIssueUrl("https://gitlab.com/group/sub/project/-/merge_requests/3", settings)).toMatchObject({
      provider: "gitlab",
      kind: "pull",
      ref: "group/sub/project!3",
      api: "https://gitlab.com/api/v4/projects/group%2Fsub%2Fproject/merge_requests/3",
    });
    const own = parseIssueUrl("https://git.example.ch/team/app/-/issues/44", settings);
    expect(own).toMatchObject({
      ref: "team/app#44",
      api: "https://git.example.ch/api/v4/projects/team%2Fapp/issues/44",
    });
    expect(own?.headers["private-token"]).toBe("glpat-secret");
  });

  it("ignores everything else, so no typed URL can pick another host or path", () => {
    for (const url of [
      "https://example.com/o/r/issues/1",
      "http://github.com/o/r/issues/1",
      "https://github.com/o/r/discussions/1",
      "https://github.com/o/r/issues/0",
      "https://github.com/o/r/issues/abc",
      "https://github.com/o/r",
      "https://user:pw@github.com/o/r/issues/1",
      "https://github.com:8443/o/r/issues/1",
      "https://gitlab.example.org/a/b/-/issues/1",
      "https://gitlab.com/a/-/issues/1/../../../x",
      "not a url",
    ]) {
      expect({ url, ref: parseIssueUrl(url, settings) }).toEqual({ url, ref: null });
    }
  });

  it("sends a token only to its own service", () => {
    const withToken = { githubToken: "ghp_x", gitlabHosts: settings.gitlabHosts };
    expect(parseIssueUrl("https://github.com/o/r/issues/1", withToken)?.headers.authorization).toBe(
      "Bearer ghp_x",
    );
    expect(parseIssueUrl("https://gitlab.com/a/b/-/issues/1", withToken)?.headers).not.toHaveProperty(
      "authorization",
    );
    expect(parseIssueUrl("https://gitlab.com/a/b/-/issues/1", withToken)?.headers).not.toHaveProperty(
      "private-token",
    );
  });
});

describe("config", () => {
  it("reads the GitLab hosts and tokens", () => {
    const config = loadConfig({
      SLOPPANIZER_DATA_DIR: "/tmp/x",
      SLOPPANIZER_GITHUB_TOKEN: "ghp_1",
      SLOPPANIZER_GITLAB_TOKEN: "glpat-a",
      SLOPPANIZER_GITLAB_HOSTS: "git.example.ch=glpat-b, Code.Example.org",
    });
    expect(config.issues).toEqual({
      githubToken: "ghp_1",
      gitlabHosts: [
        { host: "gitlab.com", token: "glpat-a" },
        { host: "git.example.ch", token: "glpat-b" },
        { host: "code.example.org", token: null },
      ],
    });
    expect(() =>
      loadConfig({ SLOPPANIZER_DATA_DIR: "/tmp/x", SLOPPANIZER_GITLAB_HOSTS: "http://x/y" }),
    ).toThrow(/SLOPPANIZER_GITLAB_HOSTS/);
  });
});

describe("GET /todos/:id/issues", () => {
  it("shows open, closed and merged, says why a state is unknown, and keeps answers a while", async () => {
    const { fetchFake, calls } = fakeApis({
      "https://api.github.com/repos/o/r/issues/1": {
        status: 200,
        body: { state: "open", title: "Login fails" },
      },
      "https://api.github.com/repos/o/r/issues/2": {
        status: 200,
        body: { state: "closed", title: "Ship it", pull_request: { merged_at: "2026-11-01T10:00:00Z" } },
      },
      "https://gitlab.com/api/v4/projects/g%2Fp/issues/3": {
        status: 200,
        body: { state: "closed", title: "Done" },
      },
      "https://gitlab.com/api/v4/projects/g%2Fp/merge_requests/4": "throw",
    });
    const t = await makeApp({ issueFetch: fetchFake });
    const todo = await t.create<Todo>("/api/v1/todos", {
      title: "Fix the login",
      urls: [
        { url: "https://github.com/o/r/issues/1" },
        { url: "https://example.com/spec" },
        { url: "https://github.com/o/r/pull/2" },
        { url: "https://gitlab.com/g/p/-/issues/3" },
        { url: "https://gitlab.com/g/p/-/merge_requests/4" },
        { url: "https://github.com/o/private/issues/5" },
      ],
    });
    const states = json<IssueState[]>(await t.call("GET", `/api/v1/todos/${todo.id}/issues`));
    const ids = todo.urls.map((u) => u.id);
    expect(states).toEqual([
      {
        urlId: ids[0],
        provider: "github",
        kind: "issue",
        ref: "o/r#1",
        state: "open",
        title: "Login fails",
        problem: null,
      },
      {
        urlId: ids[2],
        provider: "github",
        kind: "pull",
        ref: "o/r#2",
        state: "merged",
        title: "Ship it",
        problem: null,
      },
      {
        urlId: ids[3],
        provider: "gitlab",
        kind: "issue",
        ref: "g/p#3",
        state: "closed",
        title: "Done",
        problem: null,
      },
      {
        urlId: ids[4],
        provider: "gitlab",
        kind: "pull",
        ref: "g/p!4",
        state: "unknown",
        title: null,
        problem: "unavailable",
      },
      {
        urlId: ids[5],
        provider: "github",
        kind: "issue",
        ref: "o/private#5",
        state: "unknown",
        title: null,
        problem: "not_found",
      },
    ]);
    expect(calls.map((c) => c.url)).not.toContain("https://example.com/spec");

    // The second look within minutes is served from the cache.
    const before = calls.length;
    await t.call("GET", `/api/v1/todos/${todo.id}/issues`);
    expect(calls.length).toBe(before);
  });

  it("answers 404 for a todo of another account and fetches nothing", async () => {
    const { fetchFake, calls } = fakeApis({});
    const t = await makeApp({ issueFetch: fetchFake });
    const todo = await t.create<Todo>("/api/v1/todos", {
      title: "Mine",
      urls: [{ url: "https://github.com/o/r/issues/1" }],
    });
    const bo = await t.asAccount({ username: "bo" });
    const res = await bo.call("GET", `/api/v1/todos/${todo.id}/issues`);
    expect(res.statusCode).toBe(404);
    expect(calls).toHaveLength(0);
  });
});
