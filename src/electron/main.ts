import { app, BrowserWindow } from "electron";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { Effect, Layer } from "effect";
import { WorkflowLoaderLive } from "../services/workflow-loader.ts";
import { ConfigResolverLive } from "../services/config-resolver.ts";
import { WorkspaceManagerLive } from "../services/workspace-manager.ts";
import { LinearClientLive } from "../services/linear-client.ts";
import { PromptRendererLive } from "../services/prompt-renderer.ts";
import { AgentRunnerLive } from "../services/agent-runner.ts";
import { OrchestratorLive } from "../services/orchestrator.ts";
import { SymphonyHttpServerLive } from "../services/http-server.ts";
import { SymphonyHttpServer } from "../services/http-server.ts";
import { Orchestrator } from "../services/orchestrator.ts";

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

let mainWindow: BrowserWindow | null = null;

function createWindow(dashboardUrl: string) {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: "Symphony",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  void mainWindow.loadURL(dashboardUrl);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.on("ready", () => {
  const workflowPath = resolve(process.cwd(), "WORKFLOW.md");

  if (!existsSync(workflowPath)) {
    console.error(`Error: Workflow file not found: ${workflowPath}`);
    app.quit();
    return;
  }

  process.env.SYMPHONY_PORT = "3000";
  const appLayer = buildAppLayer(workflowPath);

  const program = Effect.gen(function* () {
    const httpServer = yield* SymphonyHttpServer;
    const orchestrator = yield* Orchestrator;

    yield* httpServer.start;
    yield* Effect.logInfo("HTTP server started on port 3000");

    yield* orchestrator.start;
  });

  void Effect.runPromise(
    program.pipe(
      Effect.provide(appLayer),
      Effect.catchCause((cause) => {
        console.error("Symphony failed:", String(cause));
        app.quit();
        return Effect.void;
      }),
    ),
  );

  createWindow("http://127.0.0.1:3000");
});

app.on("window-all-closed", () => {
  app.quit();
});

app.on("activate", () => {
  if (mainWindow === null) createWindow("http://127.0.0.1:3000");
});
