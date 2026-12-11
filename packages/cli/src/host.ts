import {
  ensureHost,
  findHost,
  type HostInfo,
  logPath,
  processAlive,
  readHostInfo,
} from "@align/real-host";
import type { Command } from "commander";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { stateDirOf } from "./client.js";
import { ExitError, type Io, renderHuman } from "./commands.js";

/**
 * `align host start | stop | status` (docs/product/32 §7.2, last row): a
 * person managing the Host process from a terminal. These need no Run token
 * and no running Host — they are what you reach for when there is none. The
 * CLI shares the supervisor with the app (§4.4), so it finds and starts the
 * same Host the window would.
 */

export interface HostStatus {
  readonly running: boolean;
  readonly stateDir: string;
  readonly pid?: number;
  readonly socket?: string;
  readonly version?: string;
  readonly startedAt?: string;
  readonly uptimeSec?: number;
  readonly hint?: string;
}

export interface HostStartResult extends HostStatus {
  /** False when a Host was already there and was reused. */
  readonly started: boolean;
  readonly log: string;
}

export interface HostStopResult {
  readonly stopped: boolean;
  readonly pid?: number;
  readonly stateDir: string;
  readonly hint?: string;
}

export interface HostCommandOptions {
  readonly stateDir?: string;
  readonly entry?: string;
  readonly execPath?: string;
  readonly timeoutMs?: number;
}

const STOP_TIMEOUT_MS = 5000;
const HINT_NOT_RUNNING =
  "Host 未在运行；`align host start` 可拉起 / not running; `align host start` brings it up";
const HINT_NO_ENTRY =
  "找不到 Host 入口；先构建 @align/real-host / the Host entry is missing; build @align/real-host first";

/**
 * The compiled `align-host` entry: `dist/main.js` beside the real-host
 * package's export, or the sibling workspace path when the export cannot be
 * resolved (mirrors `apps/desktop/src/main/host-process.ts`).
 */
export function hostEntry(): string {
  const configured = process.env.ALIGN_HOST_ENTRY?.trim();
  if (configured) return configured;
  const resources = process.env.ALIGN_RESOURCE_DIR?.trim();
  if (resources) return join(resources, "main.js");
  try {
    const index = createRequire(import.meta.url).resolve("@align/real-host");
    return join(dirname(index), "platform", "main.js");
  } catch {
    return join(import.meta.dirname, "..", "..", "real-host", "dist", "platform", "main.js");
  }
}

function describe(stateDir: string, info: HostInfo): HostStatus {
  const started = Date.parse(info.startedAt);
  return {
    running: true,
    stateDir,
    pid: info.pid,
    socket: info.socket,
    version: info.version,
    startedAt: info.startedAt,
    uptimeSec: Number.isFinite(started)
      ? Math.max(0, Math.round((Date.now() - started) / 1000))
      : 0,
  };
}

export async function hostStatus(stateDir: string): Promise<HostStatus> {
  const found = await findHost(stateDir);
  if (found.status === "running") return describe(stateDir, found.info);
  return { running: false, stateDir, hint: HINT_NOT_RUNNING };
}

export async function hostStart(options: HostCommandOptions = {}): Promise<HostStartResult> {
  const stateDir = options.stateDir ?? stateDirOf();
  const log = logPath(stateDir);
  const before = await findHost(stateDir);
  if (before.status === "running")
    return { ...describe(stateDir, before.info), started: false, log };
  const entry = options.entry ?? hostEntry();
  if (!existsSync(entry)) throw new Error(`${HINT_NO_ENTRY}: ${entry}`);
  const info = await ensureHost({
    stateDir,
    entry,
    execPath: options.execPath ?? process.execPath,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
  return { ...describe(stateDir, info), started: true, log };
}

/** SIGTERM the advertised pid and wait for it to leave; a dead pid counts as stopped. */
export async function hostStop(
  stateDir: string,
  timeoutMs = STOP_TIMEOUT_MS,
): Promise<HostStopResult> {
  const info = readHostInfo(stateDir);
  if (!info || !processAlive(info.pid)) return { stopped: false, stateDir, hint: HINT_NOT_RUNNING };
  try {
    process.kill(info.pid, "SIGTERM");
  } catch {
    return { stopped: true, pid: info.pid, stateDir };
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!processAlive(info.pid)) return { stopped: true, pid: info.pid, stateDir };
    await new Promise((r) => setTimeout(r, 100));
  }
  return {
    stopped: false,
    pid: info.pid,
    stateDir,
    hint: `Host（pid ${info.pid}）${timeoutMs / 1000} 秒内未退出 / did not exit in time; see ${logPath(stateDir)}`,
  };
}

/** Adds the `host` family to a program built from the command table. */
export function addHostCommands(program: Command, io: Io, options: HostCommandOptions = {}): void {
  const stateDir = () => options.stateDir ?? stateDirOf();
  const emit = (self: Command, value: unknown): void => {
    const json = (self.optsWithGlobals() as { json?: boolean }).json === true;
    io.out(json ? JSON.stringify(value) : renderHuman(value));
  };
  const fail = (self: Command, error: Error): never => {
    const json = (self.optsWithGlobals() as { json?: boolean }).json === true;
    io.err(json ? JSON.stringify({ code: "host", message: error.message }) : error.message);
    throw new ExitError(1);
  };
  const host = program.command("host").description("manage the Host process");

  host
    .command("status")
    .description("Whether a Host is running: pid, socket, version, uptime.")
    .action(async (_opts: unknown, self: Command) => {
      const status = await hostStatus(stateDir());
      emit(self, status);
      if (!status.running) throw new ExitError(1);
    });

  host
    .command("start")
    .description("Start the Host process if none is running.")
    .action(async (_opts: unknown, self: Command) => {
      try {
        emit(self, await hostStart({ ...options, stateDir: stateDir() }));
      } catch (error) {
        fail(self, error as Error);
      }
    });

  host
    .command("stop")
    .description("Ask the running Host to exit and wait up to five seconds.")
    .action(async (_opts: unknown, self: Command) => {
      const result = await hostStop(stateDir(), options.timeoutMs);
      emit(self, result);
      if (!result.stopped && result.pid !== undefined) throw new ExitError(1);
    });
}
