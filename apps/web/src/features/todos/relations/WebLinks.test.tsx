import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTodo, mockApi, renderWithApp } from "../../../test/render.tsx";
import { issueTooltip, WebLinks } from "./WebLinks.tsx";

afterEach(() => vi.unstubAllGlobals());

describe("WebLinks issue states (S5#20)", () => {
  it("shows open, merged and unknown next to issue links and leaves other links alone", async () => {
    const todo = makeTodo({
      id: 4,
      urls: [
        { id: 11, url: "https://github.com/o/r/issues/1", label: "" },
        { id: 12, url: "https://example.com/spec", label: "Spec" },
        { id: 13, url: "https://gitlab.com/g/p/-/merge_requests/4", label: "" },
        { id: 14, url: "https://github.com/o/private/issues/5", label: "" },
      ],
    });
    const calls = mockApi(({ path }) => {
      if (path === "/api/v1/todos/4/issues") {
        return {
          body: [
            {
              urlId: 11,
              provider: "github",
              kind: "issue",
              ref: "o/r#1",
              state: "open",
              title: "Login fails",
              problem: null,
            },
            {
              urlId: 13,
              provider: "gitlab",
              kind: "pull",
              ref: "g/p!4",
              state: "merged",
              title: "Fix",
              problem: null,
            },
            {
              urlId: 14,
              provider: "github",
              kind: "issue",
              ref: "o/private#5",
              state: "unknown",
              title: null,
              problem: "not_found",
            },
          ],
        };
      }
      return { status: 404, body: { error: { code: "not_found", message: "no" } } };
    });
    renderWithApp(<WebLinks todo={todo} />);

    const open = await screen.findByText("Open");
    expect(open.getAttribute("title")).toBe("Issue o/r#1: open. Login fails");
    expect(screen.getByText("Merged").getAttribute("title")).toBe("Merge request g/p!4: merged. Fix");
    expect(screen.getByText("Unknown").getAttribute("title")).toBe(
      "Issue o/private#5: not found, or private (the server has no access).",
    );
    expect(screen.getByText("Spec").closest("li")?.textContent).not.toMatch(/Open|Closed|Merged|Unknown/);
    expect(calls.filter((c) => c.path === "/api/v1/todos/4/issues")).toHaveLength(1);
  });

  it("asks nothing when no link is an issue", async () => {
    const calls = mockApi(() => ({ body: [] }));
    renderWithApp(
      <WebLinks todo={makeTodo({ id: 6, urls: [{ id: 1, url: "https://example.com/a", label: "" }] })} />,
    );
    await screen.findByText("example.com/a");
    expect(calls.some((c) => c.path.includes("/issues"))).toBe(false);
  });

  it("says when GitHub did not answer", () => {
    expect(
      issueTooltip({
        urlId: 1,
        provider: "github",
        kind: "pull",
        ref: "o/r#2",
        state: "unknown",
        title: null,
        problem: "unavailable",
      }),
    ).toBe("Pull request o/r#2: GitHub did not answer. Try again later.");
  });
});
