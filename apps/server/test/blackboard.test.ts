import {
  type Blackboard,
  type BlackboardList,
  type BlackboardProjectList,
  type IntegrationItem,
  SPACE_HEADER,
} from "@organizer/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts } from "../src/db/auth-schema.ts";
import { json, makeApp, type TestApp } from "./helpers.ts";

const KEY = "k".repeat(43);
const env = { SLOPPANIZER_BLACKBOARD_KEY: KEY, SLOPPANIZER_BLACKBOARD_URL: "https://boards.test" };

const bind = (t: TestApp, id: number, sub: string) =>
  t.deps.db.update(accounts).set({ authSubject: sub }).where(eq(accounts.id, id)).run();

const ask = (t: TestApp, name: string, payload: object, key = KEY) =>
  t.app.inject({
    method: "POST",
    url: `/api/v1/integrations/blackboard/${name}`,
    headers: { "x-service-key": key },
    payload,
  });

/** A stand-in for Blackboard's server that records what it was asked. */
function fakeBoards(answer: (name: string, body: Record<string, unknown>) => Response | "down") {
  const calls: { name: string; key: string; body: Record<string, unknown> }[] = [];
  const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const name = String(input).replace("https://boards.test/api/v1/internal/", "");
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ name, key: new Headers(init?.headers).get("x-service-key") ?? "", body });
    const res = answer(name, body);
    if (res === "down") throw new TypeError("fetch failed");
    return res;
  }) as typeof fetch;
  return { fetchFake, calls };
}
const meta = (links: { kind: string; ref: string }[] = []) => ({
  id: "abcdef123456",
  title: "Ideas",
  url: "https://blackboard.omeldar.com/b/abcdef123456",
  count: 2,
  rev: 3,
  updatedAt: "2026-12-20T09:00:00.000Z",
  bg: "dark",
  links,
});

const place = (ref: string | null) => ({
  id: "projab123456",
  name: "Rack plans",
  url: "https://blackboard.omeldar.com/p/projab123456",
  link: ref ? { ref, label: "Home Lab" } : null,
});

describe("what Blackboard asks", () => {
  it("needs the key and a bound account", async () => {
    const t = await makeApp({ env });
    bind(t, t.account.id, "usr_anna");
    expect((await ask(t, "search", { sub: "usr_anna", q: "" }, "wrong")).statusCode).toBe(401);
    expect((await ask(t, "search", { sub: "usr_nobody", q: "" })).statusCode).toBe(404);
    expect((await ask(t, "search", { sub: "usr_anna", q: "" })).statusCode).toBe(200);
    // Without a key configured nobody gets in, not even with an empty one.
    const off = await makeApp();
    bind(off, off.account.id, "usr_anna");
    expect((await ask(off, "search", { sub: "usr_anna", q: "" }, "")).statusCode).toBe(401);
  });

  it("finds and resolves own and shared items, and only those the person may see", async () => {
    const t = await makeApp({ env });
    const ben = await t.asAccount({ username: "ben" });
    bind(t, t.account.id, "usr_anna");
    bind(t, ben.account.id, "usr_ben");
    const project = await t.create<{ id: number; slug: string }>("/api/v1/projects", { name: "Home Lab" });
    const todo = await t.create<{ id: number }>("/api/v1/todos", {
      title: "Wire the rack",
      projectId: project.id,
    });
    const space = await t.create<{ id: number }>("/api/v1/spaces", { name: "Trip" });
    const inSpace = await t.call(
      "POST",
      "/api/v1/todos",
      { title: "Book the wire bridge" },
      { [SPACE_HEADER]: String(space.id) },
    );
    const sharedId = json<{ id: number }>(inSpace).id;

    const found = json<{ projects: IntegrationItem[]; todos: IntegrationItem[] }>(
      await ask(t, "search", { sub: "usr_anna", q: "wire" }),
    );
    expect(found.todos.map((i) => i.ref)).toEqual([String(todo.id), `S${space.id}#${sharedId}`]);
    expect(found.todos[1]?.url).toMatch(new RegExp(`/u/anna/shared/${space.id}/todos/${sharedId}$`));
    const recent = json<{ projects: IntegrationItem[]; todos: IntegrationItem[] }>(
      await ask(t, "search", { sub: "usr_anna", q: "" }),
    );
    expect(recent.projects.map((p) => p.ref)).toEqual([`P${project.id}`, `S${space.id}`]);
    expect(recent.todos).toHaveLength(2);

    const refs = [
      { kind: "project", ref: "home-lab" },
      { kind: "project", ref: "Home Lab" },
      { kind: "project", ref: `P${project.id}` },
      { kind: "project", ref: `S${space.id}` },
      { kind: "todo", ref: `#${todo.id}` },
      { kind: "todo", ref: `S${space.id}#${sharedId}` },
      { kind: "todo", ref: "999" },
    ];
    const items = async (sub: string) =>
      json<{ items: (IntegrationItem | null)[] }>(await ask(t, "resolve", { sub, refs })).items.map(
        (i) => i?.ref ?? null,
      );
    expect(await items("usr_anna")).toEqual([
      `P${project.id}`,
      `P${project.id}`,
      `P${project.id}`,
      `S${space.id}`,
      String(todo.id),
      `S${space.id}#${sharedId}`,
      null,
    ]);
    expect(await items("usr_ben")).toEqual(refs.map(() => null));
  });
});

const state = async (t: TestApp) => json<BlackboardList>(await t.call("GET", "/api/v1/blackboards")).state;

describe("boards of todos and projects", () => {
  it("lists, creates in the project's place, connects and disconnects", async () => {
    const { fetchFake, calls } = fakeBoards((name, body) =>
      name === "boards"
        ? Response.json({ boards: [meta([{ kind: "todo", ref: "1" }])] })
        : Response.json({ board: meta(body.link ? [body.link as { kind: string; ref: string }] : []) }),
    );
    const t = await makeApp({ env, blackboardFetch: fetchFake });
    bind(t, t.account.id, "usr_anna");
    const project = await t.create<{ id: number }>("/api/v1/projects", { name: "Home Lab" });
    const todo = await t.create<{ id: number }>("/api/v1/todos", { title: "Rack", projectId: project.id });

    const list = json<BlackboardList>(await t.call("GET", `/api/v1/todos/${todo.id}/blackboards`));
    expect(list).toMatchObject({ state: "ok", boards: [{ title: "Ideas", direct: true }] });
    expect(calls.at(-1)).toMatchObject({ key: KEY, body: { sub: "usr_anna", kind: "todo", ref: "1" } });

    const made = await t.create<Blackboard>(`/api/v1/todos/${todo.id}/blackboards`, { title: "Rack" });
    expect(made.id).toBe("abcdef123456");
    expect(calls.at(-1)?.body).toMatchObject({
      title: "Rack",
      link: { kind: "todo", ref: String(todo.id), label: "Rack" },
      project: { kind: "project", ref: `P${project.id}`, label: "Home Lab" },
    });
    await t.create(`/api/v1/projects/${project.id}/blackboards`, { board: "abcdef123456" });
    expect(calls.at(-1)).toMatchObject({ name: "link", body: { board: "abcdef123456", on: true } });
    const gone = await t.call("DELETE", `/api/v1/projects/${project.id}/blackboards/abcdef123456`);
    expect(gone.statusCode).toBe(204);
    expect(calls.at(-1)?.body).toMatchObject({ on: false });
    expect((await t.call("GET", "/api/v1/todos/99/blackboards")).statusCode).toBe(404);
  });

  it("links and unlinks a whole Blackboard project", async () => {
    const { fetchFake, calls } = fakeBoards((name, body) => {
      if (name === "projects") return Response.json({ projects: [place(null)] });
      if (name === "boards") return Response.json({ boards: [meta()], projects: [place("P1")] });
      if (body.project === "gone12345678")
        return Response.json({ error: { code: "no_project" } }, { status: 404 });
      return Response.json({ project: place(body.on ? "P1" : null) });
    });
    const t = await makeApp({ env, blackboardFetch: fetchFake });
    bind(t, t.account.id, "usr_anna");
    const project = await t.create<{ id: number }>("/api/v1/projects", { name: "Home Lab" });
    const all = json<BlackboardProjectList>(await t.call("GET", "/api/v1/blackboards/projects"));
    expect(all).toMatchObject({ state: "ok", projects: [{ name: "Rack plans", link: null }] });

    const url = `/api/v1/projects/${project.id}/blackboard-projects`;
    expect((await t.call("POST", `${url}/projab123456`)).statusCode).toBe(200);
    expect(calls.at(-1)).toMatchObject({
      name: "link-project",
      body: { sub: "usr_anna", project: "projab123456", on: true, link: { ref: `P${project.id}` } },
    });
    // Its boards are on the project without being connected one by one.
    const list = json<BlackboardList>(await t.call("GET", `/api/v1/projects/${project.id}/blackboards`));
    expect(list).toMatchObject({ boards: [{ direct: false }], projects: [{ name: "Rack plans" }] });
    expect((await t.call("DELETE", `${url}/projab123456`)).statusCode).toBe(204);
    expect(calls.at(-1)?.body).toMatchObject({ on: false });
    expect((await t.call("POST", `${url}/gone12345678`)).statusCode).toBe(404);
    expect((await t.call("POST", "/api/v1/projects/99/blackboard-projects/projab123456")).statusCode).toBe(
      404,
    );
  });

  it("acts as the member inside a shared project", async () => {
    const { fetchFake, calls } = fakeBoards(() => Response.json({ boards: [] }));
    const t = await makeApp({ env, blackboardFetch: fetchFake });
    bind(t, t.account.id, "usr_anna");
    const space = await t.create<{ id: number }>("/api/v1/spaces", { name: "Trip" });
    const headers = { [SPACE_HEADER]: String(space.id) };
    const todo = json<{ id: number }>(await t.call("POST", "/api/v1/todos", { title: "Book" }, headers));
    const res = await t.call("GET", `/api/v1/todos/${todo.id}/blackboards`, undefined, headers);
    expect(res.statusCode).toBe(200);
    expect(calls.at(-1)?.body).toEqual({ sub: "usr_anna", kind: "todo", ref: `S${space.id}#${todo.id}` });
  });

  it("says what is wrong instead of failing: not connected, never opened, down", async () => {
    const unbound = await makeApp({ env });
    expect(await state(unbound)).toBe("off");
    const noUser = await makeApp({
      env,
      blackboardFetch: fakeBoards(() => Response.json({ error: { code: "no_user" } }, { status: 404 }))
        .fetchFake,
    });
    bind(noUser, noUser.account.id, "usr_anna");
    expect(await state(noUser)).toBe("no_user");
    const down = await makeApp({ env, blackboardFetch: fakeBoards(() => "down").fetchFake });
    bind(down, down.account.id, "usr_anna");
    expect(await state(down)).toBe("unavailable");
    const todo = await down.create<{ id: number }>("/api/v1/todos", { title: "x" });
    const res = await down.call("POST", `/api/v1/todos/${todo.id}/blackboards`, { title: "x" });
    expect(res.statusCode).toBe(409);
  });
});
