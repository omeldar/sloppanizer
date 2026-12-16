import { API_PREFIX, IdParams, IssueState } from "@organizer/shared";
import { z } from "zod";
import type { IssueStates } from "../services/issues.ts";
import { type App, ctxOf, type Deps } from "./types.ts";

/** The state of GitHub and GitLab issues a todo links to (S5#20). */
export function issueRoutes(app: App, deps: Deps, issues: IssueStates): void {
  app.get(
    `${API_PREFIX}/todos/:id/issues`,
    {
      schema: {
        tags: ["todos"],
        summary:
          "State (open, closed, merged) of the GitHub issues and pull requests and GitLab issues and merge requests among a todo's web links",
        params: IdParams,
        response: { 200: z.array(IssueState) },
      },
    },
    async (request, reply) => {
      const states = await issues.forTodo(ctxOf(request, deps), request.params.id);
      return reply.header("cache-control", "private, max-age=60").send(states);
    },
  );
}
