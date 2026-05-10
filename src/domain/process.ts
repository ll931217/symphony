import { spawn, type ChildProcess } from "node:child_process";

export interface ManagedProcess {
  readonly pid: number;
  readonly stdin: WritableStream;
  kill(signal?: string): void;
}

export function spawnManaged(command: string, args: string[], cwd: string): ManagedProcess {
  const proc: ChildProcess = spawn(args[0], args.slice(1), {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env },
    shell: command.includes("bash") || command.includes("sh"),
  });

  return {
    get pid() {
      return proc.pid ?? 0;
    },
    get stdin() {
      return proc.stdin as unknown as WritableStream;
    },
    kill(signal?: string) {
      proc.kill(signal ? Number(signal) : "SIGTERM");
    },
  };
}

export function execWithTimeout(command: string, cwd: string, timeoutMs: number): Promise<string> {
  return new Promise((res, rej) => {
    const proc = spawn("sh", ["-lc", command], { cwd, stdio: "pipe" });
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      rej(new Error("command timed out"));
    }, timeoutMs);

    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) res("");
      else rej(new Error(`command exited with code ${code}`));
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      rej(err);
    });
  });
}
