import { Context, Effect, Layer } from "effect";
import { resolve, join } from "node:path";
import { mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { Workspace } from "../domain/workspace.ts";
import { sanitizeWorkspaceKey, isPathInsideRoot } from "../domain/workspace.ts";
import { WorkspaceError, HookError, HookTimeout } from "../domain/errors.ts";
import { ConfigResolver } from "./config-resolver.ts";
import { execWithTimeout } from "../domain/process.ts";

export class WorkspaceManager extends Context.Service<
  WorkspaceManager,
  {
    readonly createForIssue: (
      identifier: string,
    ) => Effect.Effect<Workspace, WorkspaceError | HookError | HookTimeout>;
    readonly removeWorkspace: (identifier: string) => Effect.Effect<void, WorkspaceError>;
    readonly getWorkspacePath: (identifier: string) => Effect.Effect<string>;
    readonly runHook: (
      script: string,
      workspacePath: string,
    ) => Effect.Effect<void, HookError | HookTimeout>;
    readonly cleanupTerminal: (identifier: string) => Effect.Effect<void>;
  }
>()("@symphony/WorkspaceManager") {}

export const WorkspaceManagerLive = Layer.effect(
  WorkspaceManager,
  Effect.gen(function* () {
    const resolver = yield* ConfigResolver;

    const getWorkspaceRoot = Effect.gen(function* () {
      const cfg = yield* resolver.config;
      return cfg.workspace.root;
    });

    const getWorkspacePath = (identifier: string): Effect.Effect<string> =>
      Effect.gen(function* () {
        const root = yield* getWorkspaceRoot;
        return join(root, sanitizeWorkspaceKey(identifier));
      });

    const runHook = (
      script: string,
      workspacePath: string,
    ): Effect.Effect<void, HookError | HookTimeout> =>
      Effect.gen(function* () {
        if (!script.trim()) return;
        const cfg = yield* resolver.config;
        yield* Effect.tryPromise({
          try: () => execWithTimeout(script, workspacePath, cfg.hooks.timeoutMs),
          catch: (err: unknown) => {
            if (err instanceof Error && err.message === "command timed out") {
              return new HookTimeout({ hook: "hook", timeoutMs: cfg.hooks.timeoutMs });
            }
            return new HookError({ hook: "hook", message: String(err) });
          },
        });
      });

    const createForIssue = (
      identifier: string,
    ): Effect.Effect<Workspace, WorkspaceError | HookError | HookTimeout> =>
      Effect.gen(function* (): Generator<
        Effect.Effect<any, WorkspaceError | HookError | HookTimeout>,
        Workspace
      > {
        const root = yield* getWorkspaceRoot;
        const key = sanitizeWorkspaceKey(identifier);
        const wsPath = resolve(join(root, key));

        if (!isPathInsideRoot(wsPath, resolve(root))) {
          return yield* Effect.fail(
            new WorkspaceError({
              message: "workspace path escapes root",
              cause: wsPath,
            }),
          );
        }

        const createdNow = !existsSync(wsPath);
        yield* Effect.tryPromise({
          try: () => mkdir(wsPath, { recursive: true }),
          catch: (e: unknown) =>
            new WorkspaceError({ message: "failed to create workspace", cause: String(e) }),
        });

        if (createdNow) {
          const cfg = yield* resolver.config;
          if (cfg.hooks.afterCreate) {
            const result = yield* Effect.result(runHook(cfg.hooks.afterCreate, wsPath));
            if (result._tag === "Failure") {
              yield* Effect.tryPromise({
                try: () => rm(wsPath, { recursive: true, force: true }),
                catch: () => new WorkspaceError({ message: "cleanup failed" }),
              });
              return yield* Effect.fail(result.failure);
            }
          }
        }

        return { path: wsPath, workspaceKey: key, createdNow };
      });

    const removeWorkspace = (identifier: string): Effect.Effect<void, WorkspaceError> =>
      Effect.gen(function* () {
        const path = yield* getWorkspacePath(identifier);
        if (!existsSync(path)) return;
        const cfg = yield* resolver.config;
        if (cfg.hooks.beforeRemove) {
          yield* runHook(cfg.hooks.beforeRemove, path).pipe(Effect.catch(() => Effect.void));
        }
        yield* Effect.tryPromise({
          try: () => rm(path, { recursive: true, force: true }),
          catch: (e: unknown) =>
            new WorkspaceError({ message: "failed to remove workspace", cause: String(e) }),
        });
      });

    const cleanupTerminal = (identifier: string): Effect.Effect<void> =>
      removeWorkspace(identifier).pipe(Effect.catch(() => Effect.void));

    return {
      createForIssue,
      removeWorkspace,
      getWorkspacePath,
      runHook,
      cleanupTerminal,
    } as WorkspaceManager["Service"];
  }),
);
