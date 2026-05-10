import { describe, it, expect } from "vitest";
import { isStateIn, hasNonTerminalBlockers } from "../../domain/utils.ts";
import type { Issue } from "../../domain/issue.ts";

function makeIssue(
  overrides: Partial<Issue> & { id: string; identifier: string; title: string; state: string },
): Issue {
  return {
    description: null,
    priority: null,
    branch_name: null,
    url: null,
    labels: [],
    blocked_by: [],
    created_at: null,
    updated_at: null,
    ...overrides,
  };
}

describe("Orchestrator utils", () => {
  describe("isStateIn", () => {
    it("matches case-insensitively", () => {
      expect(isStateIn("todo", ["Todo", "In Progress"])).toBe(true);
      expect(isStateIn("TODO", ["Todo", "In Progress"])).toBe(true);
      expect(isStateIn("Done", ["todo"])).toBe(false);
    });

    it("returns false for empty list", () => {
      expect(isStateIn("Todo", [])).toBe(false);
    });
  });

  describe("hasNonTerminalBlockers", () => {
    it("returns true when blocker is non-terminal", () => {
      const issue = makeIssue({
        id: "1",
        identifier: "A",
        title: "A",
        state: "Todo",
        blocked_by: [{ id: "2", identifier: "B", state: "In Progress" }],
      });
      expect(hasNonTerminalBlockers(issue, ["Done", "Closed"])).toBe(true);
    });

    it("returns false when blocker is terminal", () => {
      const issue = makeIssue({
        id: "1",
        identifier: "A",
        title: "A",
        state: "Todo",
        blocked_by: [{ id: "2", identifier: "B", state: "Done" }],
      });
      expect(hasNonTerminalBlockers(issue, ["Done", "Closed"])).toBe(false);
    });

    it("returns false when no blockers", () => {
      const issue = makeIssue({ id: "1", identifier: "A", title: "A", state: "Todo" });
      expect(hasNonTerminalBlockers(issue, ["Done"])).toBe(false);
    });
  });
});
