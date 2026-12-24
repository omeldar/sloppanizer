import {
  ACCOUNT_KINDS,
  DATE_FORMATS,
  TIME_FORMATS,
  PROJECT_VIEWS,
  ACCOUNT_ROLES,
  ACCOUNT_STATUSES,
  REVOKE_REASONS,
  SESSION_METHODS,
  SPACE_ROLES,
} from "@organizer/shared";
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  blob,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

/**
 * Accounts and sign-in. User data lives in schema.ts, every row there points at accounts.id.
 * Secrets are never stored in the clear: passwords as argon2id PHC strings, the authenticator secret
 * encrypted with the data key (services/auth/crypto.ts), recovery, setup and reset codes and refresh
 * tokens as sha256 hex.
 */

const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(","));

export const accounts = sqliteTable(
  "accounts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** Lowercase, fixed after sign-up. */
    username: text("username").notNull().unique(),
    displayName: text("display_name").notNull(),
    /** Optional real name; feedback and shared projects show "First Last" when set, else the username. */
    firstName: text("first_name").notNull().default(""),
    lastName: text("last_name").notNull().default(""),
    /**
     * "user": a person who signs in. "space": the hidden owner of a shared project's data (services/spaces.ts);
     * it never signs in (its username starts with "~", which no sign-in form accepts).
     */
    kind: text("kind", { enum: ACCOUNT_KINDS }).notNull().default("user"),
    /** How the web app shows dates and times (packages/shared/src/formats.ts); preset from the region at sign-up. */
    dateFormat: text("date_format", { enum: DATE_FORMATS }).notNull().default("dmy."),
    timeFormat: text("time_format", { enum: TIME_FORMATS }).notNull().default("24h"),
    /** How project pages open without ?view= (S5#3). */
    projectView: text("project_view", { enum: PROJECT_VIEWS }).notNull().default("list"),
    /** The introduction to Blackboard was shown and closed. */
    blackboardIntroSeen: integer("blackboard_intro_seen", { mode: "boolean" }).notNull().default(false),
    /** The person's permanent id at auth.omeldar.com (`sub`, "usr_..."); null until they sign in there. */
    authSubject: text("auth_subject").unique(),
    color: text("color").notNull().default("#8B95A5"),
    timeZone: text("time_zone").notNull(),
    role: text("role", { enum: ACCOUNT_ROLES }).notNull().default("user"),
    status: text("status", { enum: ACCOUNT_STATUSES }).notNull(),
    signupNote: text("signup_note").notNull().default(""),
    /** NULL: passkey-only account, or an admin reset is open. */
    passwordHash: text("password_hash"),
    passwordChangedAt: text("password_changed_at"),
    /** `v1:<iv>:<ciphertext>:<tag>`; NULL without an authenticator. */
    totpSecretEnc: text("totp_secret_enc"),
    /** Highest accepted 30 s step (replay guard). */
    totpLastStep: integer("totp_last_step"),
    totpSince: text("totp_since"),
    /** 32 random bytes base64url: the WebAuthn user handle, never the account id. */
    webauthnUserId: text("webauthn_user_id").notNull().unique(),
    resetCodeHash: text("reset_code_hash"),
    resetExpiresAt: text("reset_expires_at"),
    /** Last admin reset of the login (the security page asks to check API tokens made before it). */
    loginResetAt: text("login_reset_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    approvedAt: text("approved_at"),
    approvedBy: integer("approved_by").references((): AnySQLiteColumn => accounts.id, {
      onDelete: "set null",
    }),
    disabledAt: text("disabled_at"),
    lastLoginAt: text("last_login_at"),
  },
  (t) => [
    index("accounts_status_idx").on(t.status),
    check("accounts_role_check", sql`${t.role} IN (${inList(ACCOUNT_ROLES)})`),
    check("accounts_status_check", sql`${t.status} IN (${inList(ACCOUNT_STATUSES)})`),
    check("accounts_kind_check", sql`${t.kind} IN (${inList(ACCOUNT_KINDS)})`),
  ],
);

/**
 * Shared projects. Each one is a space account (accounts.kind = "space") holding the project's data;
 * members open it in the web app under /u/<username>/shared/<space id> and every request carries the
 * X-Sloppanizer-Space header (http/security.ts). system_key "feedback" marks the Sloppanizer project
 * that bug reports and feature requests go to: its members are all admins (not stored).
 */
export const spaces = sqliteTable("spaces", {
  accountId: integer("account_id")
    .primaryKey()
    .references(() => accounts.id, { onDelete: "cascade" }),
  systemKey: text("system_key").unique(),
  createdBy: integer("created_by").references(() => accounts.id, { onDelete: "set null" }),
  createdAt: text("created_at").notNull(),
});

export const spaceMembers = sqliteTable(
  "space_members",
  {
    spaceId: integer("space_id")
      .notNull()
      .references(() => spaces.accountId, { onDelete: "cascade" }),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    role: text("role", { enum: SPACE_ROLES }).notNull(),
    addedAt: text("added_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.spaceId, t.accountId] }),
    index("space_members_account_idx").on(t.accountId),
    check("space_members_role_check", sql`${t.role} IN (${inList(SPACE_ROLES)})`),
  ],
);

/** Ten per account; each works once. A new set replaces the old one. */
export const recoveryCodes = sqliteTable(
  "recovery_codes",
  {
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** sha256 hex of the normalized code. */
    codeHash: text("code_hash").notNull(),
    createdAt: text("created_at").notNull(),
    usedAt: text("used_at"),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.codeHash] })],
);

export const passkeys = sqliteTable(
  "passkeys",
  {
    /** Credential id, base64url. */
    id: text("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    publicKey: blob("public_key", { mode: "buffer" }).notNull(),
    counter: integer("counter").notNull(),
    /** JSON array of AuthenticatorTransport. */
    transports: text("transports").notNull().default("[]"),
    deviceType: text("device_type", { enum: ["singleDevice", "multiDevice"] }).notNull(),
    backedUp: integer("backed_up", { mode: "boolean" }).notNull(),
    aaguid: text("aaguid").notNull().default(""),
    name: text("name").notNull(),
    createdAt: text("created_at").notNull(),
    lastUsedAt: text("last_used_at"),
  },
  (t) => [index("passkeys_account_idx").on(t.accountId)],
);

/** A signed-in browser. Access tokens name the session; every request checks it is still live. */
export const sessions = sqliteTable(
  "sessions",
  {
    /** 16 random bytes hex. */
    id: text("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    refreshHash: text("refresh_hash").notNull().unique(),
    /** The refresh token before the last rotation (60 s grace for a lost answer or two racing tabs). */
    prevRefreshHash: text("prev_refresh_hash"),
    rotatedAt: text("rotated_at"),
    method: text("method", { enum: SESSION_METHODS }).notNull(),
    /** Last full login or reauth (sensitive actions need it within 10 minutes). */
    authenticatedAt: text("authenticated_at").notNull(),
    createdAt: text("created_at").notNull(),
    lastUsedAt: text("last_used_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    revokedAt: text("revoked_at"),
    revokeReason: text("revoke_reason", { enum: REVOKE_REASONS }),
    userAgent: text("user_agent").notNull().default(""),
    ip: text("ip"),
    /** auth.omeldar.com's session id (`sid`) of an "oidc" sign-in: its back-channel logout ends this one. */
    authSid: text("auth_sid"),
  },
  (t) => [
    index("sessions_account_idx").on(t.accountId, t.revokedAt),
    check("sessions_method_check", sql`${t.method} IN (${inList(SESSION_METHODS)})`),
    check(
      "sessions_revoke_reason_check",
      sql`${t.revokeReason} IS NULL OR ${t.revokeReason} IN (${inList(REVOKE_REASONS)})`,
    ),
  ],
);

/**
 * Failed logins per typed username, also for names that do not exist (a lock says nothing about which
 * names exist). In the database so a restart does not reset a lock.
 */
export const loginThrottle = sqliteTable("login_throttle", {
  nameKey: text("name_key").primaryKey(),
  failures: integer("failures").notNull(),
  lockedUntil: text("locked_until"),
  lastFailureAt: text("last_failure_at").notNull(),
});

/** What admins (and the CLI and the system) did to accounts. Metadata only, never account contents. */
export const adminEvents = sqliteTable(
  "admin_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: text("at").notNull(),
    /** Admin username, "cli" or "system". */
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    /** Username the action was about. */
    target: text("target"),
    /** JSON metadata. */
    data: text("data").notNull().default("{}"),
  },
  (t) => [index("admin_events_at_idx").on(t.at)],
);

/** Instance-wide values (JSON): setupCodeHash, lastBackup. */
export const instanceSettings = sqliteTable("instance_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/**
 * OAuth clients (dynamic client registration, RFC 7591): MCP clients like claude.ai register themselves.
 * Public clients only (PKCE, no secret).
 */
export const oauthClients = sqliteTable("oauth_clients", {
  /** The client_id: 24 random bytes base64url. */
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** JSON array of the exact redirect URIs. */
  redirectUris: text("redirect_uris").notNull(),
  createdAt: text("created_at").notNull(),
  lastUsedAt: text("last_used_at"),
});

/**
 * One account's consent to one client. Its access token is an API token of the account (token_id, so
 * it shows on the tokens page and revoking it ends the grant); its refresh tokens are in
 * oauth_refresh_tokens. expires_at is when the grant ends unless it is refreshed before.
 */
export const oauthGrants = sqliteTable(
  "oauth_grants",
  {
    id: integer("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    tokenId: integer("token_id").notNull(),
    scope: text("scope", { enum: ["read", "write"] }).notNull(),
    createdAt: text("created_at").notNull(),
    refreshedAt: text("refreshed_at"),
    expiresAt: text("expires_at").notNull(),
    revokedAt: text("revoked_at"),
  },
  (t) => [
    index("oauth_grants_account_idx").on(t.accountId, t.clientId),
    check("oauth_grants_scope_check", sql`${t.scope} IN ('read','write')`),
  ],
);

/**
 * The refresh tokens of a grant (sha256), one row per token issued. A token works while it is unused, and
 * for a short grace after its first use (a lost answer, two refreshes at once); used later it counts as
 * stolen and ends the grant. Used rows are kept so that a late reuse is recognised.
 */
export const oauthRefreshTokens = sqliteTable(
  "oauth_refresh_tokens",
  {
    hash: text("hash").primaryKey(),
    grantId: integer("grant_id")
      .notNull()
      .references(() => oauthGrants.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull(),
    usedAt: text("used_at"),
  },
  (t) => [index("oauth_refresh_tokens_grant_idx").on(t.grantId)],
);

/**
 * The account's calendar feed: a secret link (stored as sha256) that calendar apps poll for the planner's
 * time blocks. One per account; resetting it replaces the secret.
 */
export const calendarFeeds = sqliteTable("calendar_feeds", {
  accountId: integer("account_id")
    .primaryKey()
    .references(() => accounts.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: text("created_at").notNull(),
  lastUsedAt: text("last_used_at"),
});

/**
 * The account's AI assistant: which provider, its models and the working day the planner fills. The
 * Claude API key is encrypted with the data key (purpose "ai-claude-key"); this table is never exported.
 */
export const aiSettings = sqliteTable("ai_settings", {
  accountId: integer("account_id")
    .primaryKey()
    .references(() => accounts.id, { onDelete: "cascade" }),
  provider: text("provider", { enum: ["none", "claude", "ollama"] })
    .notNull()
    .default("none"),
  claudeModel: text("claude_model").notNull().default("claude-opus-5-5"),
  claudeKeyEnc: text("claude_key_enc"),
  ollamaUrl: text("ollama_url").notNull().default("http://localhost:11434"),
  ollamaModel: text("ollama_model").notNull().default("jaahas/qwen3.5-uncensored:9b"),
  dayStart: text("day_start").notNull().default("09:00"),
  dayEnd: text("day_end").notNull().default("18:00"),
  updatedAt: text("updated_at").notNull(),
});

/**
 * "Draw on your phone" (S5#17): a short-lived, single-use link that lets a phone without a session send one
 * drawing into the account (own or a shared project's) of the person who opened it. Only the sha256 of
 * the token is stored, and it is cleared (null) as soon as the drawing arrives, so the link stops working.
 * Rows are pruned once expired; never exported.
 */
export const drawHandoffs = sqliteTable(
  "draw_handoffs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** Where the drawing is stored: the user's own account or a shared project's. */
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** The user who opened it (the member inside a shared project); only they can see what arrived. */
    creatorId: integer("creator_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** Who the stored file names as its author, as the history names them. */
    actor: text("actor").notNull(),
    tokenHash: text("token_hash").unique(),
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    receivedAt: text("received_at"),
    /** The stored drawing (an attachment of account_id), once the phone sent it. */
    attachmentId: integer("attachment_id"),
  },
  (t) => [
    index("draw_handoffs_expires_idx").on(t.expiresAt),
    index("draw_handoffs_creator_idx").on(t.creatorId),
  ],
);
