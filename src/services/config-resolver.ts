import { Context, Effect, Layer, Ref } from "effect";
import { resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import type { ServiceConfig } from "../domain/config.ts";
import { DEFAULTS } from "../domain/config.ts";
import { DispatchValidationError } from "../domain/errors.ts";
import { WorkflowLoader } from "./workflow-loader.ts";

function resolveEnvVar(value: string): string {
  if (value.startsWith("$")) return process.env[value.slice(1)] ?? "";
  return value;
}

function expandHome(p: string): string {
  if (p.startsWith("~")) return resolve(process.env.HOME ?? "", p.slice(1));
  return p;
}

function resolveConfig(
  raw: Record<string, unknown>,
  workflowDir: string,
  promptTemplate: string,
): ServiceConfig {
  const tracker = (raw.tracker as Record<string, unknown>) ?? {};
  const polling = (raw.polling as Record<string, unknown>) ?? {};
  const workspace = (raw.workspace as Record<string, unknown>) ?? {};
  const hooks = (raw.hooks as Record<string, unknown>) ?? {};
  const agent = (raw.agent as Record<string, unknown>) ?? {};
  const codex = (raw.codex as Record<string, unknown>) ?? {};
  const server = (raw.server as Record<string, unknown>) ?? {};

  const workspaceRootRaw = typeof workspace.root === "string" ? workspace.root : "";
  let workspaceRoot: string;
  if (workspaceRootRaw === "") {
    workspaceRoot = resolve(tmpdir(), DEFAULTS.WORKSPACE_ROOT_PREFIX);
  } else {
    const expanded = expandHome(resolveEnvVar(workspaceRootRaw));
    workspaceRoot = expanded.startsWith("/") ? expanded : resolve(workflowDir, expanded);
  }

  const stateConcurrencyMap = new Map<string, number>();
  const byState = agent.max_concurrent_agents_by_state as Record<string, unknown> | undefined;
  if (byState) {
    for (const [state, val] of Object.entries(byState)) {
      if (typeof val === "number" && val > 0) stateConcurrencyMap.set(state.toLowerCase(), val);
    }
  }

  return {
    tracker: {
      kind: typeof tracker.kind === "string" ? tracker.kind : "",
      endpoint: typeof tracker.endpoint === "string" ? tracker.endpoint : DEFAULTS.TRACKER_ENDPOINT,
      apiKey: resolveEnvVar(typeof tracker.api_key === "string" ? tracker.api_key : ""),
      projectSlug: typeof tracker.project_slug === "string" ? tracker.project_slug : "",
      activeStates: ((tracker.active_states as string[] | undefined) ?? DEFAULTS.ACTIVE_STATES).map(
        String,
      ),
      terminalStates: (
        (tracker.terminal_states as string[] | undefined) ?? DEFAULTS.TERMINAL_STATES
      ).map(String),
    },
    polling: { intervalMs: Number(polling.interval_ms ?? DEFAULTS.POLL_INTERVAL_MS) },
    workspace: { root: workspaceRoot },
    hooks: {
      afterCreate: (hooks.after_create as string | null) ?? null,
      beforeRun: (hooks.before_run as string | null) ?? null,
      afterRun: (hooks.after_run as string | null) ?? null,
      beforeRemove: (hooks.before_remove as string | null) ?? null,
      timeoutMs: Number(hooks.timeout_ms ?? DEFAULTS.HOOK_TIMEOUT_MS),
    },
    agent: {
      maxConcurrentAgents: Number(agent.max_concurrent_agents ?? DEFAULTS.MAX_CONCURRENT_AGENTS),
      maxTurns: Number(agent.max_turns ?? DEFAULTS.MAX_TURNS),
      maxRetryBackoffMs: Number(agent.max_retry_backoff_ms ?? DEFAULTS.MAX_RETRY_BACKOFF_MS),
      maxConcurrentAgentsByState: stateConcurrencyMap,
    },
    codex: {
      command: typeof codex.command === "string" ? codex.command : DEFAULTS.CODEX_COMMAND,
      approvalPolicy: (codex.approval_policy as string | null) ?? null,
      threadSandbox: (codex.thread_sandbox as string | null) ?? null,
      turnSandboxPolicy: (codex.turn_sandbox_policy as string | null) ?? null,
      turnTimeoutMs: Number(codex.turn_timeout_ms ?? DEFAULTS.TURN_TIMEOUT_MS),
      readTimeoutMs: Number(codex.read_timeout_ms ?? DEFAULTS.READ_TIMEOUT_MS),
      stallTimeoutMs: Number(codex.stall_timeout_ms ?? DEFAULTS.STALL_TIMEOUT_MS),
    },
    server: {
      port:
        process.env.SYMPHONY_PORT != null
          ? Number(process.env.SYMPHONY_PORT)
          : server.port != null
            ? Number(server.port)
            : null,
    },
    promptTemplate,
    workflowDir,
  };
}

export class ConfigResolver extends Context.Service<
  ConfigResolver,
  {
    readonly config: Effect.Effect<ServiceConfig>;
    readonly validate: Effect.Effect<void, DispatchValidationError>;
    readonly reload: Effect.Effect<void>;
  }
>()("@symphony/ConfigResolver") {}

export const ConfigResolverLive = Layer.effect(
  ConfigResolver,
  Effect.gen(function* () {
    const loader = yield* WorkflowLoader;
    const configRef = yield* Ref.make<ServiceConfig | null>(null);

    const resolveAndStore = Effect.gen(function* () {
      const wf = yield* loader.load;
      const dir = dirname(resolve(loader.filePath));
      const cfg = resolveConfig(wf.config, dir, wf.promptTemplate);
      yield* Ref.set(configRef, cfg);
    });

    const getOrResolve: Effect.Effect<ServiceConfig> = Effect.gen(function* () {
      const current = yield* Ref.get(configRef);
      if (current) return current;
      yield* resolveAndStore.pipe(Effect.catch(() => Effect.void));
      const stored = yield* Ref.get(configRef);
      if (!stored) return yield* Effect.die("Failed to resolve config");
      return stored;
    });

    const reload = resolveAndStore.pipe(
      Effect.catch(() => Effect.logWarning("Config reload failed, keeping last known good config")),
    );

    const validate = Effect.gen(function* () {
      const cfg = yield* getOrResolve;
      const reasons: string[] = [];
      if (!cfg.tracker.kind) reasons.push("tracker.kind is required");
      if (cfg.tracker.kind !== "linear")
        reasons.push(`unsupported tracker.kind: ${cfg.tracker.kind}`);
      if (!cfg.tracker.apiKey) reasons.push("tracker.api_key is required after $ resolution");
      if (!cfg.tracker.projectSlug) reasons.push("tracker.project_slug is required for linear");
      if (!cfg.codex.command) reasons.push("codex.command must be non-empty");
      if (reasons.length > 0) return yield* new DispatchValidationError({ reasons });
    });

    return { config: getOrResolve, validate, reload } as ConfigResolver["Service"];
  }),
);
