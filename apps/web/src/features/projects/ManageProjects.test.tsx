import { type IntakeKey, PROJECT_COLORS, type Project, type Space } from "@organizer/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeMe, type RecordedCall } from "../../test/render.tsx";
import { renderAppAt } from "../../test/renderApp.tsx";
import { detailsPatch, deleteConsequences } from "./ProjectSettingsPage.tsx";
import { activeKeyCounts } from "./ProjectsPage.tsx";

// S5#23: one page to make, change, archive and delete projects, each with its own intake keys.

const T = "2026-11-01T09:00:00.000Z";
const NOT_FOUND = { status: 404, body: { error: { code: "not_found", message: "Not here." } } };
const RAW = `spi_${"Zz90".repeat(8)}`;

afterEach(() => vi.unstubAllGlobals());

const project = (id: number, slug: string, name: string, extra: Partial<Project> = {}): Project => ({
  id,
  slug,
  name,
  description: "",
  color: PROJECT_COLORS[2],
  archivedAt: null,
  createdAt: T,
  updatedAt: T,
  openCount: 3,
  ...extra,
});

function key(id: number, name: string, projectId: number, extra: Partial<IntakeKey> = {}): IntakeKey {
  return {
    id,
    name,
    prefix: "spi_Ab12Cd",
    projectId,
    projectName: projectId === 1 ? "GoH web" : "Racing",
    source: "goh-web",
    allowedOrigins: ["https://goh.omeldar.com"],
    limitPerHour: 30,
    createdAt: T,
    lastUsedAt: null,
    useCount: 2,
    revokedAt: null,
    ...extra,
  };
}

const space: Space = {
  id: 7,
  name: "Extranet",
  color: PROJECT_COLORS[3],
  system: null,
  projectSlug: "extranet",
  openCount: 5,
  role: "owner",
  members: [
    { accountId: 1, username: "lu", name: "Lu", role: "owner", addedAt: T },
    { accountId: 2, username: "bo", name: "Bo", role: "member", addedAt: T },
  ],
  createdAt: T,
};

function renderAt(path: string, via: "session" | "token" = "session") {
  let projects = [
    project(1, "goh-web", "GoH web"),
    project(2, "racing", "Racing", { openCount: 0 }),
    project(3, "old", "Old stuff", { archivedAt: T }),
  ];
  let keys = [
    key(11, "GoH form", 1),
    key(12, "GoH test form", 1),
    key(13, "Racing form", 2),
    key(14, "Old GoH", 1, { revokedAt: T }),
  ];
  const result = renderAppAt(path, (call: RecordedCall) => {
    const url = call.path.split("?")[0] ?? "";
    if (url === "/api/v1/me") return { body: makeMe({ actor: "lu", via }) };
    if (url === "/api/v1/spaces") return { body: [space] };
    if (url === "/api/v1/projects" && call.method === "GET") return { body: projects };
    if (url === "/api/v1/intake-keys" && call.method === "GET") return { body: keys };
    if (url === "/api/v1/intake-keys" && call.method === "POST") {
      const input = call.body as { name: string; projectId: number; source: string };
      const made = key(20, input.name, input.projectId, { source: input.source, useCount: 0 });
      keys = [made, ...keys];
      return { status: 201, body: { key: made, raw: RAW } };
    }
    const keyId = /^\/api\/v1\/intake-keys\/(\d+)$/.exec(url)?.[1];
    if (keyId && call.method === "PATCH") {
      const patch = call.body as Partial<IntakeKey>;
      keys = keys.map((k) => (k.id === Number(keyId) ? { ...k, ...patch } : k));
      return { body: keys.find((k) => k.id === Number(keyId)) };
    }
    const projectId = /^\/api\/v1\/projects\/(\d+)$/.exec(url)?.[1];
    if (projectId && call.method === "PATCH") {
      const patch = call.body as { archived?: boolean } & Partial<Project>;
      const { archived, ...rest } = patch;
      projects = projects.map((p) =>
        p.id === Number(projectId)
          ? { ...p, ...rest, ...(archived !== undefined && { archivedAt: archived ? T : null }) }
          : p,
      );
      return { body: projects.find((p) => p.id === Number(projectId)) };
    }
    if (projectId && call.method === "DELETE") {
      projects = projects.filter((p) => p.id !== Number(projectId));
      keys = keys.filter((k) => k.projectId !== Number(projectId));
      return { status: 204 };
    }
    return NOT_FOUND;
  });
  return result;
}

const PAGE = { timeout: 5000 };

describe("the projects page (S5#23)", () => {
  it("lists open projects with their address, open todos and active intake keys, archived ones folded", async () => {
    renderAt("/projects");
    const open = await screen.findByRole("list", { name: "Open projects" }, PAGE);
    const goh = within(open).getByText("GoH web").closest("li");
    expect(goh?.textContent).toContain("/projects/goh-web");
    // Two active keys; the revoked one does not count.
    expect(await within(goh as HTMLElement).findByText("2")).toBeTruthy();
    expect(within(open).queryByText("Old stuff")).toBeNull();
    expect(screen.getByText("Archived (1)").closest("details")?.open).toBe(false);
    expect(within(open).getByRole("link", { name: "Settings of Racing" }).getAttribute("href")).toBe(
      "/projects/racing/settings",
    );
  });

  it("archives and restores a project from its row", async () => {
    const { calls } = renderAt("/projects");
    const open = await screen.findByRole("list", { name: "Open projects" }, PAGE);
    const racing = within(open).getByText("Racing").closest("li") as HTMLElement;
    fireEvent.click(within(racing).getByRole("button", { name: "Archive" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")).toMatchObject({
        path: "/api/v1/projects/2",
        body: { archived: true },
      }),
    );
    expect(await screen.findByText("Archived (2)")).toBeTruthy();
    const archived = screen.getByRole("list", { name: "Archived projects" });
    const old = within(archived).getByText("Old stuff").closest("li") as HTMLElement;
    fireEvent.click(within(old).getByRole("button", { name: "Restore" }));
    await waitFor(() =>
      expect(calls.findLast((c) => c.method === "PATCH")).toMatchObject({
        path: "/api/v1/projects/3",
        body: { archived: false },
      }),
    );
  });

  it("lists shared projects with your role and opens Share and settings", async () => {
    renderAt("/projects");
    const shared = await screen.findByRole("list", { name: "Shared projects" }, PAGE);
    const row = within(shared).getByText("Extranet").closest("li") as HTMLElement;
    expect(row.textContent).toContain("Owner");
    fireEvent.click(within(row).getByRole("button", { name: "Share and settings of Extranet" }));
    expect(await screen.findByRole("dialog", { name: "Share Extranet" })).toBeTruthy();
  });

  it("leaves intake keys out for an API token", async () => {
    const { calls } = renderAt("/projects", "token");
    await screen.findByRole("list", { name: "Open projects" }, PAGE);
    expect(calls.some((c) => c.path.startsWith("/api/v1/intake-keys"))).toBe(false);
  });
});

describe("a project's settings page (S5#23)", () => {
  it("saves name and address and follows the new address", async () => {
    const user = userEvent.setup();
    const { calls, router } = renderAt("/projects/goh-web/settings");
    const details = await screen.findByRole("region", { name: "Details" }, PAGE);
    const name = within(details).getByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, "GoH website");
    const address = within(details).getByLabelText(/^Address/);
    await user.clear(address);
    await user.type(address, "GoH-Site");
    fireEvent.click(within(details).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")).toMatchObject({
        path: "/api/v1/projects/1",
        body: { name: "GoH website", slug: "goh-site" },
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/projects/goh-site/settings"));
  });

  it("refuses a bad address before sending", async () => {
    const user = userEvent.setup();
    const { calls } = renderAt("/projects/goh-web/settings");
    const details = await screen.findByRole("region", { name: "Details" }, PAGE);
    const address = within(details).getByLabelText(/^Address/);
    await user.clear(address);
    await user.type(address, "goh web!");
    fireEvent.click(within(details).getByRole("button", { name: "Save" }));
    expect((await within(details).findByRole("alert")).textContent).toContain("lowercase letters");
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("shows only this project's keys, makes one for it and changes one", async () => {
    const user = userEvent.setup();
    const { calls } = renderAt("/projects/goh-web/settings");
    const active = await screen.findByRole("list", { name: "Active intake keys" }, PAGE);
    expect(within(active).getByText("GoH form")).toBeTruthy();
    expect(within(active).queryByText("Racing form")).toBeNull();

    await user.click(screen.getByRole("button", { name: /New intake key/ }));
    const dialog = await screen.findByRole("dialog", { name: "New intake key" });
    // The project is this one: no choice to make.
    expect(within(dialog).queryByLabelText(/^Project/)).toBeNull();
    await user.type(within(dialog).getByLabelText(/^Name/), "GoH beta");
    await user.type(within(dialog).getByLabelText(/^Site name/), "goh-beta");
    await user.click(within(dialog).getByRole("button", { name: "Create key" }));
    expect(await screen.findByRole("region", { name: "New intake key GoH beta" })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ projectId: 1, source: "goh-beta" });

    fireEvent.click(within(active).getByRole("button", { name: "Change GoH form" }));
    const change = await screen.findByRole("dialog", { name: "Change GoH form" });
    const sites = within(change).getByLabelText(/^Sites that may send/);
    await user.clear(sites);
    await user.type(sites, "https://goh.omeldar.com\nhttps://goh-test.omeldar.com/");
    const limit = within(change).getByLabelText(/^Reports per hour/);
    await user.clear(limit);
    await user.type(limit, "60");
    await user.click(within(change).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")).toMatchObject({
        path: "/api/v1/intake-keys/11",
        body: {
          allowedOrigins: ["https://goh.omeldar.com", "https://goh-test.omeldar.com"],
          limitPerHour: 60,
        },
      }),
    );
  });

  it("deletes only after the name is typed, says where the todos go, and goes back to Projects", async () => {
    const user = userEvent.setup();
    const { calls, router } = renderAt("/projects/goh-web/settings");
    const section = await screen.findByRole("region", { name: "Delete" }, PAGE);
    await waitFor(() => expect(section.textContent).toContain("2 intake keys are deleted"));
    expect(section.textContent).toContain("move to the Inbox: 3 open");
    fireEvent.click(within(section).getByRole("button", { name: "Delete project" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete GoH web?" });
    const confirm = within(dialog).getByRole("button", { name: "Delete project" });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await user.type(within(dialog).getByLabelText(/^Type GoH web/), "GoH we");
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await user.type(within(dialog).getByLabelText(/^Type GoH web/), "b");
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    await user.click(confirm);
    await waitFor(() => expect(router.state.location.pathname).toBe("/projects"));
    expect(calls.find((c) => c.method === "DELETE")?.path).toBe("/api/v1/projects/1");
  });

  it("says an archived project's keys are refused and makes no new ones", async () => {
    renderAt("/projects/old/settings");
    expect(await screen.findByText(/Old stuff is archived/, undefined, PAGE)).toBeTruthy();
    expect((screen.getByRole("button", { name: /New intake key/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Restore project" })).toBeTruthy();
  });
});

describe("project settings helpers", () => {
  it("sends only what changed, the address included", () => {
    const p = project(1, "goh-web", "GoH web");
    expect(detailsPatch(p, { name: " GoH web ", description: "", color: p.color, slug: "goh-web" })).toEqual(
      {},
    );
    expect(
      detailsPatch(p, { name: "GoH", description: "Site", color: PROJECT_COLORS[4], slug: " goh " }),
    ).toEqual({ name: "GoH", description: "Site", color: PROJECT_COLORS[4], slug: "goh" });
  });

  it("names what a delete does", () => {
    expect(deleteConsequences(0, null)).toEqual([
      "Its todos, done ones included, move to the Inbox.",
      "Its notes stay, without a project.",
      "This cannot be undone. To keep it out of the way instead, archive it.",
    ]);
    expect(deleteConsequences(4, 1)[2]).toBe("Its intake key is deleted: sites using it get refused.");
  });

  it("counts active keys per project", () => {
    const counts = activeKeyCounts([key(1, "a", 1), key(2, "b", 1), key(3, "c", 2, { revokedAt: T })]);
    expect([...counts]).toEqual([[1, 2]]);
  });
});
