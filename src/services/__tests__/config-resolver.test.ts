import { describe, it, expect } from "vitest";
import { DEFAULTS } from "../../domain/config.ts";
import { sanitizeWorkspaceKey, isPathInsideRoot } from "../../domain/workspace.ts";
import { calculateBackoffDelay } from "../../domain/retry.ts";

describe("Workspace", () => {
  describe("sanitizeWorkspaceKey", () => {
    it("preserves safe characters", () => {
      expect(sanitizeWorkspaceKey("ABC-123")).toBe("ABC-123");
      expect(sanitizeWorkspaceKey("my.issue_v2")).toBe("my.issue_v2");
    });

    it("replaces unsafe characters with underscore", () => {
      expect(sanitizeWorkspaceKey("ABC 123")).toBe("ABC_123");
      expect(sanitizeWorkspaceKey("issue/feature")).toBe("issue_feature");
      expect(sanitizeWorkspaceKey("a@b#c")).toBe("a_b_c");
    });
  });

  describe("isPathInsideRoot", () => {
    it("allows paths inside root", () => {
      expect(isPathInsideRoot("/tmp/workspaces/ABC-123", "/tmp/workspaces")).toBe(true);
    });

    it("rejects paths outside root", () => {
      expect(isPathInsideRoot("/etc/passwd", "/tmp/workspaces")).toBe(false);
    });

    it("rejects path traversal", () => {
      expect(isPathInsideRoot("/tmp/workspaces/../etc/passwd", "/tmp/workspaces")).toBe(false);
    });

    it("allows root itself", () => {
      expect(isPathInsideRoot("/tmp/workspaces", "/tmp/workspaces")).toBe(true);
    });
  });
});

describe("Retry", () => {
  describe("calculateBackoffDelay", () => {
    it("calculates exponential backoff", () => {
      expect(calculateBackoffDelay(1, 300_000)).toBe(10_000);
      expect(calculateBackoffDelay(2, 300_000)).toBe(20_000);
      expect(calculateBackoffDelay(3, 300_000)).toBe(40_000);
    });

    it("caps at max backoff", () => {
      expect(calculateBackoffDelay(10, 300_000)).toBe(300_000);
    });
  });
});

describe("Config Defaults", () => {
  it("has expected default values", () => {
    expect(DEFAULTS.POLL_INTERVAL_MS).toBe(30_000);
    expect(DEFAULTS.MAX_CONCURRENT_AGENTS).toBe(10);
    expect(DEFAULTS.MAX_TURNS).toBe(20);
    expect(DEFAULTS.MAX_RETRY_BACKOFF_MS).toBe(300_000);
    expect(DEFAULTS.HOOK_TIMEOUT_MS).toBe(60_000);
    expect(DEFAULTS.LINEAR_PAGE_SIZE).toBe(50);
    expect(DEFAULTS.CONTINUATION_RETRY_DELAY_MS).toBe(1_000);
    expect(DEFAULTS.ACTIVE_STATES).toEqual(["Todo", "In Progress"]);
    expect(DEFAULTS.TERMINAL_STATES).toEqual([
      "Closed",
      "Cancelled",
      "Canceled",
      "Duplicate",
      "Done",
    ]);
  });
});
