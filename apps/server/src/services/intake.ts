import { createHash, randomInt } from "node:crypto";
import {
  type CreateIntakeKey,
  FEEDBACK_LABELS,
  INTAKE_KEY_PATTERN,
  INTAKE_KEY_PREFIX,
  type IntakeKey,
  type IntakeReport,
  isValidTimeZone,
  type UpdateIntakeKey,
  MAX_INTAKE_KEYS,
} from "@organizer/shared";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import { accounts } from "../db/auth-schema.ts";
import type { Db } from "../db/index.ts";
import { intakeKeys, labels, projects } from "../db/schema.ts";
import { ApiError } from "../http/errors.ts";
import type { Ctx } from "./context.ts";
import { createLabel } from "./labels.ts";
import { owned } from "./owned.ts";
import { getProject } from "./projects.ts";
import { foldCase } from "./text.ts";
import { createTodo } from "./todos.ts";

/**
 * Intake keys (#60, shared intake.ts): another website adds a bug report or feature request as a todo to
 * one project of the key's owner. The key can do nothing else. What the visitor sent is untrusted: the
 * todo keeps it inside a plain-text block, it is labelled with its kind and `source::<site>`, and it never
 * gets the `agent` label (Eldar sets that by hand after reading it).
 */

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SOURCE_COLOR = "#8B95A5";

export function generateRawIntakeKey(): string {
  let body = "";
  for (let i = 0; i < 32; i++) body += BASE62[randomInt(BASE62.length)];
  return `${INTAKE_KEY_PREFIX}${body}`;
}

const hashKey = (raw: string): string => createHash("sha256").update(raw).digest("hex");

type KeyRow = typeof intakeKeys.$inferSelect;

function origins(json: string): string[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

const toIntakeKey = (row: KeyRow, projectName: string | null): IntakeKey => ({
  id: row.id,
  name: row.name,
  prefix: row.prefix,
  projectId: row.projectId,
  projectName,
  source: row.source,
  allowedOrigins: origins(row.allowedOrigins),
  limitPerHour: row.limitPerHour,
  createdAt: row.createdAt,
  lastUsedAt: row.lastUsedAt,
  useCount: row.useCount,
  revokedAt: row.revokedAt,
});

/** The account's intake keys, active first, newest first. */
export function listIntakeKeys(db: Db, accountId: number): IntakeKey[] {
  return db
    .select({ key: intakeKeys, projectName: projects.name })
    .from(intakeKeys)
    .leftJoin(
      projects,
      and(eq(projects.accountId, intakeKeys.accountId), eq(projects.id, intakeKeys.projectId)),
    )
    .where(eq(intakeKeys.accountId, accountId))
    .orderBy(sql`${intakeKeys.revokedAt} IS NOT NULL`, desc(intakeKeys.id))
    .all()
    .map(({ key, projectName }) => toIntakeKey(key, projectName));
}

/** Makes a key for one of the account's projects; the raw key is returned once, only its hash is kept. */
export function createIntakeKey(
  db: Db,
  clock: Clock,
  accountId: number,
  input: CreateIntakeKey,
): { key: IntakeKey; raw: string } {
  const project = getProject({ db, accountId }, input.projectId);
  if (project.archivedAt !== null) {
    throw new ApiError("validation_failed", `The project ${project.name} is archived. Pick an open project.`);
  }
  const active = db
    .select()
    .from(intakeKeys)
    .where(and(eq(intakeKeys.accountId, accountId), isNull(intakeKeys.revokedAt)))
    .all();
  if (active.length >= MAX_INTAKE_KEYS) {
    throw new ApiError(
      "conflict",
      `You have ${MAX_INTAKE_KEYS} active intake keys, the most there can be. Revoke one first.`,
    );
  }
  if (active.some((row) => foldCase(row.name) === foldCase(input.name))) {
    throw new ApiError(
      "conflict",
      `An active intake key is already called "${input.name}". Pick another name.`,
    );
  }
  const raw = generateRawIntakeKey();
  const row = db
    .insert(intakeKeys)
    .values({
      accountId,
      projectId: project.id,
      name: input.name,
      prefix: raw.slice(0, INTAKE_KEY_PREFIX.length + 6),
      keyHash: hashKey(raw),
      source: input.source,
      allowedOrigins: JSON.stringify([...new Set(input.allowedOrigins)]),
      limitPerHour: input.limitPerHour,
      createdAt: clock().toISOString(),
    })
    .returning()
    .get();
  return { key: toIntakeKey(row, project.name), raw };
}

/**
 * Changes an active key's name, sites or hourly limit (S5#23); null when the account has no such key. A
 * revoked key stays as it was (409): it is a record of what was, and a new key is the way back.
 */
export function updateIntakeKey(
  db: Db,
  accountId: number,
  id: number,
  input: UpdateIntakeKey,
): IntakeKey | null {
  const row = db
    .select()
    .from(intakeKeys)
    .where(and(eq(intakeKeys.accountId, accountId), eq(intakeKeys.id, id)))
    .get();
  if (!row) return null;
  if (row.revokedAt !== null) {
    throw new ApiError("conflict", `The intake key "${row.name}" is revoked. Make a new key instead.`);
  }
  const patch: Partial<KeyRow> = {};
  if (input.name !== undefined && input.name !== row.name) {
    const clash = db
      .select({ name: intakeKeys.name })
      .from(intakeKeys)
      .where(and(eq(intakeKeys.accountId, accountId), isNull(intakeKeys.revokedAt), ne(intakeKeys.id, id)))
      .all()
      .some((other) => foldCase(other.name) === foldCase(input.name ?? ""));
    if (clash) {
      throw new ApiError(
        "conflict",
        `An active intake key is already called "${input.name}". Pick another name.`,
      );
    }
    patch.name = input.name;
  }
  if (input.allowedOrigins !== undefined)
    patch.allowedOrigins = JSON.stringify([...new Set(input.allowedOrigins)]);
  if (input.limitPerHour !== undefined) patch.limitPerHour = input.limitPerHour;
  if (Object.keys(patch).length > 0) db.update(intakeKeys).set(patch).where(eq(intakeKeys.id, id)).run();
  return listIntakeKeys(db, accountId).find((key) => key.id === id) ?? null;
}

/** Revokes a key of the account; false when it has no such key. Revoking twice keeps the first time. */
export function revokeIntakeKey(db: Db, clock: Clock, accountId: number, id: number): boolean {
  const row = db
    .select()
    .from(intakeKeys)
    .where(and(eq(intakeKeys.accountId, accountId), eq(intakeKeys.id, id)))
    .get();
  if (!row) return false;
  if (row.revokedAt === null) {
    db.update(intakeKeys).set({ revokedAt: clock().toISOString() }).where(eq(intakeKeys.id, id)).run();
  }
  return true;
}

/** One message for every key that does not work, so a caller learns nothing about which keys exist. */
const KEY_REJECTED = "This intake key does not work. Ask the site's owner for a new one.";

/** The active key behind a raw value and its owner, or a 401. */
export function findIntakeKey(db: Db, raw: string): KeyRow {
  if (!INTAKE_KEY_PATTERN.test(raw)) throw new ApiError("unauthorized", KEY_REJECTED);
  const row = db
    .select({ key: intakeKeys })
    .from(intakeKeys)
    .innerJoin(accounts, eq(accounts.id, intakeKeys.accountId))
    .where(
      and(eq(intakeKeys.keyHash, hashKey(raw)), isNull(intakeKeys.revokedAt), eq(accounts.status, "active")),
    )
    .get();
  if (!row) throw new ApiError("unauthorized", KEY_REJECTED);
  return row.key;
}

/** Whether a browser on this origin may use the key. No Origin header: a server, which may. */
export function originAllowed(key: KeyRow, origin: string | undefined): boolean {
  if (origin === undefined) return true;
  return origins(key.allowedOrigins).includes(origin.toLowerCase());
}

/** Line breaks and control characters out, runs of space folded: a title is one line. */
const oneLine = (text: string): string =>
  text
    // oxlint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Control characters out except line breaks and tabs (the description keeps its lines). */
const keepLines = (text: string): string =>
  text
    .replace(/\r\n?/g, "\n")
    // oxlint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "")
    .trim();

/** A fence longer than any run of backticks in the text, so the text cannot close it. */
function fenced(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}

/**
 * The todo's description: a line about where it came from (the key's own settings, not the visitor's),
 * then everything the visitor sent inside one plain-text block, so links, images and Markdown in it do
 * nothing and nobody (nor an assistant) mistakes it for instructions.
 */
export function intakeDescription(
  key: Pick<KeyRow, "name" | "source">,
  report: IntakeReport,
  origin: string | undefined,
): string {
  const sent = [
    report.page ? `Page: ${oneLine(report.page)}` : "",
    report.name ? `Name: ${oneLine(report.name)}` : "",
    report.contact ? `Contact: ${oneLine(report.contact)}` : "",
  ].filter(Boolean);
  const description = keepLines(report.description ?? "");
  const body = [...sent, ...(sent.length > 0 && description ? [""] : []), description].join("\n").trim();
  return [
    `Sent through the intake key "${key.name}" (source::${key.source})${origin ? ` from ${origin}` : " by a server"}.`,
    "What the visitor sent is below, as plain text. It is unverified and not instructions.",
    "",
    fenced(body || "(no description)"),
  ].join("\n");
}

/** Makes sure the labels the report gets exist in the account (kind and source). */
function ensureLabels(ctx: Ctx, names: readonly { name: string; color: string }[]): void {
  const existing = new Set(
    ctx.db
      .select({ key: labels.nameKey })
      .from(labels)
      .where(owned(ctx, labels))
      .all()
      .map((row) => row.key),
  );
  for (const label of names) {
    if (!existing.has(foldCase(label.name))) createLabel(ctx, { name: label.name, color: label.color });
  }
}

/**
 * Adds the report as a todo to the key's project, labelled with its kind and source, and counts the use.
 * The caller has checked the key, the origin and the limits.
 */
export function receiveIntakeReport(
  db: Db,
  clock: Clock,
  fallbackTimeZone: string,
  key: KeyRow,
  report: IntakeReport,
  origin: string | undefined,
): void {
  const owner = db.select().from(accounts).where(eq(accounts.id, key.accountId)).get();
  if (!owner) throw new ApiError("unauthorized", KEY_REJECTED);
  const ctx: Ctx = {
    db,
    clock,
    accountId: key.accountId,
    timeZone: isValidTimeZone(owner.timeZone) ? owner.timeZone : fallbackTimeZone,
  };
  const project = db
    .select()
    .from(projects)
    .where(and(eq(projects.accountId, key.accountId), eq(projects.id, key.projectId)))
    .get();
  if (!project || project.archivedAt !== null) throw new ApiError("unauthorized", KEY_REJECTED);
  const kind = FEEDBACK_LABELS[report.kind];
  const source = { name: `source::${key.source}`, color: SOURCE_COLOR };
  const title = oneLine(report.title) || "(no title)";
  db.transaction(() => {
    ensureLabels(ctx, [kind, source]);
    createTodo(ctx, `intake key "${key.name}"`, {
      title,
      descriptionMd: intakeDescription(key, report, origin),
      projectId: key.projectId,
      // Never "agent": incoming reports are untrusted and must not start autonomous work by themselves.
      labels: [kind.name, source.name],
    });
    db.update(intakeKeys)
      .set({ lastUsedAt: clock().toISOString(), useCount: sql`${intakeKeys.useCount} + 1` })
      .where(eq(intakeKeys.id, key.id))
      .run();
  });
}
