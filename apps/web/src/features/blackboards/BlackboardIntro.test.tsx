import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp } from "../../test/render.tsx";
import { BlackboardIntro } from "./BlackboardIntro.tsx";

afterEach(() => vi.unstubAllGlobals());

const profile = (seen: boolean | undefined) => ({
  id: 1,
  username: "mara",
  displayName: "Mara",
  firstName: "",
  lastName: "",
  color: "#8B95A5",
  role: "user",
  dateFormat: "dmy.",
  timeFormat: "24h",
  projectView: "list",
  ...(seen === undefined ? {} : { blackboardIntroSeen: seen }),
  omeldarLinked: true,
  timeZone: "Europe/Zurich",
  createdAt: "2026-11-15T09:00:00.000Z",
  security: {
    password: false,
    passwordChangedAt: null,
    totpSince: null,
    passkeys: 1,
    recoveryCodesLeft: 0,
    loginResetAt: null,
  },
});

function show(seen: boolean | undefined, state = "ok") {
  let saved = seen;
  const calls = mockApi(({ method, path }) => {
    if (path === "/api/v1/blackboards") return { body: { state, boards: [] } };
    if (method === "PATCH") saved = true;
    return { body: profile(saved) };
  });
  renderWithApp(<BlackboardIntro />);
  return calls;
}
const patches = (calls: ReturnType<typeof show>) =>
  calls.filter((c) => c.method === "PATCH").map((c) => c.body);

describe("BlackboardIntro", () => {
  it("leads through four pages, then opens Blackboard and stays away", async () => {
    const open = vi.fn<(url: string) => null>(() => null);
    vi.stubGlobal("open", open);
    const calls = show(false);
    await screen.findByRole("heading", { name: "Meet Blackboard" });
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("4 of 4")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open Blackboard" }));
    expect(open.mock.calls[0]?.[0]).toBe("https://blackboard.omeldar.com");
    await waitFor(() => expect(patches(calls)).toEqual([{ blackboardIntroSeen: true }]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("remembers a skip too", async () => {
    const calls = show(false, "no_user");
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["it was closed before", true, "ok"],
    ["the server does not know it yet", undefined, "ok"],
    ["Blackboard is not connected", false, "off"],
    ["Blackboard does not answer", false, "unavailable"],
  ] as const)("does not show when %s", async (_, seen, state) => {
    const calls = show(seen, state);
    await waitFor(() => expect(calls.some((c) => c.path === "/api/v1/account")).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
