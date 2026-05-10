import { Effect, Layer } from "effect";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { WorkflowLoaderLive } from "./services/workflow-loader.ts";
import { ConfigResolverLive } from "./services/config-resolver.ts";
import { WorkspaceManagerLive } from "./services/workspace-manager.ts";
import { LinearClientLive } from "./services/linear-client.ts";
import { PromptRendererLive } from "./services/prompt-renderer.ts";
import { AgentRunnerLive } from "./services/agent-runner.ts";
import { OrchestratorLive } from "./services/orchestrator.ts";
import { SymphonyHttpServerLive } from "./services/http-server.ts";
import { SymphonyHttpServer } from "./services/http-server.ts";
import { Orchestrator } from "./services/orchestrator.ts";

function parseArgs(argv: string[]): { workflowPath: string; port?: number } {
  const args = argv.slice(2);
  let workflowPath = resolve("WORKFLOW.md");
  let port: number | undefined;

  let i = 0;
  while (i < args.length) {
    if (args[i] === "--") {
      i++;
      continue;
    }
    if (args[i] === "--port" && args[i + 1]) {
      port = parseInt(args[i + 1], 10);
      i += 2;
    } else if (args[i] === "--help" || args[i] === "-h") {
      console.log(`Usage: symphony [path-to-WORKFLOW.md] [--port <port>]

Arguments:
  path-to-WORKFLOW.md  Path to workflow file (default: ./WORKFLOW.md)

Options:
  --port <port>        HTTP server port override
  --help, -h           Show this help message
`);
      process.exit(0);
    } else if (!args[i].startsWith("-")) {
      workflowPath = resolve(args[i]);
      i++;
    } else {
      console.error(`Unknown argument: ${args[i]}`);
      process.exit(1);
    }
  }

  return { workflowPath, port };
}

function buildAppLayer(workflowPath: string) {
  const baseLayer = WorkflowLoaderLive(workflowPath);
  const configLayer = Layer.provide(ConfigResolverLive, baseLayer);
  const workspaceLayer = Layer.provide(WorkspaceManagerLive, configLayer);
  const linearLayer = Layer.provide(LinearClientLive, configLayer);
  const promptLayer = Layer.provide(PromptRendererLive, configLayer);
  const agentDeps = Layer.mergeAll(workspaceLayer, promptLayer, configLayer);
  const agentLayer = Layer.provide(AgentRunnerLive, agentDeps);
  const orchestratorDeps = Layer.mergeAll(configLayer, linearLayer, workspaceLayer, agentLayer);
  const orchestratorLayer = Layer.provide(OrchestratorLive, orchestratorDeps);
  const httpDeps = Layer.mergeAll(orchestratorLayer, configLayer);
  const httpLayer = Layer.provide(SymphonyHttpServerLive, httpDeps);
  return Layer.mergeAll(orchestratorLayer, httpLayer);
}

function main(): void {
  const { workflowPath, port } = parseArgs(process.argv);

  if (!existsSync(workflowPath)) {
    console.error(`Error: Workflow file not found: ${workflowPath}`);
    console.error(`Create one from the example: cp WORKFLOW.md.example WORKFLOW.md`);
    process.exit(1);
  }

  if (port != null) process.env.SYMPHONY_PORT = String(port);

  const appLayer = buildAppLayer(workflowPath);

  const program = Effect.gen(function* () {
    const httpServer = yield* SymphonyHttpServer;
    const orchestrator = yield* Orchestrator;

    yield* httpServer.start;
    yield* Effect.logInfo("HTTP server started");

    yield* orchestrator.start;
  });

  const main = program.pipe(
    Effect.provide(appLayer),
    Effect.catchCause((cause) =>
      Effect.gen(function* () {
        yield* Effect.logError("Symphony exited", { cause: String(cause) });
        process.exit(1);
      }),
    ),
  );

  void Effect.runPromise(main);

  const shutdown = () => {
    void Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.logInfo("Shutting down gracefully");
        process.exit(0);
      }),
    );
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
