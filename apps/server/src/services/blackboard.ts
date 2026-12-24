import {
  type Blackboard,
  type BlackboardList,
  BlackboardProject,
  type BlackboardProjectList,
  type IntegrationItem,
  type IntegrationSearchResult,
  SERVICE_KEY_HEADER,
  STATUS_LABELS,
} from "@organizer/shared";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Clock } from "../clock.ts";
import { accounts } from "../db/auth-schema.ts";
import type { Db } from "../db/index.ts";
import { todos } from "../db/schema.ts";
import { ApiError } from "../http/errors.ts";
import { type AccountRow, getAccount } from "./accounts.ts";
import type { Ctx, Scoped } from "./context.ts";
import { owned } from "./owned.ts";
import { getProject, listProjects } from "./projects.ts";
import { search } from "./search.ts";
import { listSpaces, openSpace } from "./spaces.ts";

/**
 * Blackboard, both ways. Blackboard asks for a person's projects and todos (`integrationSearch`,
 * `integrationResolve`); Sloppanizer asks for the boards of a todo or project (`createBlackboard`).
 * Both name the person by their omeldar id, and each side applies its own rules about what they may see.
 */

export interface BlackboardSettings {
  /** Blackboard's API, e.g. https://blackboardapi.omeldar.cloud. */
  url: string;
  key: string;
}

export type BlackboardRef = Pick<IntegrationItem, "kind" | "ref">;
const PER_KIND = 8;

// ---------- what Blackboard asks ----------

export const accountBySub = (db: Db, sub: string): AccountRow | undefined => {
  const row = db.select().from(accounts).where(eq(accounts.authSubject, sub)).get();
  return row?.kind === "user" && row.status === "active" ? row : undefined;
};

interface Env {
  db: Db;
  clock: Clock;
  webUrl: string;
}

/** Turns rows of one place (the person's own data, or a shared project) into items with refs and links. */
function place(env: Env, member: AccountRow, space: { id: number; name: string } | null) {
  const base = `${env.webUrl}/u/${encodeURIComponent(member.username)}${space ? `/shared/${space.id}` : ""}`;
  return {
    sc: { db: env.db, accountId: space?.id ?? member.id } satisfies Scoped,
    project: (p: { id: number; slug: string; name: string; openCount: number; archivedAt: string | null }) =>
      ({
        kind: "project",
        ref: space ? `S${space.id}` : `P${p.id}`,
        label: space?.name ?? p.name,
        url: `${base}/projects/${p.slug}`,
        status: p.archivedAt ? "Archived" : `${p.openCount} open`,
      }) satisfies IntegrationItem,
    todo: (t: Pick<typeof todos.$inferSelect, "id" | "title" | "status">) =>
      ({
        kind: "todo",
        ref: space ? `S${space.id}#${t.id}` : String(t.id),
        label: t.title,
        url: `${base}/todos/${t.id}`,
        status: STATUS_LABELS[t.status],
      }) satisfies IntegrationItem,
  };
}

const todoFields = { id: todos.id, title: todos.title, status: todos.status, at: todos.lastActivityAt };

function resolveOne(env: Env, member: AccountRow, item: BlackboardRef): IntegrationItem | null {
  const shared = /^S(\d{1,9})(?:#(\d{1,9}))?$/i.exec(item.ref);
  let space: { id: number; name: string } | null = null;
  if (shared) {
    const opened = openSpace(env.db, member, Number(shared[1]));
    if (!opened) return null;
    space = { id: opened.space.id, name: opened.space.displayName };
  }
  const at = place(env, member, space);
  if (item.kind === "todo") {
    const id = shared ? shared[2] : /^#?(\d{1,9})$/.exec(item.ref)?.[1];
    if (id === undefined) return null;
    const row = env.db
      .select(todoFields)
      .from(todos)
      .where(owned(at.sc, todos, eq(todos.id, Number(id))))
      .get();
    return row ? at.todo(row) : null;
  }
  if (shared?.[2] !== undefined) return null;
  const list = listProjects(at.sc);
  if (space) {
    const main = list.find((p) => p.archivedAt === null) ?? list[0];
    return main ? at.project(main) : null;
  }
  const id = /^P(\d{1,9})$/.exec(item.ref)?.[1];
  const wanted = item.ref.toLowerCase();
  const own =
    id !== undefined
      ? list.find((p) => p.id === Number(id))
      : (list.find((p) => p.slug === wanted) ??
        list.find((p) => p.name.toLowerCase() === wanted) ??
        list.find((p) => String(p.id) === item.ref));
  if (own) return at.project(own);
  // A shared project by its name.
  const byName =
    id === undefined
      ? listSpaces(env.db, env.clock, member).find((s) => s.name.toLowerCase() === wanted)
      : undefined;
  return byName ? resolveOne(env, member, { kind: "project", ref: `S${byName.id}` }) : null;
}

/** Current names and states in the order asked; null for what is gone or not theirs to see. */
export const integrationResolve = (
  env: Env,
  member: AccountRow,
  refs: readonly BlackboardRef[],
): (IntegrationItem | null)[] => refs.map((ref) => resolveOne(env, member, ref));

/** Projects and todos matching `q`, shared ones included; without `q` the ones touched last. */
export function integrationSearch(env: Env, member: AccountRow, q: string): IntegrationSearchResult {
  const text = q.trim();
  const spaces = listSpaces(env.db, env.clock, member);
  const places = [place(env, member, null), ...spaces.map((s) => place(env, member, s))];
  const needle = text.toLowerCase();

  const projects = [
    ...listProjects(places[0]!.sc)
      .filter((p) => p.archivedAt === null)
      .map((p) => places[0]!.project(p)),
    ...spaces.flatMap((s) => {
      const item = resolveOne(env, member, { kind: "project", ref: `S${s.id}` });
      return item ? [item] : [];
    }),
  ].filter((p) => p.label.toLowerCase().includes(needle));

  const exact = text ? resolveOne(env, member, { kind: "todo", ref: text }) : null;
  const found = places.flatMap((at) => {
    if (!text) {
      return env.db
        .select(todoFields)
        .from(todos)
        .where(owned(at.sc, todos, inArray(todos.status, ["open", "in_progress", "blocked"])))
        .orderBy(desc(todos.lastActivityAt))
        .limit(PER_KIND)
        .all()
        .map((t) => ({ at: t.at, item: at.todo(t) }));
    }
    const ids = search(
      { ...at.sc, db: env.db, timeZone: member.timeZone },
      { q: text, kinds: ["todo"], limit: PER_KIND },
    ).items.map((hit) => hit.id);
    if (ids.length === 0) return [];
    const rows = new Map(
      env.db
        .select(todoFields)
        .from(todos)
        .where(and(owned(at.sc, todos, inArray(todos.id, ids))))
        .all()
        .map((t) => [t.id, t]),
    );
    // Best match first within a place; the places follow each other.
    return ids.flatMap((id) => (rows.has(id) ? [{ at: "", item: at.todo(rows.get(id)!) }] : []));
  });
  const items = (text ? found : found.toSorted((a, b) => b.at.localeCompare(a.at))).map((f) => f.item);
  return {
    projects: projects.slice(0, PER_KIND),
    todos: [...(exact ? [exact] : []), ...items.filter((i) => i.ref !== exact?.ref)].slice(0, 12),
  };
}

// ---------- what Sloppanizer asks ----------

const Meta = z.object({
  id: z.string(),
  title: z.string(),
  url: z.url(),
  count: z.number(),
  rev: z.number(),
  updatedAt: z.string(),
  links: z.array(z.object({ kind: z.string(), ref: z.string() })),
});

const Projects = z.object({ projects: z.array(BlackboardProject).default([]) });

class Unreachable extends Error {
  readonly state: "no_user" | "unavailable";
  constructor(state: "no_user" | "unavailable") {
    super(state);
    this.state = state;
  }
}

const toBoard = (raw: z.infer<typeof Meta>, item: BlackboardRef | null): Blackboard => ({
  id: raw.id,
  title: raw.title,
  url: raw.url,
  count: raw.count,
  rev: raw.rev,
  updatedAt: raw.updatedAt,
  direct: item !== null && raw.links.some((l) => l.kind === item.kind && l.ref === item.ref),
});

const readable = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error;
    throw new ApiError(
      "conflict",
      error.state === "no_user"
        ? "Open Blackboard once and sign in there, then try again."
        : "Blackboard does not answer right now. Try again.",
    );
  }
};

const linkOf = ({ kind, ref, label, url }: IntegrationItem) => ({
  kind,
  ref,
  label: label.slice(0, 300),
  url,
});

export function createBlackboard(options: {
  settings: BlackboardSettings | null;
  db: Db;
  clock: Clock;
  webUrl: string;
  fetch?: typeof fetch;
}) {
  const { settings, db } = options;
  const doFetch = options.fetch ?? fetch;

  async function call(name: string, body: unknown): Promise<Response> {
    if (!settings) throw new Unreachable("unavailable");
    let response: Response;
    try {
      response = await doFetch(`${settings.url}/api/v1/internal/${name}`, {
        method: "POST",
        headers: { "content-type": "application/json", [SERVICE_KEY_HEADER]: settings.key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      });
    } catch {
      throw new Unreachable("unavailable");
    }
    if (response.ok) return response;
    if (response.status === 404) {
      const answer = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
      if (answer?.error?.code === "no_user") throw new Unreachable("no_user");
      throw new ApiError(
        "not_found",
        name === "link-project"
          ? "That Blackboard project does not exist any more."
          : "That blackboard does not exist any more.",
      );
    }
    throw new Unreachable("unavailable");
  }

  const env = { db, clock: options.clock, webUrl: options.webUrl };
  const member = (ctx: Ctx): AccountRow => getAccount(db, ctx.callerId ?? ctx.accountId) as AccountRow;

  function subject(ctx: Ctx): string {
    const sub = member(ctx).authSubject;
    if (!settings || !sub)
      throw new ApiError("conflict", "Blackboard needs an account that signs in with omeldar.");
    return sub;
  }

  /** The todo or project of the request (its own data or the shared project) as Blackboard knows it. */
  function itemOf(ctx: Ctx, kind: IntegrationItem["kind"], id: number): IntegrationItem {
    const who = member(ctx);
    const shared = ctx.accountId !== who.id;
    if (kind === "project") getProject(ctx, id); // 404 for an unknown id
    const ref =
      kind === "project"
        ? shared
          ? `S${ctx.accountId}`
          : `P${id}`
        : shared
          ? `S${ctx.accountId}#${id}`
          : String(id);
    const item = resolveOne(env, who, { kind, ref });
    if (!item)
      throw new ApiError("not_found", `${kind === "todo" ? "Todo" : "Project"} ${id} does not exist.`);
    return item;
  }

  async function list(ctx: Ctx, item: IntegrationItem | null): Promise<BlackboardList> {
    const sub = member(ctx).authSubject;
    if (!settings || !sub) return { state: "off", boards: [] };
    try {
      const res = await call("boards", item ? { sub, kind: item.kind, ref: item.ref } : { sub });
      const { boards, projects } = Projects.extend({ boards: z.array(Meta) }).parse(await res.json());
      return {
        state: "ok",
        boards: boards.map((b) => toBoard(b, item)),
        ...(item?.kind === "project" ? { projects } : {}),
      };
    } catch (error) {
      if (error instanceof Unreachable) return { state: error.state, boards: [] };
      throw error;
    }
  }

  /** The person's projects in Blackboard, to link one. */
  async function allProjects(ctx: Ctx): Promise<BlackboardProjectList> {
    const sub = member(ctx).authSubject;
    if (!settings || !sub) return { state: "off", projects: [] };
    try {
      return { state: "ok", ...Projects.parse(await (await call("projects", { sub })).json()) };
    } catch (error) {
      if (error instanceof Unreachable) return { state: error.state, projects: [] };
      throw error;
    }
  }

  return {
    /** Checked by the routes Blackboard calls. */
    key: settings?.key ?? null,
    env,
    all: (ctx: Ctx) => list(ctx, null),
    of: async (ctx: Ctx, kind: IntegrationItem["kind"], id: number) => list(ctx, itemOf(ctx, kind, id)),

    /** A new board for the todo or project; it lands in the Blackboard project that belongs to the project. */
    create: (ctx: Ctx, kind: IntegrationItem["kind"], id: number, title: string) =>
      readable(async () => {
        const item = itemOf(ctx, kind, id);
        const sub = subject(ctx);
        let project: IntegrationItem | null = null;
        if (kind === "todo") {
          const row = db
            .select({ projectId: todos.projectId })
            .from(todos)
            .where(owned(ctx, todos, eq(todos.id, id)))
            .get();
          if (row?.projectId) project = itemOf(ctx, "project", row.projectId);
        }
        const res = await call("create", {
          sub,
          title,
          link: linkOf(item),
          ...(project ? { project: linkOf(project) } : {}),
        });
        return toBoard(z.object({ board: Meta }).parse(await res.json()).board, item);
      }),

    connect: (ctx: Ctx, kind: IntegrationItem["kind"], id: number, board: string, on: boolean) =>
      readable(async () => {
        const item = itemOf(ctx, kind, id);
        const res = await call("link", { sub: subject(ctx), board, link: linkOf(item), on });
        return toBoard(z.object({ board: Meta }).parse(await res.json()).board, item);
      }),

    projects: allProjects,

    /** Links a whole Blackboard project: its boards, new ones too, then show up on the project here. */
    linkProject: (ctx: Ctx, id: number, project: string, on: boolean) =>
      readable(async () => {
        const item = itemOf(ctx, "project", id);
        const res = await call("link-project", { sub: subject(ctx), project, link: linkOf(item), on });
        return z.object({ project: BlackboardProject }).parse(await res.json()).project;
      }),

    preview: (ctx: Ctx, board: string) =>
      readable(async () =>
        Buffer.from(await (await call("preview", { sub: subject(ctx), board })).arrayBuffer()),
      ),
  };
}

export type BlackboardService = ReturnType<typeof createBlackboard>;
