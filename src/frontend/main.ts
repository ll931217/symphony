import "./style.css";
import type { ApiState } from "./types.ts";

const API_URL = "/api/v1/state";
const REFRESH_MS = 5000;

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel);

const LOGO_SVG = `<svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="3" y="18" width="7" height="11" rx="2.5" fill="currentColor"/>
  <rect x="12.5" y="9" width="7" height="20" rx="2.5" fill="currentColor"/>
  <rect x="22" y="3" width="7" height="26" rx="2.5" fill="currentColor"/>
</svg>`;

const DISCONNECT_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <line x1="2" y1="2" x2="22" y2="22"/>
  <path d="M8.5 16.5a5 5 0 0 1 7 7"/>
  <path d="M12 2v4"/>
  <path d="m4.93 4.93 2.83 2.83"/>
  <path d="M2 12h4"/>
  <path d="m20 12 4 0"/>
</svg>`;

function formatDuration(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3600000) return `${Math.round(ms / 60000)}m`;
  return `${(ms / 3600000).toFixed(1)}h`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderRunningRows(running: ApiState["running"]): string {
  if (running.length === 0) return '<tr><td colspan="6" class="empty">No active sessions</td></tr>';
  return running
    .map(
      (e) => `<tr>
    <td class="mono">${escapeHtml(e.issue_identifier)}</td>
    <td><span class="badge badge-${escapeHtml(e.state.toLowerCase().replace(/ /g, "_"))}">${escapeHtml(e.state)}</span></td>
    <td>${e.turn_count}</td>
    <td>${escapeHtml(e.last_event ?? "-")}</td>
    <td class="mono">${formatTokens(e.tokens.total_tokens)}</td>
    <td>${formatDuration(e.started_at)}</td>
  </tr>`,
    )
    .join("");
}

function renderRetryRows(retrying: ApiState["retrying"]): string {
  if (retrying.length === 0)
    return '<tr><td colspan="4" class="empty">No pending retries</td></tr>';
  return retrying
    .map(
      (e) => `<tr>
    <td class="mono">${escapeHtml(e.issue_identifier)}</td>
    <td>${e.attempt}</td>
    <td class="error">${escapeHtml(e.error ?? "-")}</td>
    <td>${new Date(e.due_at).toLocaleTimeString()}</td>
  </tr>`,
    )
    .join("");
}

function render(state: ApiState): string {
  const hasActive = state.counts.running > 0;
  return `
    <div class="header">
      <div class="header-icon">${LOGO_SVG}</div>
      <h1>Symphony</h1>
      <span class="timestamp">${new Date(state.generated_at).toLocaleTimeString()}</span>
    </div>
    <div class="metrics">
      <div class="metric">
        <span class="metric-value${hasActive ? " accent" : ""}">${state.counts.running}</span>
        <span class="metric-label">Running</span>
      </div>
      <div class="metric">
        <span class="metric-value">${state.counts.retrying}</span>
        <span class="metric-label">Retrying</span>
      </div>
      <div class="metric">
        <span class="metric-value">${formatTokens(state.codex_totals.totalTokens)}</span>
        <span class="metric-label">Tokens</span>
      </div>
      <div class="metric">
        <span class="metric-value">${Math.round(state.codex_totals.secondsRunning)}s</span>
        <span class="metric-label">Runtime</span>
      </div>
    </div>
    <section>
      <div class="section-header">
        <span class="section-dot${hasActive ? " active" : ""}"></span>
        <h2>Active Sessions</h2>
      </div>
      <table>
        <thead><tr><th>Issue</th><th>State</th><th>Turns</th><th>Last Event</th><th>Tokens</th><th>Duration</th></tr></thead>
        <tbody>${renderRunningRows(state.running)}</tbody>
      </table>
    </section>
    <section>
      <div class="section-header">
        <span class="section-dot"></span>
        <h2>Retry Queue</h2>
      </div>
      <table>
        <thead><tr><th>Issue</th><th>Attempt</th><th>Error</th><th>Due At</th></tr></thead>
        <tbody>${renderRetryRows(state.retrying)}</tbody>
      </table>
    </section>
  `;
}

function renderDisconnected(): string {
  return `
    <div class="header">
      <div class="header-icon">${LOGO_SVG}</div>
      <h1>Symphony</h1>
    </div>
    <div class="disconnected">
      <div class="disconnected-ring">${DISCONNECT_ICON}</div>
      <p>Waiting for backend</p>
      <p class="error-detail">Start with <code>pnpm start -- --port 3000</code></p>
    </div>
  `;
}

async function fetchState(): Promise<void> {
  const root = $<HTMLElement>("#app");
  if (!root) return;

  try {
    const res = await fetch(API_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const state: ApiState = await res.json();
    root.innerHTML = render(state);
    root.classList.remove("error");
  } catch {
    root.innerHTML = renderDisconnected();
    root.classList.add("error");
  }
}

void fetchState();
void setInterval(fetchState, REFRESH_MS);
