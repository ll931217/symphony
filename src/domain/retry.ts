export interface RetryEntry {
  issueId: string;
  identifier: string;
  attempt: number;
  dueAtMs: number;
  error: string | null;
  delayType: "continuation" | "failure";
}

export function normalizeAttempt(attempt: number | null | undefined): number {
  if (attempt == null) return 0;
  return attempt;
}

export function calculateBackoffDelay(attempt: number, maxBackoffMs: number): number {
  return Math.min(10_000 * Math.pow(2, attempt - 1), maxBackoffMs);
}
