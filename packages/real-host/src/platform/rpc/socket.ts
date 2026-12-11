import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Where a Host advertises itself, and where its socket lives (32 §4.4). */

export const DEFAULT_STATE_DIR = join(homedir(), ".align");

/** What `host.json` holds. The token is generated per Host and dies with it. */
export interface HostInfo {
  readonly pid: number;
  readonly socket: string;
  readonly version: string;
  readonly userToken: string;
  readonly startedAt: string;
}

export function socketPath(stateDir: string): string {
  if (process.platform === "win32")
    return `\\\\.\\pipe\\align-${createHash("sha1").update(stateDir).digest("hex").slice(0, 12)}`;
  return join(stateDir, "host.sock");
}

export const hostJsonPath = (stateDir: string): string => join(stateDir, "host.json");
export const lockPath = (stateDir: string): string => join(stateDir, "host.lock");
export const logPath = (stateDir: string): string => join(stateDir, "host.log");

export function readHostInfo(stateDir: string): HostInfo | null {
  try {
    const info = JSON.parse(readFileSync(hostJsonPath(stateDir), "utf8")) as HostInfo;
    return typeof info.pid === "number" && typeof info.socket === "string" ? info : null;
  } catch {
    return null;
  }
}

export function writeHostInfo(stateDir: string, info: HostInfo): void {
  writeFileSync(hostJsonPath(stateDir), `${JSON.stringify(info, null, 2)}\n`, { mode: 0o600 });
}

export function removeHostInfo(stateDir: string): void {
  rmSync(hostJsonPath(stateDir), { force: true });
}

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
