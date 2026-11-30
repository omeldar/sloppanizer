import type { IntakeKey } from "@organizer/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeMe, mockApi, renderWithApp } from "../../test/render.tsx";
import { formSnippet, intakeKeyPatch, IntakeKeysPage, parseOrigins } from "./IntakeKeysPage.tsx";

const T = "2026-11-01T09:00:00.000Z";
const RAW = `spi_${"A1b2".repeat(8)}`;
const project = (id: number, slug: string, name: string) => ({
  id,
  slug,
  name,
  description: "",
  color: "#4C9AFF",
  archivedAt: null,
  createdAt: T,
  updatedAt: T,
  openCount: 0,
});
const projects = [project(3, "goh-web", "GoH web"), project(4, "racing", "Racing")];

function key(id: number, name: string, overrides: Partial<IntakeKey> = {}): IntakeKey {
  return {
    id,
    name,
    prefix: "spi_Ab12Cd",
    projectId: 3,
    projectName: "GoH web",
    source: "goh-web",
    allowedOrigins: ["https://goh.omeldar.com"],
    limitPerHour: 30,
    createdAt: T,
    lastUsedAt: null,
    useCount: 4,
    revokedAt: null,
    ...overrides,
  };
}

afterEach(() => vi.unstubAllGlobals());

function setup() {
  let list: IntakeKey[] = [
    key(1, "GoH website"),
    key(2, "Old form", { revokedAt: "2026-11-05T10:00:00.000Z" }),
  ];
  const calls = mockApi(({ method, path, body }) => {
    if (path === "/api/v1/me") return { body: makeMe({ actor: "you", via: "session" }) };
    if (method === "GET" && path === "/api/v1/projects") return { body: projects };
    if (method === "GET" && path === "/api/v1/intake-keys") return { body: list };
    if (method === "POST" && path === "/api/v1/intake-keys") {
      const input = body as { name: string; projectId: number; source: string; allowedOrigins: string[] };
      const created = key(5, input.name, {
        projectId: input.projectId,
        projectName: "Racing",
        source: input.source,
        allowedOrigins: input.allowedOrigins,
        useCount: 0,
      });
      list = [created, ...list];
      return { status: 201, body: { key: created, raw: RAW } };
    }
    return { status: 404, body: { error: { code: "not_found", message: "Not found" } } };
  });
  return { calls, ...renderWithApp(<IntakeKeysPage />) };
}

describe("intake keys page (#60)", () => {
  it("lists active keys with project, sites and reports, and keeps revoked ones folded away", async () => {
    setup();
    const active = await screen.findByRole("list", { name: "Active intake keys" });
    expect(within(active).getByText("GoH website")).toBeTruthy();
    expect(within(active).getByText("goh.omeldar.com")).toBeTruthy();
    expect(within(active).getByText("4 (30/h)")).toBeTruthy();
    expect(within(active).queryByText("Old form")).toBeNull();
    expect(screen.getByText("Revoked (1)").closest("details")?.open).toBe(false);
  });

  it("makes a key for a project and shows it once with a form to copy", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    await screen.findByText("GoH website");
    await user.click(screen.getByRole("button", { name: /New intake key/ }));
    const dialog = await screen.findByRole("dialog", { name: "New intake key" });
    await user.type(within(dialog).getByLabelText(/^Name/), "Racing site");
    await waitFor(() => expect(within(dialog).getAllByRole("option")).toHaveLength(2));
    fireEvent.change(within(dialog).getByLabelText(/^Project/), { target: { value: "4" } });
    await user.type(within(dialog).getByLabelText(/^Site name/), "racing");
    await user.type(
      within(dialog).getByLabelText(/^Sites that may send/),
      "https://racing.omeldar.com/\nhttps://racing-test.omeldar.com",
    );
    await user.click(within(dialog).getByRole("button", { name: "Create key" }));

    const panel = await screen.findByRole("region", { name: "New intake key Racing site" });
    expect(within(panel).getByText(RAW)).toBeTruthy();
    expect(within(panel).getByText(/fetch\(/).textContent).toContain(`key: "${RAW}"`);
    const post = calls.find((c) => c.method === "POST");
    expect(post?.body).toEqual({
      name: "Racing site",
      projectId: 4,
      source: "racing",
      allowedOrigins: ["https://racing.omeldar.com", "https://racing-test.omeldar.com"],
      limitPerHour: 30,
    });
  });

  it("refuses a site address with a path before sending", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    await screen.findByText("GoH website");
    await user.click(screen.getByRole("button", { name: /New intake key/ }));
    const dialog = await screen.findByRole("dialog", { name: "New intake key" });
    await user.type(within(dialog).getByLabelText(/^Name/), "x");
    await user.type(within(dialog).getByLabelText(/^Site name/), "x");
    await user.type(within(dialog).getByLabelText(/^Sites that may send/), "https://a.example/form");
    await user.click(within(dialog).getByRole("button", { name: "Create key" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("is not a site address");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});

describe("intake helpers", () => {
  it("sends only what changed when a key is edited (S5#23)", () => {
    const item = key(1, "GoH website");
    const same = { name: " GoH website ", origins: ["https://goh.omeldar.com"], limitPerHour: 30 };
    expect(intakeKeyPatch(item, same)).toEqual({});
    expect(intakeKeyPatch(item, { ...same, origins: [] })).toEqual({ allowedOrigins: [] });
    expect(intakeKeyPatch(item, { name: "GoH", origins: same.origins, limitPerHour: 5 })).toEqual({
      name: "GoH",
      limitPerHour: 5,
    });
  });

  it("reads site addresses one per line or comma, without doubles", () => {
    expect(parseOrigins("https://A.example/, https://a.example\n http://localhost:5181 ")).toEqual({
      origins: ["https://a.example", "http://localhost:5181"],
      error: null,
    });
    expect(parseOrigins("").origins).toEqual([]);
    expect(parseOrigins("ftp://a.example").error).toContain("not a site address");
  });

  it("puts the key and the endpoint into the form, as JSON strings", () => {
    const html = formSnippet(RAW, "https://organizerapi.omeldar.cloud/api/v1/intake");
    expect(html).toContain('fetch("https://organizerapi.omeldar.cloud/api/v1/intake"');
    expect(html).toContain(`key: "${RAW}"`);
    expect(html).toContain('name="website"');
  });
});
