import { z } from "zod";
import { Timestamp } from "./primitives.ts";

/**
 * Blackboard (blackboard.omeldar.com): whiteboards of the same omeldar account, connected to todos and
 * projects. The boards live there; the two servers talk with one shared key and name people by their
 * auth.omeldar.com id.
 */
export const BLACKBOARD_WEB_URL = "https://blackboard.omeldar.com";

/** The shared key of the two servers travels in this header. */
export const SERVICE_KEY_HEADER = "x-service-key";

export const BlackboardId = z.string().regex(/^[a-z0-9]{6,40}$/);

export const Blackboard = z.strictObject({
  id: BlackboardId,
  title: z.string(),
  url: z.url(),
  /** How many things are on it. */
  count: z.number().int(),
  /** Goes up with every change (a new preview). */
  rev: z.number().int(),
  updatedAt: Timestamp,
  /** Connected by itself; false when it only lies in the Blackboard project of this project. */
  direct: z.boolean(),
});
export type Blackboard = z.infer<typeof Blackboard>;

/** A project in Blackboard. Linked to a project here, all its boards show up on that project. */
export const BlackboardProject = z.strictObject({
  id: BlackboardId,
  name: z.string(),
  url: z.url(),
  /** The project here it is linked to: its ref (P3, shared S7) and name. */
  link: z.strictObject({ ref: z.string(), label: z.string() }).nullable(),
});
export type BlackboardProject = z.infer<typeof BlackboardProject>;

/**
 * - ok: `boards` is the answer.
 * - off: this server is not connected to Blackboard, or the account does not sign in with omeldar.
 * - no_user: the person has not opened Blackboard yet.
 * - unavailable: Blackboard did not answer.
 */
export const BlackboardList = z.strictObject({
  state: z.enum(["ok", "off", "no_user", "unavailable"]),
  boards: z.array(Blackboard),
  /** The Blackboard projects linked to this project (only for a project; missing from an older server). */
  projects: z.array(BlackboardProject).optional(),
});
export type BlackboardList = z.infer<typeof BlackboardList>;

export const BlackboardProjectList = z.strictObject({
  state: BlackboardList.shape.state,
  projects: z.array(BlackboardProject),
});
export type BlackboardProjectList = z.infer<typeof BlackboardProjectList>;

/** A new board with this title, or an existing board to connect. */
export const AddBlackboard = z.union([
  z.strictObject({ title: z.string().trim().min(1).max(400) }),
  z.strictObject({ board: BlackboardId }),
]);
export type AddBlackboard = z.infer<typeof AddBlackboard>;

export const BlackboardParams = z.strictObject({ board: BlackboardId });
export const ConnectedBlackboardParams = z.strictObject({
  id: z.coerce.number().int().positive(),
  board: BlackboardId,
});

export const LinkedBlackboardProjectParams = z.strictObject({
  id: z.coerce.number().int().positive(),
  project: BlackboardId,
});

/** What Blackboard asks: projects and todos of one person, by their omeldar id. */
const Sub = z.string().min(1).max(100);
export const IntegrationSearch = z.strictObject({ sub: Sub, q: z.string().max(200) });
export const IntegrationResolve = z.strictObject({
  sub: Sub,
  refs: z
    .array(z.strictObject({ kind: z.enum(["project", "todo"]), ref: z.string().min(1).max(200) }))
    .max(500),
});
/** Refs: own project P3, own todo 36, shared project S7, its todo S7#12. */
export const IntegrationItem = z.strictObject({
  kind: z.enum(["project", "todo"]),
  ref: z.string(),
  label: z.string(),
  url: z.string(),
  status: z.string().nullable(),
});
export type IntegrationItem = z.infer<typeof IntegrationItem>;
export const IntegrationSearchResult = z.strictObject({
  projects: z.array(IntegrationItem),
  todos: z.array(IntegrationItem),
});
export type IntegrationSearchResult = z.infer<typeof IntegrationSearchResult>;
export const IntegrationResolveResult = z.strictObject({ items: z.array(IntegrationItem.nullable()) });
