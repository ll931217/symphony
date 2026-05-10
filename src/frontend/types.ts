export interface ApiState {
  generated_at: string;
  counts: { running: number; retrying: number };
  running: RunningEntry[];
  retrying: RetryEntry[];
  codex_totals: {
    totalTokens: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    secondsRunning: number;
  };
  rate_limits: Record<string, unknown>;
}

export interface RunningEntry {
  issue_id: string;
  issue_identifier: string;
  state: string;
  session_id: string;
  turn_count: number;
  last_event: string | null;
  last_message: string;
  started_at: string;
  last_event_at: string | null;
  tokens: { input_tokens: number; output_tokens: number; total_tokens: number };
}

export interface RetryEntry {
  issue_id: string;
  issue_identifier: string;
  attempt: number;
  due_at: string;
  error: string | null;
}
