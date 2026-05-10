import { Context, Effect, Layer, Ref, Clock } from "effect";
import type { Issue } from "../domain/issue.ts";
import type { OrchestratorRuntimeState, RunningEntry } from "../domain/state.ts";
import { makeInitialState } from "../domain/state.ts";
import { calculateBackoffDelay } from "../domain/retry.ts";
import { isStateIn, hasNonTerminalBlockers } from "../domain/utils.ts";
import type { AgentEvent, WorkerResult } from "./agent-runner.ts";
import { DEFAULTS } from "../domain/config.ts";
import { ConfigResolver } from "./config-resolver.ts";
import { LinearClient } from "./linear-client.ts";
import { WorkspaceManager } from "./workspace-manager.ts";
import { AgentRunner } from "./agent-runner.ts";

function sortForDispatch(issues: ReadonlyArray<Issue>): ReadonlyArray<Issue> {
  return [...issues].sort((a, b) => {
    const pa = a.priority ?? Number.MAX_SAFE_INTEGER;
    const pb = b.priority ?? Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    const ca = a.created_at?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const cb = b.created_at?.getTime() ?? Number.MAX_SAFE_INTEGER;
    if (ca !== cb) return ca - cb;
    return a.identifier.localeCompare(b.identifier);
  });
}

function availableSlots(
  state: OrchestratorRuntimeState,
  maxConcurrent: number,
  maxByState: ReadonlyMap<string, number>,
  issueState: string,
): number {
  const global = Math.max(maxConcurrent - state.running.size, 0);
  const stateLimit = maxByState.get(issueState.toLowerCase());
  if (stateLimit == null) return global;
  const runningInState = [...state.running.values()].filter(
    (e) => e.issue.state.toLowerCase() === issueState.toLowerCase(),
  ).length;
  return Math.min(global, Math.max(stateLimit - runningInState, 0));
}

function emptySession() {
  return {
    sessionId: null as string | null,
    threadId: null as string | null,
    turnId: null as string | null,
    codexAppServerPid: null as string | null,
    lastCodexEvent: null as string | null,
    lastCodexTimestamp: null as Date | null,
    lastCodexMessage: null as string | null,
    codexInputTokens: 0,
    codexOutputTokens: 0,
    codexTotalTokens: 0,
    lastReportedInputTokens: 0,
    lastReportedOutputTokens: 0,
    lastReportedTotalTokens: 0,
    turnCount: 0,
  };
}

export class Orchestrator extends Context.Service<
  Orchestrator,
  {
    readonly start: Effect.Effect<void>;
    readonly stop: Effect.Effect<void>;
    readonly getState: Effect.Effect<OrchestratorRuntimeState>;
    readonly triggerRefresh: Effect.Effect<void>;
  }
>()("@symphony/Orchestrator") {}

export const OrchestratorLive = Layer.effect(
  Orchestrator,
  Effect.gen(function* () {
    const resolver = yield* ConfigResolver;
    const linear = yield* LinearClient;
    const wsManager = yield* WorkspaceManager;
    const agentRunner = yield* AgentRunner;

    const stateRef = yield* Ref.make<OrchestratorRuntimeState | null>(null);
    let refreshRequested = false;

    const getOrCreateState: Effect.Effect<OrchestratorRuntimeState> = Effect.gen(function* () {
      const current = yield* Ref.get(stateRef);
      if (current) return current;
      const cfg = yield* resolver.config;
      const initial = makeInitialState(cfg.polling.intervalMs, cfg.agent.maxConcurrentAgents);
      yield* Ref.set(stateRef, initial);
      return initial;
    });

    const addRuntimeSeconds = (
      state: OrchestratorRuntimeState,
      entry: RunningEntry,
    ): Effect.Effect<void> =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        state.codexTotals.secondsRunning += (now - entry.startedAt.getTime()) / 1000;
        state.codexTotals.inputTokens += entry.session.codexInputTokens;
        state.codexTotals.outputTokens += entry.session.codexOutputTokens;
        state.codexTotals.totalTokens += entry.session.codexTotalTokens;
      });

    const terminateWorker = (issueId: string, cleanupWorkspace: boolean): Effect.Effect<void> =>
      Effect.gen(function* () {
        const state = yield* getOrCreateState;
        const entry = state.running.get(issueId);
        if (!entry) return;
        state.running.delete(issueId);
        if (cleanupWorkspace) {
          yield* wsManager.removeWorkspace(entry.identifier).pipe(Effect.catch(() => Effect.void));
        }
        yield* addRuntimeSeconds(state, entry);
        state.claimed.delete(issueId);
        state.completed.add(issueId);
        yield* Effect.logInfo("Worker terminated", {
          issue_id: issueId,
          issue_identifier: entry.identifier,
          cleanup: cleanupWorkspace,
        });
      });

    const scheduleRetry = (
      state: OrchestratorRuntimeState,
      issueId: string,
      attempt: number,
      opts: { identifier: string; delayType: "continuation" | "failure"; error: string | null },
    ): Effect.Effect<void> =>
      Effect.gen(function* () {
        const cfg = yield* resolver.config;
        const delayMs =
          opts.delayType === "continuation"
            ? DEFAULTS.CONTINUATION_RETRY_DELAY_MS
            : calculateBackoffDelay(attempt, cfg.agent.maxRetryBackoffMs);
        const now = yield* Clock.currentTimeMillis;

        state.retryAttempts.set(issueId, {
          issueId,
          identifier: opts.identifier,
          attempt,
          dueAtMs: now + delayMs,
          error: opts.error,
          delayType: opts.delayType,
        });
        state.claimed.add(issueId);

        yield* Effect.logDebug("Scheduled retry", {
          issue_id: issueId,
          issue_identifier: opts.identifier,
          attempt,
          delay_ms: delayMs,
        });

        yield* Effect.sleep(delayMs).pipe(
          Effect.flatMap(() => handleRetryTimer(issueId)),
          Effect.forkDetach,
        );
      });

    const dispatchIssue = (issue: Issue, attempt: number | null): Effect.Effect<void> =>
      Effect.gen(function* () {
        const state = yield* getOrCreateState;

        const onEvent = (event: AgentEvent): Effect.Effect<void> => {
          const entry = state.running.get(issue.id);
          if (!entry) return Effect.void;
          if (event.usage) {
            entry.session.codexInputTokens =
              event.usage.input_tokens ?? entry.session.codexInputTokens;
            entry.session.codexOutputTokens =
              event.usage.output_tokens ?? entry.session.codexOutputTokens;
            entry.session.codexTotalTokens =
              event.usage.total_tokens ?? entry.session.codexTotalTokens;
          }
          if (event.codexAppServerPid) entry.session.codexAppServerPid = event.codexAppServerPid;
          entry.session.lastCodexEvent = event.event;
          entry.session.lastCodexTimestamp = event.timestamp;
          return Effect.void;
        };

        const result: WorkerResult = yield* agentRunner
          .runAgentAttempt(issue, attempt, onEvent)
          .pipe(
            Effect.catch((err: unknown) =>
              Effect.succeed<WorkerResult>({
                issueId: issue.id,
                identifier: issue.identifier,
                reason: "failed",
                session: emptySession(),
                error: String(err),
              }),
            ),
          );

        const entry = state.running.get(issue.id);
        state.running.delete(issue.id);
        if (entry) yield* addRuntimeSeconds(state, entry);

        if (result.reason === "normal") {
          state.completed.add(issue.id);
          yield* scheduleRetry(state, issue.id, 1, {
            identifier: result.identifier,
            delayType: "continuation",
            error: null,
          });
        } else {
          const nextAttempt = (entry?.retryAttempt ?? 0) + 1;
          yield* scheduleRetry(state, issue.id, nextAttempt, {
            identifier: result.identifier,
            delayType: "failure",
            error: result.error ?? "worker exited abnormally",
          });
        }
        state.claimed.delete(issue.id);
      }).pipe(Effect.forkDetach);

    const handleRetryTimer = (issueId: string): Effect.Effect<void> =>
      Effect.gen(function* () {
        const state = yield* getOrCreateState;
        const retryEntry = state.retryAttempts.get(issueId);
        if (!retryEntry) return;
        state.retryAttempts.delete(issueId);

        const cfg = yield* resolver.config;
        const candidates = yield* linear
          .fetchCandidateIssues()
          .pipe(Effect.catch(() => Effect.succeed<ReadonlyArray<Issue>>([])));
        const issue = candidates.find((i) => i.id === issueId);

        if (!issue) {
          state.claimed.delete(issueId);
          return;
        }

        const slots = availableSlots(
          state,
          cfg.agent.maxConcurrentAgents,
          cfg.agent.maxConcurrentAgentsByState,
          issue.state,
        );
        if (slots === 0) {
          yield* scheduleRetry(state, issueId, retryEntry.attempt + 1, {
            identifier: issue.identifier,
            delayType: "failure",
            error: "no available orchestrator slots",
          });
          return;
        }

        state.running.set(issueId, {
          workerHandle: null,
          identifier: issue.identifier,
          issue,
          session: emptySession(),
          retryAttempt: retryEntry.attempt,
          startedAt: new Date(),
        });
        yield* dispatchIssue(issue, retryEntry.attempt);
      });

    const reconcileRunning: Effect.Effect<void> = Effect.gen(function* () {
      const state = yield* getOrCreateState;
      const cfg = yield* resolver.config;

      if (cfg.codex.stallTimeoutMs > 0) {
        const now = yield* Clock.currentTimeMillis;
        for (const [issueId, entry] of state.running) {
          const lastActivity =
            entry.session.lastCodexTimestamp?.getTime() ?? entry.startedAt.getTime();
          if (now - lastActivity > cfg.codex.stallTimeoutMs) {
            yield* Effect.logWarning("Stall detected", { issue_id: issueId });
            yield* terminateWorker(issueId, true);
          }
        }
      }

      if (state.running.size === 0) return;

      const runningIds = [...state.running.keys()];
      yield* Effect.gen(function* () {
        const refreshed = yield* linear.fetchIssueStatesByIds(runningIds);
        for (const issue of refreshed) {
          if (isStateIn(issue.state, cfg.tracker.terminalStates)) {
            yield* terminateWorker(issue.id, true);
          } else if (isStateIn(issue.state, cfg.tracker.activeStates)) {
            const entry = state.running.get(issue.id);
            if (entry) state.running.set(issue.id, { ...entry, issue });
          } else {
            yield* terminateWorker(issue.id, false);
          }
        }
      }).pipe(
        Effect.catch(() => Effect.logDebug("Reconciliation refresh failed, keeping workers")),
      );
    });

    const tick: Effect.Effect<void> = Effect.gen(function* () {
      const state = yield* getOrCreateState;
      const cfg = yield* resolver.config;

      state.pollIntervalMs = cfg.polling.intervalMs;
      state.maxConcurrentAgents = cfg.agent.maxConcurrentAgents;

      yield* reconcileRunning;

      const validation = yield* resolver.validate.pipe(Effect.result);
      if (validation._tag === "Failure") {
        const fail = validation;
        yield* Effect.logWarning("Dispatch validation failed", { reasons: fail.failure.reasons });
        return;
      }

      const issues = yield* linear
        .fetchCandidateIssues()
        .pipe(Effect.catch(() => Effect.succeed<ReadonlyArray<Issue>>([])));

      for (const issue of sortForDispatch(issues)) {
        if (state.running.size >= state.maxConcurrentAgents) break;
        if (!issue.id || !issue.identifier || !issue.title || !issue.state) continue;
        if (!isStateIn(issue.state, cfg.tracker.activeStates)) continue;
        if (isStateIn(issue.state, cfg.tracker.terminalStates)) continue;
        if (state.running.has(issue.id) || state.claimed.has(issue.id)) continue;
        if (
          issue.state.toLowerCase() === "todo" &&
          hasNonTerminalBlockers(issue, cfg.tracker.terminalStates)
        )
          continue;

        const slots = availableSlots(
          state,
          cfg.agent.maxConcurrentAgents,
          cfg.agent.maxConcurrentAgentsByState,
          issue.state,
        );
        if (slots === 0) break;

        state.claimed.add(issue.id);
        yield* dispatchIssue(issue, null);
      }
    });

    const start = Effect.gen(function* () {
      const validation = yield* resolver.validate.pipe(Effect.result);
      if (validation._tag === "Failure") {
        const fail = validation;
        yield* Effect.logError("Startup validation failed", { reasons: fail.failure.reasons });
        return yield* fail.failure;
      }

      const cfg = yield* resolver.config;

      yield* Effect.gen(function* () {
        const terminalIssues = yield* linear.fetchIssuesByStates(cfg.tracker.terminalStates);
        for (const issue of terminalIssues) yield* wsManager.cleanupTerminal(issue.identifier);
        yield* Effect.logInfo("Startup cleanup completed", {
          terminalIssues: terminalIssues.length,
        });
      }).pipe(Effect.catch(() => Effect.logWarning("Startup cleanup failed, continuing")));

      yield* Effect.logInfo("Symphony orchestrator started", {
        poll_interval_ms: cfg.polling.intervalMs,
        max_concurrent_agents: cfg.agent.maxConcurrentAgents,
        workspace_root: cfg.workspace.root,
        tracker: cfg.tracker.kind,
        project: cfg.tracker.projectSlug,
      });

      yield* tick;

      yield* Effect.forever(
        Effect.gen(function* () {
          const currentState = yield* getOrCreateState;
          const delayMs = refreshRequested ? 0 : currentState.pollIntervalMs;
          refreshRequested = false;
          yield* Effect.sleep(delayMs);
          yield* tick;
        }),
      ).pipe(Effect.forkDetach);
    });

    const stop = Effect.logInfo("Orchestrator stopping");
    const getState = getOrCreateState;
    const triggerRefresh = Effect.sync(() => {
      refreshRequested = true;
    });

    return { start, stop, getState, triggerRefresh } as Orchestrator["Service"];
  }),
);
