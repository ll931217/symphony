export interface TrackerConfig {
  readonly kind: string;
  readonly endpoint: string;
  readonly apiKey: string;
  readonly projectSlug: string;
  readonly activeStates: ReadonlyArray<string>;
  readonly terminalStates: ReadonlyArray<string>;
}

export interface PollingConfig {
  readonly intervalMs: number;
}

export interface WorkspaceConfig {
  readonly root: string;
}

export interface HooksConfig {
  readonly afterCreate: string | null;
  readonly beforeRun: string | null;
  readonly afterRun: string | null;
  readonly beforeRemove: string | null;
  readonly timeoutMs: number;
}

export interface AgentConfig {
  readonly maxConcurrentAgents: number;
  readonly maxTurns: number;
  readonly maxRetryBackoffMs: number;
  readonly maxConcurrentAgentsByState: ReadonlyMap<string, number>;
}

export interface CodexConfig {
  readonly command: string;
  readonly approvalPolicy: string | null;
  readonly threadSandbox: string | null;
  readonly turnSandboxPolicy: string | null;
  readonly turnTimeoutMs: number;
  readonly readTimeoutMs: number;
  readonly stallTimeoutMs: number;
}

export interface ServerConfig {
  readonly port: number | null;
}

export interface ServiceConfig {
  readonly tracker: TrackerConfig;
  readonly polling: PollingConfig;
  readonly workspace: WorkspaceConfig;
  readonly hooks: HooksConfig;
  readonly agent: AgentConfig;
  readonly codex: CodexConfig;
  readonly server: ServerConfig;
  readonly promptTemplate: string;
  readonly workflowDir: string;
}

export const DEFAULTS = {
  TRACKER_ENDPOINT: "https://api.linear.app/graphql",
  ACTIVE_STATES: ["Todo", "In Progress"],
  TERMINAL_STATES: ["Closed", "Cancelled", "Canceled", "Duplicate", "Done"],
  POLL_INTERVAL_MS: 30_000,
  WORKSPACE_ROOT_PREFIX: "symphony_workspaces",
  HOOK_TIMEOUT_MS: 60_000,
  MAX_CONCURRENT_AGENTS: 10,
  MAX_TURNS: 20,
  MAX_RETRY_BACKOFF_MS: 300_000,
  CODEX_COMMAND: "codex app-server",
  TURN_TIMEOUT_MS: 3_600_000,
  READ_TIMEOUT_MS: 5_000,
  STALL_TIMEOUT_MS: 300_000,
  LINEAR_PAGE_SIZE: 50,
  LINEAR_NETWORK_TIMEOUT_MS: 30_000,
  CONTINUATION_RETRY_DELAY_MS: 1_000,
  BASE_RETRY_DELAY_MS: 10_000,
} as const;
