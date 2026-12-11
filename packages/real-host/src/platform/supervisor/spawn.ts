import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";

import { type HostInfo, logPath } from "../rpc/socket.js";
import { findHost } from "./discover.js";

/**
 * Starting the Host is deliberately dumb (32 §4.4 rule 2): spawn it detached
 * with its output going to `host.log`, let go of it, and wait for it to
 * advertise itself. The Host is not a child of whoever started it — that is
 * the whole point of it being its own process.
 */

export interface EnsureHostOptions {
  readonly stateDir: string;
  /** Compiled `align-host` entry (`dist/main.js`). */
  readonly entry: string;
  /** Binary to run it with; the app passes its own Electron, so no Node is required. */
  readonly execPath?: string;
  readonly execArgv?: readonly string[];
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
}

export async function ensureHost(options: EnsureHostOptions): Promise<HostInfo> {
  const found = await findHost(options.stateDir);
  if (found.status === "running") return found.info;

  mkdirSync(options.stateDir, { recursive: true });
  const log = openSync(logPath(options.stateDir), "a");
  const child = spawn(
    options.execPath ?? process.execPath,
    [...(options.execArgv ?? []), options.entry, "--state-dir", options.stateDir],
    {
      detached: true,
      stdio: ["ignore", log, log],
      env: { ...process.env, ...options.env },
    },
  );
  child.unref();

  const deadline = Date.now() + (options.timeoutMs ?? 10_000);
  while (Date.now() < deadline) {
    const discovery = await findHost(options.stateDir);
    if (discovery.status === "running") return discovery.info;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(
    `Host 未能在 10 秒内启动 / the Host did not start; see ${logPath(options.stateDir)}`,
  );
}
