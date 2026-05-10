import type { Issue } from "./issue.ts";
import type { LiveSession } from "./session.ts";
import type { RetryEntry } from "./retry.ts";

export interface RunningEntry {
  workerHandle: unknown;
  identifier: string;
  issue: Issue;
  session: LiveSession;
  retryAttempt: number;
  startedAt: Date;
}

export interface CodexTotals {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  secondsRunning: number;
}

export interface OrchestratorRuntimeState {
  pollIntervalMs: number;
  maxConcurrentAgents: number;
  running: Map<string, RunningEntry>;
  claimed: Set<string>;
  retryAttempts: Map<string, RetryEntry>;
  completed: Set<string>;
  codexTotals: CodexTotals;
  codexRateLimits: unknown;
}

export function makeInitialState(
  pollIntervalMs: number,
  maxConcurrentAgents: number,
): OrchestratorRuntimeState {
  return {
    pollIntervalMs,
    maxConcurrentAgents,
    running: new Map(),
    claimed: new Set(),
    retryAttempts: new Map(),
    completed: new Set(),
    codexTotals: { inputTokens: 0, outputTokens: 0, totalTokens: 0, secondsRunning: 0 },
    codexRateLimits: null,
  };
}
