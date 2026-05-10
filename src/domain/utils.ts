export function isStateIn(state: string, list: ReadonlyArray<string>): boolean {
  return list.some((s) => s.toLowerCase() === state.toLowerCase());
}

export function hasNonTerminalBlockers(
  issue: { readonly blocked_by: ReadonlyArray<{ readonly state: string | null }> },
  terminalStates: ReadonlyArray<string>,
): boolean {
  return issue.blocked_by.some((b) => b.state != null && !isStateIn(b.state, terminalStates));
}
