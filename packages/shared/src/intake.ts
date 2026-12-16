import { z } from "zod";
import { Id, Timestamp } from "./primitives.ts";
import { FeedbackKind } from "./spaces.ts";

/**
 * Intake keys (#60): a key that can only add a bug report or feature request as a todo to one project of
 * its owner, sent by another website (its server, or a form in the visitor's browser). A key in a web page
 * is public, so it can do nothing else: no reading, no other project, a limit per hour, the sites that may
 * use it from a browser, and it can be revoked. What a visitor sends is untrusted text; the todo keeps it
 * as plain text and never gets the `agent` label.
 */

/** Raw keys start with this; the rest is 32 base62 characters. */
export const INTAKE_KEY_PREFIX = "spi_";
export const INTAKE_KEY_PATTERN = /^spi_[0-9A-Za-z]{32}$/;
/** Active keys per account. */
export const MAX_INTAKE_KEYS = 20;

export const INTAKE_LIMITS = {
  title: 200,
  description: 5000,
  page: 500,
  name: 100,
  contact: 200,
} as const;

/** The site a key is for, as the `source::<site>` label names it: lowercase letters, digits and dashes. */
export const IntakeSource = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/,
    "Use 1 to 40 lowercase letters, digits or dashes, e.g. goh-web.",
  );

/** A web origin as a browser sends it: scheme, host and port, no path ("https://goh.omeldar.com"). */
export const IntakeOrigin = z
  .string()
  .trim()
  .max(200)
  .transform((value, ctx) => {
    const text = value.replace(/\/+$/, "");
    try {
      const url = new URL(text);
      if ((url.protocol === "https:" || url.protocol === "http:") && url.origin === text.toLowerCase())
        return url.origin;
    } catch {
      // Falls through to the issue below.
    }
    ctx.addIssue({ code: "custom", message: `"${value}" is not a site address like https://example.com.` });
    return z.NEVER;
  });

export const IntakeKey = z.strictObject({
  id: Id,
  name: z.string(),
  /** The first characters of the raw key, for telling keys apart. */
  prefix: z.string(),
  projectId: Id,
  /** The project's name, or null when it was deleted (the key then stops working). */
  projectName: z.string().nullable(),
  source: z.string(),
  /** Sites that may use the key from a browser; empty = only from a server (no Origin header). */
  allowedOrigins: z.array(z.string()),
  limitPerHour: z.number().int(),
  createdAt: Timestamp,
  lastUsedAt: Timestamp.nullable(),
  /** Reports it has added. */
  useCount: z.number().int().nonnegative(),
  revokedAt: Timestamp.nullable(),
});
export type IntakeKey = z.infer<typeof IntakeKey>;

export const CreateIntakeKey = z.strictObject({
  name: z.string().trim().min(1, "Give the key a name.").max(60),
  projectId: Id,
  source: IntakeSource,
  allowedOrigins: z.array(IntakeOrigin).max(20).default([]),
  limitPerHour: z.number().int().min(1).max(500).default(30),
});
export type CreateIntakeKey = z.infer<typeof CreateIntakeKey>;
export type CreateIntakeKeyInput = z.input<typeof CreateIntakeKey>;

/**
 * Changes an active key's name, sites or hourly limit (S5#23). Its project and site name stay: they are
 * what its reports are filed under, so a different project or source is a new key.
 */
export const UpdateIntakeKey = z
  .strictObject({
    name: z.string().trim().min(1, "Give the key a name.").max(60).optional(),
    allowedOrigins: z.array(IntakeOrigin).max(20).optional(),
    limitPerHour: z.number().int().min(1).max(500).optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined || value.allowedOrigins !== undefined || value.limitPerHour !== undefined,
    "Send a name, the sites or a limit.",
  );
export type UpdateIntakeKey = z.infer<typeof UpdateIntakeKey>;
export type UpdateIntakeKeyInput = z.input<typeof UpdateIntakeKey>;

/** Returned once by POST /intake-keys; the raw key is never stored. */
export const CreatedIntakeKey = z.strictObject({ key: IntakeKey, raw: z.string() });
export type CreatedIntakeKey = z.infer<typeof CreatedIntakeKey>;

const optionalText = (max: number) => z.string().trim().max(max).optional();

/** What another website sends to POST /intake. Unknown fields are refused. */
export const IntakeReport = z.strictObject({
  key: z.string().max(100),
  kind: FeedbackKind,
  title: z.string().trim().min(1, "Enter a title.").max(INTAKE_LIMITS.title),
  description: optionalText(INTAKE_LIMITS.description),
  /** Where on the site it happened (a path or URL). */
  page: optionalText(INTAKE_LIMITS.page),
  /** Who sent it and how to reach them, as the visitor typed them (unverified). */
  name: optionalText(INTAKE_LIMITS.name),
  contact: optionalText(INTAKE_LIMITS.contact),
  /** Leave empty: a field hidden from people. Bots fill it in, and their reports are dropped. */
  website: z.string().max(200).optional(),
});
export type IntakeReport = z.infer<typeof IntakeReport>;

export const IntakeReceived = z.strictObject({ received: z.literal(true) });
export type IntakeReceived = z.infer<typeof IntakeReceived>;
