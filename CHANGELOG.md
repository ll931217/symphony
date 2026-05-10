# Changelog

## Unreleased

### Changed

- Frontend dashboard redesigned with futuristic dark theme: deep navy palette (#0b1120), cyan accent (#38bdf8), Outfit + JetBrains Mono fonts
- New SVG favicon and header icon (three ascending bars — orchestration/equalizer mark)
- Grid-based metrics layout with dot status indicators and badge-styled state labels
- Disconnected state now shows animated ring with icon instead of plain text
- E2E tests updated to match new `.metric-value` selectors

## v0.1.0 — 2026-05-10

### Added

- Core domain model: Issue, WorkflowDefinition, ServiceConfig, Workspace, LiveSession, RetryEntry, OrchestratorRuntimeState
- WorkflowLoader: parses WORKFLOW.md with YAML front matter + Liquid prompt template
- ConfigResolver: typed config with defaults, `$VAR` env resolution, dynamic reload
- WorkspaceManager: per-issue workspace lifecycle, hooks (after_create, before_run, after_run, before_remove), safety invariants
- LinearClient: GraphQL issue tracker integration with pagination, blocker normalization, candidate/state/ID queries
- PromptRenderer: strict Liquid template rendering with issue + attempt variables, continuation prompts
- AgentRunner: Codex app-server subprocess client with multi-turn loop, event streaming, workspace integration
- Orchestrator: poll-dispatch-reconcile loop with exponential backoff retry, stall detection, concurrency control
- HttpServer: optional HTTP extension with HTML dashboard and JSON REST API (/api/v1/state, /api/v1/:identifier, /api/v1/refresh)
- CLI: argument parsing for workflow path and `--port` override (via env `SYMPHONY_PORT`)
- Startup: main.ts and electron/main.ts now properly start HTTP server and orchestrator (were previously dormant)
- WORKFLOW.md.example: documented config template with all fields and Liquid prompt
- Effect 4.x integration: Context.Service pattern, Layer-based DI, structured logging
- Unit tests: 24 tests covering workflow parsing, config defaults, workspace safety, retry backoff, prompt rendering, state matching
- Frontend dashboard: Vite-served dark-themed UI at /, auto-refreshes from /api/v1/state, shows disconnected state when API unavailable
- E2E tests: 4 Playwright tests for dashboard load, disconnected state, page title, dark theme
- Electron integration: BrowserWindow loads HTTP dashboard, Vite dev proxy forwards /api to backend
- Dev mode: `pnpm dev` starts frontend + backend concurrently via `concurrently`
- Backend serves built frontend: HTTP server serves `dist/` static assets when available, falls back to inline dashboard
- Docker: Dockerfile (multi-stage build) and docker-compose.yml for single-command deployment
- Effect Language Service configured for editor diagnostics
