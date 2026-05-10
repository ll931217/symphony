import { Context, Effect, Layer } from "effect";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { resolve as pathResolve, extname } from "node:path";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { OrchestratorRuntimeState } from "../domain/state.ts";
import { Orchestrator } from "./orchestrator.ts";
import { ConfigResolver } from "./config-resolver.ts";

export class SymphonyHttpServer extends Context.Service<
  SymphonyHttpServer,
  {
    readonly start: Effect.Effect<void>;
  }
>()("@symphony/HttpServer") {}

export const SymphonyHttpServerLive = Layer.effect(
  SymphonyHttpServer,
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator;
    const resolver = yield* ConfigResolver;

    const start = Effect.gen(function* () {
      const ctx = yield* Effect.context();
      const cfg = yield* resolver.config;
      if (cfg.server.port == null) return;

      const port = cfg.server.port;
      yield* Effect.logInfo("Starting HTTP server", { port });

      const distDir = pathResolve(process.cwd(), "dist");

      const contentTypes: Record<string, string> = {
        ".html": "text/html",
        ".js": "application/javascript",
        ".mjs": "application/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".json": "application/json",
      };

      const hasDist = existsSync(distDir) && existsSync(pathResolve(distDir, "index.html"));

      const server = createServer((req: IncomingMessage, res: ServerResponse) => {
        const url = new URL(req.url ?? "/", `http://localhost:${port}`);

        const serveStatic = (filePath: string): Promise<boolean> =>
          new Promise((done) => {
            if (!hasDist) return done(false);
            const fullPath = pathResolve(distDir, filePath);
            if (!fullPath.startsWith(distDir)) return done(false);
            stat(fullPath).then(
              (s) => {
                if (!s.isFile()) return done(false);
                const ct = contentTypes[extname(fullPath)] ?? "application/octet-stream";
                readFile(fullPath).then(
                  (data) => {
                    res.writeHead(200, { "Content-Type": ct });
                    res.end(data);
                    done(true);
                  },
                  () => done(false),
                );
              },
              () => done(false),
            );
          });

        if (url.pathname === "/") {
          void serveStatic("index.html").then((served) => {
            if (served) return;
            void Effect.runPromise(Effect.provide(orchestrator.getState, ctx)).then((state) => {
              res.writeHead(200, { "Content-Type": "text/html" });
              res.end(renderDashboardHtml(state));
            });
          });
          return;
        }

        if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/favicon")) {
          void serveStatic(url.pathname.slice(1)).then((served) => {
            if (!served) {
              res.writeHead(404);
              res.end("Not Found");
            }
          });
          return;
        }

        if (url.pathname === "/api/v1/state") {
          void Effect.runPromise(Effect.provide(orchestrator.getState, ctx)).then((state) => {
            const now = new Date();
            const running = [...state.running.entries()].map(([id, e]) => ({
              issue_id: id,
              issue_identifier: e.identifier,
              state: e.issue.state,
              session_id: e.session.sessionId,
              turn_count: e.session.turnCount,
              last_event: e.session.lastCodexEvent,
              last_message: e.session.lastCodexMessage ?? "",
              started_at: e.startedAt.toISOString(),
              last_event_at: e.session.lastCodexTimestamp?.toISOString() ?? null,
              tokens: {
                input_tokens: e.session.codexInputTokens,
                output_tokens: e.session.codexOutputTokens,
                total_tokens: e.session.codexTotalTokens,
              },
            }));
            const retrying = [...state.retryAttempts.values()].map((e) => ({
              issue_id: e.issueId,
              issue_identifier: e.identifier,
              attempt: e.attempt,
              due_at: new Date(e.dueAtMs).toISOString(),
              error: e.error,
            }));
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                generated_at: now.toISOString(),
                counts: { running: state.running.size, retrying: state.retryAttempts.size },
                running,
                retrying,
                codex_totals: {
                  ...state.codexTotals,
                  seconds_running:
                    state.codexTotals.secondsRunning +
                    [...state.running.values()].reduce(
                      (a, e) => a + (now.getTime() - e.startedAt.getTime()) / 1000,
                      0,
                    ),
                },
                rate_limits: state.codexRateLimits,
              }),
            );
          });
          return;
        }

        const issueMatch = url.pathname.match(/^\/api\/v1\/(.+)$/);
        if (issueMatch && req.method === "GET") {
          const identifier = decodeURIComponent(issueMatch[1]);
          void Effect.runPromise(Effect.provide(orchestrator.getState, ctx)).then((state) => {
            for (const [id, entry] of state.running) {
              if (entry.identifier === identifier) {
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(
                  JSON.stringify({
                    issue_identifier: identifier,
                    issue_id: id,
                    status: "running",
                    workspace: { path: `/workspace/${entry.identifier}` },
                    running: {
                      session_id: entry.session.sessionId,
                      turn_count: entry.session.turnCount,
                      state: entry.issue.state,
                      started_at: entry.startedAt.toISOString(),
                      last_event: entry.session.lastCodexEvent,
                      last_message: entry.session.lastCodexMessage ?? "",
                      tokens: {
                        input_tokens: entry.session.codexInputTokens,
                        output_tokens: entry.session.codexOutputTokens,
                        total_tokens: entry.session.codexTotalTokens,
                      },
                    },
                    retry: null,
                    last_error: null,
                  }),
                );
                return;
              }
            }
            for (const [, entry] of state.retryAttempts) {
              if (entry.identifier === identifier) {
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(
                  JSON.stringify({
                    issue_identifier: identifier,
                    issue_id: entry.issueId,
                    status: "retrying",
                    retry: {
                      attempt: entry.attempt,
                      due_at: new Date(entry.dueAtMs).toISOString(),
                      error: entry.error,
                    },
                    running: null,
                    last_error: entry.error,
                  }),
                );
                return;
              }
            }
            res.writeHead(404, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                error: { code: "issue_not_found", message: `${identifier} not tracked` },
              }),
            );
          });
          return;
        }

        if (url.pathname === "/api/v1/refresh" && req.method === "POST") {
          void Effect.runPromise(Effect.provide(orchestrator.triggerRefresh, ctx)).then(() => {
            res.writeHead(202, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                queued: true,
                coalesced: false,
                requested_at: new Date().toISOString(),
                operations: ["poll", "reconcile"],
              }),
            );
          });
          return;
        }

        res.writeHead(404);
        res.end("Not Found");
      });

      yield* Effect.callback<void, Error>((resume) => {
        server.listen(port, "127.0.0.1", () => {
          void Effect.runPromise(
            Effect.provide(Effect.logInfo("HTTP server listening", { port }), ctx),
          );
          resume(Effect.void);
        });
        server.on("error", (err) => resume(Effect.fail(err)));
      });
    });

    return { start } as SymphonyHttpServer["Service"];
  }),
);

function renderDashboardHtml(state: OrchestratorRuntimeState): string {
  const runningRows = [...state.running.entries()]
    .map(
      ([, e]) =>
        `<tr><td>${e.identifier}</td><td>${e.issue.state}</td><td>${e.session.turnCount}</td><td>${e.session.lastCodexEvent ?? "-"}</td><td>${Math.round(e.session.codexTotalTokens)}</td><td>${Math.round((Date.now() - e.startedAt.getTime()) / 1000)}s</td></tr>`,
    )
    .join("");

  const retryRows = [...state.retryAttempts.values()]
    .map(
      (e) =>
        `<tr><td>${e.identifier}</td><td>${e.attempt}</td><td>${e.error ?? "-"}</td><td>${new Date(e.dueAtMs).toISOString()}</td></tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html><head><title>Symphony</title>
<style>
  body { font-family: monospace; max-width: 960px; margin: 2rem auto; color: #222; background: #fafafa; }
  h1 { font-size: 1.5rem; }
  table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
  th, td { padding: 0.4rem 0.6rem; border: 1px solid #ddd; text-align: left; font-size: 0.85rem; }
  th { background: #f0f0f0; }
  .totals { margin: 1rem 0; font-size: 0.9rem; }
  .totals span { margin-right: 1.5rem; }
</style>
</head>
<body>
<h1>Symphony Dashboard</h1>
<div class="totals">
  <span>Running: ${state.running.size}</span>
  <span>Retrying: ${state.retryAttempts.size}</span>
  <span>Completed: ${state.completed.size}</span>
  <span>Tokens: ${state.codexTotals.totalTokens.toLocaleString()}</span>
  <span>Runtime: ${Math.round(state.codexTotals.secondsRunning)}s</span>
</div>
<h2>Active Sessions</h2>
<table>
  <tr><th>Issue</th><th>State</th><th>Turns</th><th>Last Event</th><th>Tokens</th><th>Duration</th></tr>
  ${runningRows || '<tr><td colspan="6">No active sessions</td></tr>'}
</table>
<h2>Retry Queue</h2>
<table>
  <tr><th>Issue</th><th>Attempt</th><th>Error</th><th>Due At</th></tr>
  ${retryRows || '<tr><td colspan="4">No pending retries</td></tr>'}
</table>
</body></html>`;
}
