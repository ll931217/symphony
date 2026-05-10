import { resolve } from "node:path";

export interface Workspace {
  readonly path: string;
  readonly workspaceKey: string;
  readonly createdNow: boolean;
}

const SAFE_CHAR = /^[A-Za-z0-9._-]$/;

export function sanitizeWorkspaceKey(identifier: string): string {
  let result = "";
  for (const ch of identifier) {
    result += SAFE_CHAR.test(ch) ? ch : "_";
  }
  return result;
}

export function isPathInsideRoot(path: string, root: string): boolean {
  const normalizedPath = resolve(path);
  const normalizedRoot = resolve(root);
  return normalizedPath.startsWith(normalizedRoot + "/") || normalizedPath === normalizedRoot;
}
