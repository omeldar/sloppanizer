import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp } from "../../test/render.tsx";
import { Blackboards } from "./Blackboards.tsx";

afterEach(() => vi.unstubAllGlobals());

const board = (id: string, title: string, direct = true) => ({
  id,
  title,
  url: `https://blackboard.omeldar.com/b/${id}`,
  count: 0,
  rev: 1,
  updatedAt: "2026-12-20T09:00:00.000Z",
  direct,
});
const place = (id: string, name: string, ref: string | null) => ({
  id,
  name,
  url: `https://blackboard.omeldar.com/p/${id}`,
  link: ref ? { ref, label: "Racing" } : null,
});
const show = () => renderWithApp(<Blackboards owner={{ kind: "todos", id: 4 }} title="Plan the track" />);

describe("Blackboards", () => {
  it("lists the boards; only a directly connected one can be disconnected", async () => {
    mockApi(() => ({
      body: { state: "ok", boards: [board("aaaaaa", "Ideas"), board("bbbbbb", "Map", false)] },
    }));
    show();
    const link = await screen.findByRole("link", { name: /Ideas/ });
    expect(link.getAttribute("href")).toBe("https://blackboard.omeldar.com/b/aaaaaa");
    expect(screen.getAllByRole("button", { name: /Disconnect/ })).toHaveLength(1);
  });

  it("makes a board named like the todo and sends the new tab there", async () => {
    const tab = {
      opener: {},
      location: { replace: vi.fn<(url: string) => void>() },
      close: vi.fn<() => void>(),
    };
    vi.stubGlobal("open", () => tab);
    const calls = mockApi(({ method }) =>
      method === "POST"
        ? { status: 201, body: board("cccccc", "Plan the track") }
        : { body: { state: "ok", boards: [] } },
    );
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New blackboard" }));
    await waitFor(() =>
      expect(tab.location.replace).toHaveBeenCalledWith("https://blackboard.omeldar.com/b/cccccc"),
    );
    expect(tab.opener).toBeNull();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ title: "Plan the track" });
  });

  it("offers only boards that are not connected yet", async () => {
    mockApi(({ path }) => ({
      body: {
        state: "ok",
        boards:
          path === "/api/v1/blackboards"
            ? [board("aaaaaa", "Ideas"), board("dddddd", "Other")]
            : [board("aaaaaa", "Ideas")],
      },
    }));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Choose a blackboard", "Other"]);
  });

  it("links a whole Blackboard project, shows the link and takes it off", async () => {
    const linked = place("pppppp", "Track plans", "P4");
    const calls = mockApi(({ path, method }) => {
      if (path === "/api/v1/blackboards/projects")
        return {
          body: {
            state: "ok",
            projects: [linked, place("qqqqqq", "Ideas", null), place("rrrrrr", "Old", "P9")],
          },
        };
      if (method !== "GET") return { status: method === "POST" ? 200 : 204, body: linked };
      return { body: { state: "ok", boards: [board("aaaaaa", "Map", false)], projects: [linked] } };
    });
    renderWithApp(<Blackboards owner={{ kind: "projects", id: 4 }} title="Racing" />);
    expect((await screen.findByRole("link", { name: "Track plans" })).getAttribute("href")).toBe(linked.url);
    fireEvent.click(screen.getByRole("button", { name: "Link a Blackboard project" }));
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "Choose a Blackboard project",
      "Ideas",
      "Old (now linked to Racing)",
    ]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "qqqqqq" } });
    const sent = (method: string) => calls.find((c) => c.method === method)?.path;
    await waitFor(() => expect(sent("POST")).toBe("/api/v1/projects/4/blackboard-projects/qqqqqq"));
    fireEvent.click(screen.getByRole("button", { name: "Unlink the Blackboard project Track plans" }));
    await waitFor(() => expect(sent("DELETE")).toBe("/api/v1/projects/4/blackboard-projects/pppppp"));
  });

  it("says how to start, and is hidden when the server is not connected", async () => {
    mockApi(() => ({ body: { state: "no_user", boards: [] } }));
    const first = show();
    expect(await screen.findByRole("link", { name: "open Blackboard once" })).toBeTruthy();
    first.unmount();
    const calls = mockApi(() => ({ body: { state: "off", boards: [] } }));
    show();
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(screen.queryByRole("region", { name: "Blackboards" })).toBeNull();
  });
});
