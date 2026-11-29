import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { oauthGrants, oauthRefreshTokens } from "../src/db/auth-schema.ts";
import { apiTokens } from "../src/db/schema.ts";
import { ACCESS_TTL_MS, REFRESH_GRACE_MS, REFRESH_TTL_MS } from "../src/services/oauth.ts";
import { makeApp, type TestApp } from "./helpers.ts";

const HOUR = 60 * 60 * 1000;

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const verifier = () => randomBytes(32).toString("base64url");
const challengeOf = (v: string) => createHash("sha256").update(v).digest("base64url");

async function register(t: TestApp, body: unknown = { client_name: "Claude", redirect_uris: [REDIRECT] }) {
  return t.app.inject({ method: "POST", url: "/oauth/register", payload: body as Record<string, unknown> });
}

/** Registration, consent and code exchange: the whole flow an MCP client runs. */
async function connect(t: TestApp, options: { grant?: "read" | "write"; scope?: string } = {}) {
  const client = (await register(t)).json() as { client_id: string };
  const v = verifier();
  const params = {
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: REDIRECT,
    code_challenge: challengeOf(v),
    code_challenge_method: "S256",
    state: "xyz",
    ...(options.scope ? { scope: options.scope } : {}),
  };
  const approved = await t.call("POST", "/api/v1/auth/oauth/approve", {
    ...params,
    grant: options.grant ?? "write",
  });
  expect(approved.statusCode).toBe(200);
  const redirectTo = new URL((approved.json() as { redirectTo: string }).redirectTo);
  expect(redirectTo.searchParams.get("state")).toBe("xyz");
  const code = redirectTo.searchParams.get("code") ?? "";
  const token = await t.app.inject({
    method: "POST",
    url: "/oauth/token",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: v,
      client_id: client.client_id,
      redirect_uri: REDIRECT,
    }).toString(),
  });
  expect(token.statusCode).toBe(200);
  return {
    clientId: client.client_id,
    code,
    v,
    tokens: token.json() as {
      access_token: string;
      refresh_token: string;
      scope: string;
      expires_in: number;
    },
  };
}

const tokenCall = (t: TestApp, body: Record<string, string>) =>
  t.app.inject({
    method: "POST",
    url: "/oauth/token",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: new URLSearchParams(body).toString(),
  });

const mcpList = (t: TestApp, raw: string) =>
  t.app.inject({
    method: "POST",
    url: "/api/v1/mcp",
    headers: {
      authorization: `Bearer ${raw}`,
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
    },
    payload: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  });

describe("OAuth for MCP clients", () => {
  it("publishes discovery metadata and points 401s of the MCP endpoint at it", async () => {
    const t = await makeApp();
    const unauthorized = await t.app.inject({ method: "POST", url: "/api/v1/mcp", payload: {} });
    expect(unauthorized.statusCode).toBe(401);
    const header = String(unauthorized.headers["www-authenticate"]);
    const metadataUrl = /resource_metadata="([^"]+)"/.exec(header)?.[1] ?? "";
    expect(metadataUrl).toMatch(/\/\.well-known\/oauth-protected-resource\/api\/v1\/mcp$/);

    const resource = await t.app.inject({ method: "GET", url: new URL(metadataUrl).pathname });
    expect(resource.statusCode).toBe(200);
    const { authorization_servers, resource: id } = resource.json() as {
      authorization_servers: string[];
      resource: string;
    };
    expect(id).toMatch(/\/api\/v1\/mcp$/);
    const server = await t.app.inject({ method: "GET", url: "/.well-known/oauth-authorization-server" });
    const meta = server.json() as Record<string, unknown>;
    expect(meta.issuer).toBe(authorization_servers[0]);
    expect(meta.code_challenge_methods_supported).toEqual(["S256"]);
    expect(String(meta.registration_endpoint)).toMatch(/\/oauth\/register$/);
  });

  it("runs the whole flow: register, consent, code, MCP call, refresh", async () => {
    const t = await makeApp();
    const { tokens, clientId } = await connect(t);
    expect(tokens.scope).toBe("write");
    expect((await mcpList(t, tokens.access_token)).statusCode).toBe(200);

    // The grant shows on the tokens page under the client's name.
    const list = (await t.call("GET", "/api/v1/tokens")).json() as { name: string }[];
    expect(list.map((x) => x.name)).toContain("Claude");

    const refreshed = await tokenCall(t, {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(refreshed.statusCode).toBe(200);
    const next = refreshed.json() as { access_token: string; refresh_token: string };
    expect(next.access_token).not.toBe(tokens.access_token);
    expect((await mcpList(t, tokens.access_token)).statusCode).toBe(401);
    expect((await mcpList(t, next.access_token)).statusCode).toBe(200);
    // The old refresh token is used up once the grace is over.
    t.advance(REFRESH_GRACE_MS + 1);
    const again = await tokenCall(t, { grant_type: "refresh_token", refresh_token: tokens.refresh_token });
    expect(again.statusCode).toBe(400);
    expect((again.json() as { error: string }).error).toBe("invalid_grant");
  });

  it("issues day-long access tokens and refreshes them past expiry, rotating the refresh token", async () => {
    const t = await makeApp();
    const { tokens, clientId } = await connect(t);
    expect(tokens.expires_in).toBe(ACCESS_TTL_MS / 1000);
    expect(tokens.expires_in).toBe(24 * 60 * 60);

    // A day later the access token has expired; the app refreshes and carries on.
    t.advance(25 * HOUR);
    expect((await mcpList(t, tokens.access_token)).statusCode).toBe(401);
    const first = await tokenCall(t, {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(first.statusCode).toBe(200);
    expect(first.headers["cache-control"]).toBe("no-store");
    const one = first.json() as { access_token: string; refresh_token: string; expires_in: number };
    expect(one.refresh_token).not.toBe(tokens.refresh_token);
    expect(one.expires_in).toBe(24 * 60 * 60);
    expect((await mcpList(t, one.access_token)).statusCode).toBe(200);

    // Rotated again the next day: each refresh token gives the next one.
    t.advance(25 * HOUR);
    const second = await tokenCall(t, { grant_type: "refresh_token", refresh_token: one.refresh_token });
    expect(second.statusCode).toBe(200);
    const two = second.json() as { access_token: string; refresh_token: string };
    expect((await mcpList(t, two.access_token)).statusCode).toBe(200);

    // While connected, the tokens page lists it as active until the grant ends, not the access token.
    const listed = (await t.call("GET", "/api/v1/tokens")).json() as { name: string; expiresAt: string }[];
    const claude = listed.find((x) => x.name === "Claude");
    expect(Date.parse(claude?.expiresAt ?? "")).toBe(t.deps.clock().getTime() + REFRESH_TTL_MS);
    t.advance(2 * ACCESS_TTL_MS);
    const later = (await t.call("GET", "/api/v1/tokens")).json() as { name: string; expiresAt: string }[];
    expect(Date.parse(later.find((x) => x.name === "Claude")?.expiresAt ?? "")).toBeGreaterThan(
      t.deps.clock().getTime(),
    );
    // A new token cannot take the connected app's name while its access token is expired.
    expect(
      (await t.call("POST", "/api/v1/tokens", { name: "Claude", scope: "read", expiresAt: null })).statusCode,
    ).toBe(409);
    expect(
      (await tokenCall(t, { grant_type: "refresh_token", refresh_token: two.refresh_token })).statusCode,
    ).toBe(200);
  });

  it("accepts a used refresh token again only within the grace, then ends the grant on reuse", async () => {
    const t = await makeApp();
    const { tokens } = await connect(t);
    t.advance(25 * HOUR);
    const refresh = (raw: string) => tokenCall(t, { grant_type: "refresh_token", refresh_token: raw });

    // Two refreshes at the same moment (or a lost answer and a retry): both work.
    const a = (await refresh(tokens.refresh_token)).json() as { access_token: string; refresh_token: string };
    t.advance(REFRESH_GRACE_MS / 2);
    const retried = await refresh(tokens.refresh_token);
    expect(retried.statusCode).toBe(200);
    const b = retried.json() as { access_token: string; refresh_token: string };
    // Only the newest access token works; the app that kept the other answer refreshes with it.
    expect((await mcpList(t, a.access_token)).statusCode).toBe(401);
    expect((await mcpList(t, b.access_token)).statusCode).toBe(200);
    const fromA = await refresh(a.refresh_token);
    expect(fromA.statusCode).toBe(200);
    const live = fromA.json() as { access_token: string; refresh_token: string };
    expect((await mcpList(t, live.access_token)).statusCode).toBe(200);

    // The first refresh token comes back after the grace: it was copied. The grant ends for everyone.
    t.advance(REFRESH_GRACE_MS);
    const reused = await refresh(tokens.refresh_token);
    expect(reused.statusCode).toBe(400);
    expect((reused.json() as { error: string }).error).toBe("invalid_grant");
    expect((await mcpList(t, live.access_token)).statusCode).toBe(401);
    expect((await refresh(live.refresh_token)).statusCode).toBe(400);
    expect((await refresh(b.refresh_token)).statusCode).toBe(400);
    const grants = t.deps.db.select().from(oauthGrants).all();
    expect(grants.every((g) => g.revokedAt !== null)).toBe(true);
    const list = (await t.call("GET", "/api/v1/tokens")).json() as {
      name: string;
      revokedAt: string | null;
    }[];
    expect(list.find((x) => x.name === "Claude")?.revokedAt).not.toBeNull();
  });

  it("refuses a refresh once the grant was not refreshed for its lifetime", async () => {
    const t = await makeApp();
    const { tokens } = await connect(t);
    t.advance(REFRESH_TTL_MS + HOUR);
    const res = await tokenCall(t, { grant_type: "refresh_token", refresh_token: tokens.refresh_token });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: string }).error).toBe("invalid_grant");
  });

  it("ends the grant when the account is disabled", async () => {
    const t = await makeApp();
    const boss = await t.asAccount({ username: "boss", role: "admin" });
    const { tokens } = await connect(t);
    expect((await boss.call("POST", `/api/v1/admin/accounts/${t.account.id}/disable`)).statusCode).toBe(200);
    expect((await mcpList(t, tokens.access_token)).statusCode).toBe(401);
    const res = await tokenCall(t, { grant_type: "refresh_token", refresh_token: tokens.refresh_token });
    expect(res.statusCode).toBe(400);
    // Enabling the account again does not bring the connection back: the app connects again.
    expect((await boss.call("POST", `/api/v1/admin/accounts/${t.account.id}/enable`)).statusCode).toBe(200);
    expect(
      (await tokenCall(t, { grant_type: "refresh_token", refresh_token: tokens.refresh_token })).statusCode,
    ).toBe(400);
  });

  it("keeps connections made before the change: their 30-day token and refresh token keep working", async () => {
    const t = await makeApp();
    const { tokens } = await connect(t);
    // What the migration leaves behind for a grant of the old code: a 30-day access token, one unused
    // refresh token row.
    const grant = t.deps.db.select().from(oauthGrants).get();
    const thirtyDays = new Date(t.deps.clock().getTime() + 30 * 24 * HOUR).toISOString();
    t.deps.db
      .update(apiTokens)
      .set({ expiresAt: thirtyDays })
      .where(eq(apiTokens.id, grant?.tokenId ?? 0))
      .run();
    expect(
      t.deps.db
        .select()
        .from(oauthRefreshTokens)
        .where(eq(oauthRefreshTokens.grantId, grant?.id ?? 0))
        .all(),
    ).toHaveLength(1);
    t.advance(20 * 24 * HOUR);
    expect((await mcpList(t, tokens.access_token)).statusCode).toBe(200);
    const res = await tokenCall(t, { grant_type: "refresh_token", refresh_token: tokens.refresh_token });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { expires_in: number }).expires_in).toBe(24 * 60 * 60);
  });

  it("uses a code only once and only with the right PKCE verifier", async () => {
    const t = await makeApp();
    const { code, v, clientId } = await connect(t);
    const reuse = await tokenCall(t, {
      grant_type: "authorization_code",
      code,
      code_verifier: v,
      client_id: clientId,
    });
    expect(reuse.statusCode).toBe(400);

    const client = (await register(t)).json() as { client_id: string };
    const approved = await t.call("POST", "/api/v1/auth/oauth/approve", {
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: REDIRECT,
      code_challenge: challengeOf(verifier()),
      code_challenge_method: "S256",
      grant: "write",
    });
    const fresh =
      new URL((approved.json() as { redirectTo: string }).redirectTo).searchParams.get("code") ?? "";
    const wrong = await tokenCall(t, {
      grant_type: "authorization_code",
      code: fresh,
      code_verifier: verifier(),
    });
    expect((wrong.json() as { error: string }).error).toBe("invalid_grant");
  });

  it("ends the grant when its token is revoked on the tokens page", async () => {
    const t = await makeApp();
    const { tokens } = await connect(t);
    const list = (await t.call("GET", "/api/v1/tokens")).json() as { id: number; name: string }[];
    const id = list.find((x) => x.name === "Claude")?.id;
    expect((await t.call("DELETE", `/api/v1/tokens/${id}`)).statusCode).toBeLessThan(300);
    expect((await mcpList(t, tokens.access_token)).statusCode).toBe(401);
    const refreshed = await tokenCall(t, {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    });
    expect(refreshed.statusCode).toBe(400);
  });

  it("revokes through the revocation endpoint", async () => {
    const t = await makeApp();
    const { tokens } = await connect(t);
    const res = await tokenCall(t, { token: tokens.refresh_token });
    expect(res.statusCode).toBe(400);
    const revoked = await t.app.inject({
      method: "POST",
      url: "/oauth/revoke",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: `token=${tokens.refresh_token}`,
    });
    expect(revoked.statusCode).toBe(200);
    expect((await mcpList(t, tokens.access_token)).statusCode).toBe(401);
  });

  it("gives read-only access when the user picks it or the client asks only for read", async () => {
    const t = await makeApp();
    const picked = await connect(t, { grant: "read" });
    expect(picked.tokens.scope).toBe("read");
    const asked = await connect(t, { scope: "read", grant: "write" });
    expect(asked.tokens.scope).toBe("read");
  });

  it("replaces the grant when the same app connects again", async () => {
    const t = await makeApp();
    const first = await connect(t);
    // A new registration is a new client; the same client connecting again replaces its grant.
    const v = verifier();
    const approved = await t.call("POST", "/api/v1/auth/oauth/approve", {
      response_type: "code",
      client_id: first.clientId,
      redirect_uri: REDIRECT,
      code_challenge: challengeOf(v),
      code_challenge_method: "S256",
      grant: "write",
    });
    const code =
      new URL((approved.json() as { redirectTo: string }).redirectTo).searchParams.get("code") ?? "";
    expect(
      (await tokenCall(t, { grant_type: "authorization_code", code, code_verifier: v })).statusCode,
    ).toBe(200);
    expect((await mcpList(t, first.tokens.access_token)).statusCode).toBe(401);
  });

  it("describes the request for the consent page and refuses foreign redirect URIs", async () => {
    const t = await makeApp();
    const client = (await register(t)).json() as { client_id: string };
    const base = {
      response_type: "code",
      client_id: client.client_id,
      code_challenge: challengeOf(verifier()),
      code_challenge_method: "S256",
      state: "s1",
    };
    const ok = await t.app.inject({
      method: "GET",
      url: `/api/v1/auth/oauth/request?${new URLSearchParams({ ...base, redirect_uri: REDIRECT })}`,
    });
    expect(ok.statusCode).toBe(200);
    const described = ok.json() as { clientName: string; redirectHost: string; denyUrl: string };
    expect(described.clientName).toBe("Claude");
    expect(described.redirectHost).toBe("claude.ai");
    expect((ok.json() as { clientRegisteredAt: string }).clientRegisteredAt).toBe(
      t.deps.clock().toISOString(),
    );
    expect(new URL(described.denyUrl).searchParams.get("error")).toBe("access_denied");

    const evil = await t.app.inject({
      method: "GET",
      url: `/api/v1/auth/oauth/request?${new URLSearchParams({ ...base, redirect_uri: "https://evil.example/cb" })}`,
    });
    expect(evil.statusCode).toBe(400);
    expect((evil.json() as { denyUrl?: string }).denyUrl).toBeUndefined();

    const browser = await t.app.inject({
      method: "GET",
      url: `/oauth/authorize?${new URLSearchParams({ ...base, redirect_uri: REDIRECT })}`,
    });
    expect(browser.statusCode).toBe(302);
    expect(String(browser.headers.location)).toMatch(/\/oauth\/authorize\?.*client_id=/);
    const badBrowser = await t.app.inject({
      method: "GET",
      url: `/oauth/authorize?${new URLSearchParams({ ...base, redirect_uri: "https://evil.example/cb" })}`,
    });
    expect(badBrowser.statusCode).toBe(400);
  });

  it("refuses unsafe redirect URIs at registration and allows any loopback port", async () => {
    const t = await makeApp();
    const refused = await Promise.all(
      ["http://example.com/cb", "javascript:alert(1)", "https://a.example/cb#frag"].map(
        async (uri) => (await register(t, { redirect_uris: [uri] })).statusCode,
      ),
    );
    expect(refused).toEqual([400, 400, 400]);
    const local = (
      await register(t, { client_name: "Claude Code", redirect_uris: ["http://localhost:33418/callback"] })
    ).json() as {
      client_id: string;
    };
    const res = await t.app.inject({
      method: "GET",
      url: `/api/v1/auth/oauth/request?${new URLSearchParams({
        response_type: "code",
        client_id: local.client_id,
        redirect_uri: "http://localhost:50123/callback",
        code_challenge: challengeOf(verifier()),
        code_challenge_method: "S256",
      })}`,
    });
    expect(res.statusCode).toBe(200);
  });

  it("lets only a browser session approve, never a token", async () => {
    const t = await makeApp();
    const client = (await register(t)).json() as { client_id: string };
    const raw = t.token("script", "write");
    const res = await t.withToken(raw, "POST", "/api/v1/auth/oauth/approve", {
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: REDIRECT,
      code_challenge: challengeOf(verifier()),
      code_challenge_method: "S256",
      grant: "write",
    });
    expect(res.statusCode).toBe(403);
  });

  it("answers CORS for any origin on the token endpoint, without the Origin check", async () => {
    const t = await makeApp();
    const preflight = await t.app.inject({
      method: "OPTIONS",
      url: "/oauth/token",
      headers: { origin: "https://inspector.example", "access-control-request-method": "POST" },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe("*");
    const res = await t.app.inject({
      method: "POST",
      url: "/oauth/register",
      headers: { origin: "https://inspector.example" },
      payload: { redirect_uris: [REDIRECT] },
    });
    expect(res.statusCode).toBe(201);
  });
});
