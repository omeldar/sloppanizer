import {
  API_PREFIX,
  CreatedIntakeKey,
  CreateIntakeKey,
  IdParams,
  IntakeKey,
  IntakeReceived,
  IntakeReport,
  UpdateIntakeKey,
} from "@organizer/shared";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError, notFound } from "../http/errors.ts";
import { enforce, FixedWindowLimiter } from "../http/rate-limit.ts";
import type { AuthServices } from "../services/auth/index.ts";
import {
  createIntakeKey,
  findIntakeKey,
  listIntakeKeys,
  originAllowed,
  receiveIntakeReport,
  revokeIntakeKey,
  updateIntakeKey,
} from "../services/intake.ts";
import { type App, authOf, type Deps } from "./types.ts";

/** The public endpoint other websites post reports to. Its CORS is answered in http/security.ts. */
export const INTAKE_PATH = `${API_PREFIX}/intake`;

const HOUR = 60 * 60 * 1000;
/** A report is small; this leaves room for every field at its longest. */
const INTAKE_BODY_LIMIT = 32 * 1024;

/**
 * The Origin a browser sent. "null" (sandboxed frames, file pages) stays "null": it is a browser, and no
 * key lists it, so it is refused rather than taken for a server.
 */
const originOf = (request: FastifyRequest): string | undefined => {
  const origin = request.headers.origin;
  return typeof origin === "string" ? origin : undefined;
};

/**
 * Intake keys (#60): managed from the browser session like API tokens (a token cannot make or list them),
 * and POST /intake, which takes a report with a key and nothing else.
 */
export function intakeRoutes(app: App, deps: Deps, auth: AuthServices): void {
  const config = { access: "session" as const };
  const tags = ["intake"];

  app.get(
    `${API_PREFIX}/intake-keys`,
    {
      config,
      schema: { tags, summary: "Intake keys (never the raw values)", response: { 200: z.array(IntakeKey) } },
    },
    async (request) => listIntakeKeys(deps.db, authOf(request).accountId),
  );
  app.post(
    `${API_PREFIX}/intake-keys`,
    {
      config,
      schema: {
        tags,
        summary: "Create an intake key for one project; the raw key is returned only here",
        body: CreateIntakeKey,
        response: { 201: CreatedIntakeKey },
      },
    },
    async (request, reply) =>
      reply.status(201).send(createIntakeKey(deps.db, deps.clock, authOf(request).accountId, request.body)),
  );
  app.patch(
    `${API_PREFIX}/intake-keys/:id`,
    {
      config,
      schema: {
        tags,
        summary: "Change an active intake key's name, sites or limit per hour (not its project or site name)",
        params: IdParams,
        body: UpdateIntakeKey,
        response: { 200: IntakeKey },
      },
    },
    async (request) => {
      const key = updateIntakeKey(deps.db, authOf(request).accountId, request.params.id, request.body);
      if (!key) throw notFound("Intake key", request.params.id);
      return key;
    },
  );
  app.delete(
    `${API_PREFIX}/intake-keys/:id`,
    { config, schema: { tags, summary: "Revoke an intake key", params: IdParams } },
    async (request, reply) => {
      if (!revokeIntakeKey(deps.db, deps.clock, authOf(request).accountId, request.params.id))
        throw notFound("Intake key", request.params.id);
      return reply.status(204).send();
    },
  );

  // Each key has its own hourly limit (set by its owner), counted per key here.
  const perKey = new Map<string, FixedWindowLimiter>();
  const keyLimiter = (id: number, limit: number) => {
    const name = `${id}:${limit}`;
    let limiter = perKey.get(name);
    if (!limiter) {
      limiter = new FixedWindowLimiter(deps.clock, limit, HOUR);
      perKey.set(name, limiter);
    }
    return limiter;
  };

  app.post(
    INTAKE_PATH,
    {
      bodyLimit: INTAKE_BODY_LIMIT,
      config: { access: "public" },
      schema: {
        tags,
        summary:
          "Send a bug report or feature request with an intake key (no other auth). From a browser only on " +
          "the key's sites; 10 reports per 10 minutes per IP and the key's own limit per hour",
        body: IntakeReport,
        response: { 201: IntakeReceived },
      },
    },
    async (request, reply) => {
      enforce(auth.limiters.intakeByIp.take(request.ip), "Too many reports from here. Try again later.");
      const key = findIntakeKey(deps.db, request.body.key);
      const origin = originOf(request);
      if (!originAllowed(key, origin)) {
        throw new ApiError("forbidden", "This site may not send reports with this key.");
      }
      enforce(
        keyLimiter(key.id, key.limitPerHour).take(String(key.id)),
        "This site has sent many reports. Try again later.",
      );
      // The hidden field a person leaves empty: a bot's report is acknowledged and dropped.
      if (!request.body.website) {
        receiveIntakeReport(deps.db, deps.clock, deps.fallbackTimeZone, key, request.body, origin);
      }
      return reply.status(201).send({ received: true as const });
    },
  );
}
