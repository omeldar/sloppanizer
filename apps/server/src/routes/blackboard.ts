import {
  AddBlackboard,
  API_PREFIX,
  Blackboard,
  BlackboardList,
  BlackboardParams,
  BlackboardProject,
  BlackboardProjectList,
  ConnectedBlackboardParams,
  IdParams,
  IntegrationResolve,
  IntegrationResolveResult,
  IntegrationSearch,
  IntegrationSearchResult,
  LinkedBlackboardProjectParams,
  SERVICE_KEY_HEADER,
} from "@organizer/shared";
import type { FastifyRequest } from "fastify";
import { timingSafeEqual } from "node:crypto";
import { ApiError } from "../http/errors.ts";
import type { AccountRow } from "../services/accounts.ts";
import {
  accountBySub,
  type BlackboardService,
  integrationResolve,
  integrationSearch,
} from "../services/blackboard.ts";
import { type App, ctxOf, type Deps } from "./types.ts";

/** The boards of todos and projects, and the two calls Blackboard's server makes here. */
export function blackboardRoutes(app: App, deps: Deps, boards: BlackboardService): void {
  const tags = ["blackboards"];

  app.get(
    `${API_PREFIX}/blackboards`,
    { schema: { tags, summary: "All your blackboards", response: { 200: BlackboardList } } },
    async (request) => boards.all(ctxOf(request, deps)),
  );

  app.get(
    `${API_PREFIX}/blackboards/:board/preview`,
    { schema: { tags, summary: "A picture of a blackboard (PNG)", params: BlackboardParams } },
    async (request, reply) =>
      reply
        .header("cache-control", "private, max-age=300")
        .type("image/png")
        .send(await boards.preview(ctxOf(request, deps), request.params.board)),
  );

  app.get(
    `${API_PREFIX}/blackboards/projects`,
    {
      schema: { tags, summary: "Your projects in Blackboard", response: { 200: BlackboardProjectList } },
    },
    async (request) => boards.projects(ctxOf(request, deps)),
  );

  app.post(
    `${API_PREFIX}/projects/:id/blackboard-projects/:project`,
    {
      schema: {
        tags,
        summary: "Link a Blackboard project: all its boards, new ones too, show up on this project",
        params: LinkedBlackboardProjectParams,
        response: { 200: BlackboardProject },
      },
    },
    async (request) =>
      boards.linkProject(ctxOf(request, deps), request.params.id, request.params.project, true),
  );

  app.delete(
    `${API_PREFIX}/projects/:id/blackboard-projects/:project`,
    {
      schema: {
        tags,
        summary: "Unlink a Blackboard project (its boards stay in Blackboard)",
        params: LinkedBlackboardProjectParams,
      },
    },
    async (request, reply) => {
      await boards.linkProject(ctxOf(request, deps), request.params.id, request.params.project, false);
      return reply.status(204).send();
    },
  );

  for (const [path, kind] of [
    ["todos", "todo"],
    ["projects", "project"],
  ] as const) {
    app.get(
      `${API_PREFIX}/${path}/:id/blackboards`,
      {
        schema: {
          tags,
          summary: `Your blackboards connected to a ${kind}`,
          params: IdParams,
          response: { 200: BlackboardList },
        },
      },
      async (request) => boards.of(ctxOf(request, deps), kind, request.params.id),
    );

    app.post(
      `${API_PREFIX}/${path}/:id/blackboards`,
      {
        schema: {
          tags,
          summary: `Make a blackboard for a ${kind} ({ title }), or connect an existing one ({ board })`,
          params: IdParams,
          body: AddBlackboard,
          response: { 201: Blackboard },
        },
      },
      async (request, reply) => {
        const ctx = ctxOf(request, deps);
        const { id } = request.params;
        const board =
          "title" in request.body
            ? await boards.create(ctx, kind, id, request.body.title)
            : await boards.connect(ctx, kind, id, request.body.board, true);
        return reply.status(201).send(board);
      },
    );

    app.delete(
      `${API_PREFIX}/${path}/:id/blackboards/:board`,
      {
        schema: {
          tags,
          summary: `Disconnect a blackboard from a ${kind} (the board itself stays)`,
          params: ConnectedBlackboardParams,
        },
      },
      async (request, reply) => {
        await boards.connect(ctxOf(request, deps), kind, request.params.id, request.params.board, false);
        return reply.status(204).send();
      },
    );
  }

  /** Blackboard's server, with the shared key; the person is named by their omeldar id. */
  const personOf = (request: FastifyRequest, sub: string): AccountRow => {
    const given = Buffer.from(String(request.headers[SERVICE_KEY_HEADER] ?? ""));
    const wanted = Buffer.from(boards.key ?? "");
    if (wanted.length === 0 || given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
      throw new ApiError("unauthorized", "Wrong service key.");
    }
    const account = accountBySub(deps.db, sub);
    if (!account) throw new ApiError("not_found", "This person has no Sloppanizer account.");
    return account;
  };

  app.post(
    `${API_PREFIX}/integrations/blackboard/search`,
    {
      config: { access: "public" },
      schema: { hide: true, body: IntegrationSearch, response: { 200: IntegrationSearchResult } },
    },
    async (request) => integrationSearch(boards.env, personOf(request, request.body.sub), request.body.q),
  );

  app.post(
    `${API_PREFIX}/integrations/blackboard/resolve`,
    {
      config: { access: "public" },
      schema: { hide: true, body: IntegrationResolve, response: { 200: IntegrationResolveResult } },
    },
    async (request) => ({
      items: integrationResolve(boards.env, personOf(request, request.body.sub), request.body.refs),
    }),
  );
}
