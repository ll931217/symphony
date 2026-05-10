import { Context, Effect, Layer } from "effect";
import { spawn, type ChildProcess } from "node:child_process";
import type { Issue } from "../domain/issue.ts";
import type { LiveSession } from "../domain/session.ts";
import { makeEmptySession, composeSessionId } from "../domain/session.ts";
import { AgentError } from "../domain/errors.ts";
import { ConfigResolver } from "./config-resolver.ts";
import { WorkspaceManager } from "./workspace-manager.ts";
import { PromptRenderer } from "./prompt-renderer.ts";

export interface AgentEvent {
  event: string;
  timestamp: Date;
  codexAppServerPid?: string | null;
  usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number } | null;
  payload?: unknown;
}

export interface WorkerResult {
  issueId: string;
  identifier: string;
  reason: "normal" | "failed";
  session: LiveSession;
  error?: string;
}

export class AgentRunner extends Context.Service<
  AgentRunner,
  {
    readonly runAgentAttempt: (
      issue: Issue,
      attempt: number | null,
      onEvent: (event: AgentEvent) => Effect.Effect<void>,
    ) => Effect.Effect<WorkerResult, AgentError>;
  }
>()("@symphony/AgentRunner") {}

interface CodexProcess {
  proc: ChildProcess;
  write: (msg: object) => void;
}

function launchCodexProcess(command: string, cwd: string): Effect.Effect<CodexProcess, Error> {
  return Effect.sync(() => {
    const proc = spawn("bash", ["-lc", command], {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env },
    });

    const write = (msg: object) => {
      proc.stdin?.write(JSON.stringify(msg) + "\n");
    };

    return { proc, write };
  });
}

export const AgentRunnerLive = Layer.effect(
  AgentRunner,
  Effect.gen(function* () {
    const resolver = yield* ConfigResolver;
    const wsManager = yield* WorkspaceManager;
    const promptRenderer = yield* PromptRenderer;

    const runAgentAttempt = (
      issue: Issue,
      attempt: number | null,
      onEvent: (event: AgentEvent) => Effect.Effect<void>,
    ): Effect.Effect<WorkerResult, AgentError> =>
      Effect.gen(function* () {
        const cfg = yield* resolver.config;

        const workspace = yield* wsManager
          .createForIssue(issue.identifier)
          .pipe(
            Effect.mapError(
              (e) => new AgentError({ category: "invalid_workspace_cwd", message: e.message }),
            ),
          );

        if (cfg.hooks.beforeRun) {
          yield* wsManager.runHook(cfg.hooks.beforeRun, workspace.path).pipe(
            Effect.mapError(
              (e) =>
                new AgentError({
                  category: "invalid_workspace_cwd",
                  message: `before_run hook failed: ${e.message}`,
                }),
            ),
          );
        }

        const prompt = yield* promptRenderer.render(issue, attempt).pipe(
          Effect.mapError(
            (e) =>
              new AgentError({
                category: "response_error",
                message: `prompt render failed: ${e.reason}`,
              }),
          ),
        );

        const session = makeEmptySession();
        let lastError: string | null = null;

        const { proc, write } = yield* launchCodexProcess(cfg.codex.command, workspace.path).pipe(
          Effect.mapError(
            (e: Error) => new AgentError({ category: "codex_not_found", message: e.message }),
          ),
        );

        session.codexAppServerPid = String(proc.pid ?? 0);
        yield* onEvent({
          event: "session_started",
          timestamp: new Date(),
          codexAppServerPid: session.codexAppServerPid,
        });

        const turnResult = yield* Effect.result(
          Effect.gen(function* () {
            const threadId = `thread-${Date.now()}`;
            session.threadId = threadId;
            write({ method: "initialize", params: { clientCapabilities: {} } });

            const maxTurns = cfg.agent.maxTurns;
            for (let tn = 1; tn <= maxTurns; tn++) {
              const turnPrompt =
                tn === 1 ? prompt : yield* promptRenderer.renderContinuation(issue, tn, maxTurns);
              const turnId = `turn-${tn}`;
              session.turnId = turnId;
              session.sessionId = composeSessionId(threadId, turnId);
              session.turnCount = tn;

              write({
                method: "turn/start",
                params: { prompt: turnPrompt, title: `${issue.identifier}: ${issue.title}` },
              });
              yield* onEvent({
                event: "notification",
                timestamp: new Date(),
                payload: { message: `Turn ${tn} started` },
              });
            }
          }),
        );
        if (turnResult._tag === "Failure") lastError = String(turnResult.failure);
        yield* Effect.sync(() => {
          try {
            proc.kill();
          } catch {}
        });

        if (cfg.hooks.afterRun) {
          yield* wsManager
            .runHook(cfg.hooks.afterRun, workspace.path)
            .pipe(Effect.catch(() => Effect.void));
        }

        return {
          issueId: issue.id,
          identifier: issue.identifier,
          reason: lastError ? "failed" : "normal",
          session,
          error: lastError ?? undefined,
        };
      });

    return { runAgentAttempt } as AgentRunner["Service"];
  }),
);
