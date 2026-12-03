import { type IntakeKey, PROJECT_COLORS, type Project } from "@organizer/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setSpace } from "../../lib/api.ts";
import { makeMe, type RecordedCall } from "../../test/render.tsx";
import { renderAppAt } from "../../test/renderApp.tsx";
import { deleteConsequences } from "./DeleteProject.tsx";
import { projectPatch } from "./EditProjectDialog.tsx";
import { freeProjectColor } from "./NewProjectDialog.tsx";

await import("./ProjectPage.tsx");

const LAZY_PAGE = { timeout: 5000 };
const T = "2026-11-01T09:00:00.000Z";
const PURPLE = "#A77BF3";
const NOT_FOUND = { status: 404, body: { error: { code: "not_found", message: "Not here." } } };

afterEach(() => {
  vi.unstubAllGlobals();
  setSpace(null);
});

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 1,
    slug: "module",
    name: "Module",
    description: "",
    color: PURPLE,
    archivedAt: null,
    createdAt: T,
    updatedAt: T,
    openCount: 0,
    ...overrides,
  };
}

function makeKey(overrides: Partial<IntakeKey> = {}): IntakeKey {
  return {
    id: 1,
    name: "Module site",
    prefix: "spi_Ab12Cd",
    projectId: 1,
    projectName: "Module",
    source: "module",
    allowedOrigins: [],
    limitPerHour: 30,
    createdAt: T,
    lastUsedAt: null,
    useCount: 0,
    revokedAt: null,
    ...overrides,
  };
}

/** Projects kept by the fake server, so a PATCH or DELETE shows on the next list. */
function renderProjects(start: Project[], path = "/projects/module", intakeKeys: IntakeKey[] = []) {
  let projects = [...start];
  return renderAppAt(path, (call: RecordedCall) => {
    const url = call.path.split("?")[0] ?? "";
    if (url === "/api/v1/projects") return { body: projects };
    if (url === "/api/v1/me") return { body: makeMe({ actor: "you", via: "session" }) };
    if (url === "/api/v1/intake-keys") return { body: intakeKeys };
    const one = /^\/api\/v1\/projects\/(\d+)$/.exec(url);
    if (one && call.method === "PATCH") {
      const id = Number(one[1]);
      projects = projects.map((p) => (p.id === id ? { ...p, ...(call.body as Partial<Project>) } : p));
      return { body: projects.find((p) => p.id === id) };
    }
    if (one && call.method === "DELETE") {
      projects = projects.filter((p) => p.id !== Number(one[1]));
      return { status: 204 };
    }
    if (url === "/api/v1/todos") return { body: { items: [], total: 0 } };
    if (url === "/api/v1/labels") return { body: [] };
    return NOT_FOUND;
  });
}

describe("editing a project", () => {
  it("changes the color from the project page and sends only what changed", async () => {
    const { calls } = renderProjects([
      makeProject(),
      makeProject({ id: 2, slug: "org", name: "Organizational" }),
    ]);
    fireEvent.click(await screen.findByRole("button", { name: "Edit project" }, LAZY_PAGE));
    const dialog = await screen.findByRole("dialog", { name: "Edit project" });
    expect((within(dialog).getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Module");
    expect((within(dialog).getByRole("radio", { name: PURPLE }) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(within(dialog).getByRole("radio", { name: "#36B37E" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit project" })).toBeNull());
    const patches = calls.filter((c) => c.method === "PATCH");
    expect(patches.map((c) => [c.path, c.body])).toEqual([["/api/v1/projects/1", { color: "#36B37E" }]]);
  });

  it("opens from the project's menu in the sidebar, with name and description", async () => {
    const { calls } = renderProjects([makeProject({ description: "Lecture notes" })], "/");
    fireEvent.click(await screen.findByRole("button", { name: "More for Module" }, LAZY_PAGE));
    // Radix opens the menu on pointer down; keyboard Enter works the same in jsdom.
    fireEvent.keyDown(screen.getByRole("button", { name: "More for Module" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit project" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit project" });
    const description = within(dialog).getByRole("textbox", { name: "Description" }) as HTMLTextAreaElement;
    expect(description.value).toBe("Lecture notes");

    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: " Uni " } });
    fireEvent.change(description, { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ name: "Uni", description: "" });
    expect(await screen.findByRole("link", { name: /Uni/ })).toBeTruthy();
  });
});

async function openEdit() {
  fireEvent.click(await screen.findByRole("button", { name: "Edit project" }, LAZY_PAGE));
  return screen.findByRole("dialog", { name: "Edit project" });
}

describe("deleting a project from Edit project (S5#24)", () => {
  it("deletes after typing the name, then goes to the Inbox where its todos went", async () => {
    const { calls, router } = renderProjects(
      [makeProject({ openCount: 3 }), makeProject({ id: 2, slug: "org", name: "Organizational" })],
      "/projects/module",
      [makeKey(), makeKey({ id: 2, revokedAt: T }), makeKey({ id: 3, projectId: 2 })],
    );
    const edit = await openEdit();
    fireEvent.click(within(edit).getByRole("button", { name: "Delete project…" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete Module?" });
    expect(within(dialog).getByText(/3 open, and the done ones too/)).toBeTruthy();
    expect(within(dialog).getByText("Its notes stay, without a project.")).toBeTruthy();
    // One active key of this project; the revoked one and the other project's are not counted.
    expect(await within(dialog).findByText(/Its intake key is deleted/)).toBeTruthy();
    const confirm = within(dialog).getByRole("button", { name: "Delete project" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    const name = within(dialog).getByRole("textbox", { name: "Type Module to confirm" });
    fireEvent.change(name, { target: { value: "Modul" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(name, { target: { value: " Module " } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(router.state.location.pathname).toBe("/inbox"));
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.path)).toEqual(["/api/v1/projects/1"]);
    expect(await screen.findByText("Deleted Module. Its todos are in the Inbox.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.queryByRole("link", { name: /^Module/ })).toBeNull());
  });

  it("goes back to the edit form with what was typed, and deletes nothing", async () => {
    const { calls } = renderProjects([makeProject()]);
    const edit = await openEdit();
    fireEvent.change(within(edit).getByRole("textbox", { name: "Name" }), { target: { value: "Uni" } });
    fireEvent.click(within(edit).getByRole("button", { name: "Delete project…" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Module?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));

    const again = await screen.findByRole("dialog", { name: "Edit project" });
    expect((within(again).getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Uni");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("opens straight to the confirmation from the sidebar menu, and Keep it closes it", async () => {
    const { calls, router } = renderProjects([makeProject()], "/");
    fireEvent.click(await screen.findByRole("button", { name: "More for Module" }, LAZY_PAGE));
    fireEvent.keyDown(screen.getByRole("button", { name: "More for Module" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete project" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Module?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    // Deleting from the sidebar on another page stays on that page.
    fireEvent.keyDown(screen.getByRole("button", { name: "More for Module" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete project" }));
    const again = await screen.findByRole("dialog", { name: "Delete Module?" });
    fireEvent.change(within(again).getByRole("textbox", { name: "Type Module to confirm" }), {
      target: { value: "Module" },
    });
    fireEvent.click(within(again).getByRole("button", { name: "Delete project" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe("/");
  });

  it("is not offered in a shared project's tab (its owners delete it under Share and settings)", async () => {
    setSpace(7);
    renderProjects([makeProject()]);
    const edit = await openEdit();
    expect(within(edit).queryByRole("button", { name: "Delete project…" })).toBeNull();
    fireEvent.keyDown(edit, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.keyDown(screen.getByRole("button", { name: "More for Module" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Edit project" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Delete project" })).toBeNull();
  });
});

describe("deleteConsequences", () => {
  it("names the open todos and the active keys, and leaves keys out while unknown", () => {
    expect(deleteConsequences(0, null)).toEqual([
      "Its todos, done ones included, move to the Inbox.",
      "Its notes stay, without a project.",
    ]);
    expect(deleteConsequences(2, 3)[2]).toBe("Its 3 intake keys are deleted: sites using them get refused.");
  });
});

describe("projectPatch", () => {
  const project = { name: "Module", description: "", color: PURPLE };

  it("is empty when nothing changed, also for a color in other case", () => {
    expect(projectPatch(project, { name: " Module ", description: "", color: PURPLE.toLowerCase() })).toEqual(
      {},
    );
  });
});

describe("freeProjectColor", () => {
  it("picks the first color no project uses yet, grey last", () => {
    expect(freeProjectColor([])).toBe(PROJECT_COLORS[1]);
    expect(freeProjectColor([{ color: "#4c9aff" }, { color: "#36B37E" }])).toBe("#FFB224");
    const allButGrey = PROJECT_COLORS.slice(1).map((color) => ({ color }));
    expect(freeProjectColor(allButGrey)).toBe(PROJECT_COLORS[0]);
    expect(freeProjectColor(PROJECT_COLORS.map((color) => ({ color })))).toBe(PROJECT_COLORS[1]);
  });
});
