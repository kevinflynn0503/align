import { randomUUID } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { HostCore } from "./host-core.js";
import { RealHost } from "./real-host.js";
import { RpcServer } from "./rpc/server.js";
import {
  DEFAULT_STATE_DIR,
  hostJsonPath,
  lockPath,
  logPath,
  processAlive,
  removeHostInfo,
  socketPath,
  writeHostInfo,
} from "./rpc/socket.js";
import { RotatingLog } from "../runtime/rotating-log.js";
import { redactDiagnosticText } from "../runtime/redact.js";

/**
 * `align-host`: the Host as its own process (docs/product/32 §4). It is
 * started by the app or by the `align` CLI, serves JSON-RPC over a unix
 * socket, and goes away on its own once nobody is connected and nothing is
 * running. Agent processes are its children, which is why ⌘Q does not stop
 * them.
 */

const IDLE_EXIT_MS = 10 * 60_000;
const IDLE_CHECK_MS = 30_000;
const SHUTDOWN_GRACE_MS = 5000;
const HOST_LOG_LIMIT = 10 * 1024 * 1024;

function argValue(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index >= 0 && argv[index + 1]) return argv[index + 1];
  const inline = argv.find((a) => a.startsWith(`${name}=`));
  return inline?.slice(name.length + 1);
}

function version(): string {
  if (process.env.ALIGN_HOST_VERSION) return process.env.ALIGN_HOST_VERSION;
  for (const candidate of ["../package.json", "../../package.json"]) {
    try {
      const raw = readFileSync(join(import.meta.dirname, candidate), "utf8");
      const parsed = JSON.parse(raw) as { version?: string };
      if (parsed.version) return parsed.version;
    } catch {
      // Bundled next to the app there is no manifest; the env var carries it.
    }
  }
  return "0.0.0";
}

/**
 * One Host per state directory. The lock is a file with a pid in it: a live
 * pid means someone got here first, a dead one means the last Host crashed.
 */
function takeLock(stateDir: string): boolean {
  const file = lockPath(stateDir);
  try {
    const fd = openSync(file, "wx");
    writeSync(fd, String(process.pid));
    closeSync(fd);
    return true;
  } catch {
    const pid = Number(readFileSync(file, "utf8").trim());
    if (Number.isFinite(pid) && pid > 0 && processAlive(pid)) return false;
    writeFileSync(file, String(process.pid));
    return true;
  }
}

/** Whether a Host is listening and accepting on `socket` within `ms`. */
function answers(socket: string, ms = 2_000): Promise<boolean> {
  return new Promise((done) => {
    const conn = connect(socket);
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      conn.destroy();
      done(ok);
    };
    const timer = setTimeout(() => finish(false), ms);
    conn.once("connect", () => finish(true));
    conn.once("error", () => finish(false));
  });
}

/** Asks a stuck Host to stop, then makes sure it is gone. */
async function retire(pid: number): Promise<void> {
  if (!Number.isFinite(pid) || pid <= 0 || pid === process.pid) return;
  const gone = async (ms: number) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (!processAlive(pid)) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return !processAlive(pid);
  };
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
  if (await gone(5_000)) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    return;
  }
  await gone(2_000);
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const stateDir =
    argValue(argv, "--state-dir") ?? process.env.ALIGN_STATE_DIR ?? DEFAULT_STATE_DIR;
  mkdirSync(stateDir, { recursive: true });
  const log = new RotatingLog(logPath(stateDir), HOST_LOG_LIMIT);
  const canaries: string[] = [];
  const say = (line: string) =>
    log.write(`${new Date().toISOString()} ${redactDiagnosticText(line, canaries)}\n`);

  if (!takeLock(stateDir)) {
    // A Host that holds the lock but no longer answers (stuck half-stopped, e.g. its app was
    // replaced under it) would block every launch for good: take over from it.
    const holder = Number(readFileSync(lockPath(stateDir), "utf8").trim());
    if (await answers(socketPath(stateDir))) {
      say(`already running; ${process.pid} exits`);
      process.stdout.write("align-host already running\n");
      return;
    }
    say(`Host ${holder} holds the lock but does not answer; taking over`);
    await retire(holder);
    if (!takeLock(stateDir)) {
      say(`could not take over from ${holder}; ${process.pid} exits`);
      return;
    }
  }

  // One core for the whole process; every connection gets a session onto it,
  // and two connections may be on two repositories (32 §4.4 rule 6).
  const core = new HostCore({ stateDir, daemon: { log: say } });
  const token = randomUUID();
  canaries.push(token);
  const socket = socketPath(stateDir);
  let idleSince: number | null = Date.now();
  const server = new RpcServer(() => new RealHost(core), {
    socketPath: socket,
    token,
    onLog: say,
    requestIdleShutdown: (rpcBusy) => core.requestIdleShutdown(rpcBusy),
    onIdleShutdownAccepted: () => {
      void stop("idle-shutdown-request");
    },
  });
  await server.listen();
  writeHostInfo(stateDir, {
    pid: process.pid,
    socket,
    version: version(),
    userToken: token,
    startedAt: new Date().toISOString(),
  });
  say(`listening on ${socket} (pid ${process.pid}, version ${version()})`);

  const cleanup = (): void => {
    removeHostInfo(stateDir);
    rmSync(lockPath(stateDir), { force: true });
  };

  let stopping = false;
  const stop = async (reason: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    say(`stopping: ${reason}`);
    // Whatever hangs (a client that never closes, a runtime that will not stop), the process
    // leaves and releases its lock: a Host stuck half-stopped blocks every later launch.
    setTimeout(() => {
      say("stop did not finish in time; exiting");
      cleanup();
      process.exit(1);
    }, SHUTDOWN_GRACE_MS + 5_000);
    clearInterval(idleTimer);
    await server.close().catch(() => undefined);
    await core.close(SHUTDOWN_GRACE_MS).catch(() => undefined);
    cleanup();
    say("stopped");
    process.exit(0);
  };

  // Nobody watching and nothing running in any open repository for ten
  // minutes: go away (32 §4.4 rule 3).
  const idleTimer = setInterval(() => {
    const busy = server.clientCount > 0 || core.admissionBusy;
    if (busy) {
      idleSince = null;
      return;
    }
    idleSince ??= Date.now();
    if (Date.now() - idleSince >= IDLE_EXIT_MS) void stop("idle");
  }, IDLE_CHECK_MS);
  idleTimer.unref();

  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => void stop(signal));
  process.on("uncaughtException", (error) => {
    say(`uncaught: ${error.stack ?? error.message}`);
    // While stopping there is nothing left to protect: leave rather than hang holding the lock.
    if (stopping) {
      cleanup();
      process.exit(1);
    }
  });
  // Nothing else keeps the process alive once the socket server is the only
  // handle; the server itself does that, so there is no artificial timer here.
  say(`host.json written to ${hostJsonPath(stateDir)}`);
}

const started = process.argv[1];
if (started && resolve(started) === fileURLToPath(import.meta.url)) {
  main().catch((error: Error) => {
    process.stderr.write(`${redactDiagnosticText(error)}\n`);
    process.exit(1);
  });
}
