import { HostService } from "./host-service.js";
import { saveDesktopSettings } from "./settings.js";
import type { Host } from "@align/contracts";
import {
  connectHost,
  decideVersionAction,
  DEFAULT_STATE_DIR,
  ensureHost,
  findHost,
  hostJsonPath,
  HostCore,
  lockPath,
  logPath,
  processAlive,
  readHostInfo,
  RealHost,
  redactDiagnosticText,
  socketPath,
} from "@align/real-host";
import { app } from "electron";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { networkEnvironment } from "./network-env.js";
import { shellPathEnvironment } from "./shell-path.js";

/**
 * How a window gets a Host (docs/product/32 §4.4). By default the Host is its
 * own process: the app finds it or starts it, and talks to it over a socket,
 * so ⌘Q does not take the running Agents with it.
 * `ALIGN_HOST_MODE=inproc` keeps the single-process behaviour for debugging
 * and for the boot smoke test.
 *
 * `connect()` is called once per window: in `process` mode that is a socket
 * connection of its own, in `inproc` mode a session onto the one `HostCore`
 * this process owns. Either way the window can be on a repository of its own
 * (32 §4.4 rule 6).
 */

export type HostMode = "process" | "inproc";

export const hostMode = (): HostMode =>
  process.env.ALIGN_HOST_MODE === "inproc" ? "inproc" : "process";

export const stateDir = (): string => process.env.ALIGN_STATE_DIR ?? DEFAULT_STATE_DIR;

/** The one in-process Host every `inproc` window shares. */
let inprocCore: HostCore | null = null;

/**
 * The compiled `align-host` entry. Packaged it sits unasar'd next to the app
 * resources; in development it is the real-host build output.
 */
function hostEntry(): string {
  if (app.isPackaged) return join(process.resourcesPath, "host", "main.js");
  return join(import.meta.dirname, "../../../../packages/real-host/dist/platform/main.js");
}

const settingsFile = () => join(app.getPath("userData"), "settings.json");

/** The app leaves the Host running on quit unless the person asked otherwise. */
export async function stopHostOnQuit(): Promise<boolean> {
  try {
    const settings = JSON.parse(await readFile(settingsFile(), "utf8")) as {
      stopHostOnQuit?: boolean;
    };
    return settings.stopHostOnQuit === true;
  } catch {
    return false;
  }
}

export async function setStopHostOnQuit(value: boolean): Promise<void> {
  await saveDesktopSettings({ stopHostOnQuit: value });
}

/** Asks the Host process to end; only ever called when the setting is on. */
export interface StopHostResult {
  readonly stopped: boolean;
  readonly liveRuns: number;
  readonly reason:
    | "not-running"
    | "active-runs"
    | "diagnostics-failed"
    | "stopped"
    | "stop-timeout"
    | "unsupported";
}

type StopTarget =
  | { readonly status: "not-running" | "diagnostics-failed" }
  | {
      readonly status: "ready";
      readonly liveRuns: number;
      stop(): Promise<{ readonly status: "busy" | "accepted"; readonly liveRuns: number }>;
      stopped(): Promise<boolean>;
    };

/** Bound diagnostics/control calls and close even a late successful connection. */
async function serviceClient<T>(
  dir: string,
  token: string,
  label: string,
  action: (client: Awaited<ReturnType<typeof connectHost>>) => Promise<T>,
): Promise<T> {
  let done = false;
  let client: Awaited<ReturnType<typeof connectHost>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = connectHost(dir, token, label).then(async (connected) => {
    client = connected;
    if (done) throw new Error("Host request timed out");
    return action(connected);
  });
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Host request timed out")), 3000);
      }),
    ]);
  } finally {
    done = true;
    if (timer) clearTimeout(timer);
    client?.close();
    void work.finally(() => client?.close()).catch(() => undefined);
  }
}

async function inspectStopTarget(dir = stateDir()): Promise<StopTarget> {
  const info = readHostInfo(dir);
  if (!info) return { status: "not-running" };
  const diagnostics = await serviceClient(dir, info.userToken, "desktop-stop", (client) =>
    client.platformDiagnostics(),
  ).catch(() => null);
  if (
    !diagnostics ||
    diagnostics.process.pid !== info.pid ||
    !Number.isInteger(diagnostics.liveRuns) ||
    diagnostics.liveRuns < 0
  )
    return { status: "diagnostics-failed" };
  return {
    status: "ready",
    liveRuns: diagnostics.liveRuns,
    stop: () =>
      serviceClient(dir, info.userToken, "desktop-idle-shutdown", (client) =>
        client.requestIdleShutdown(),
      ),
    stopped: async () => {
      // Socket closure only means the server stopped accepting work. Success
      // waits for the exact process and every discovery artifact, after core
      // shutdown and its final writes have completed.
      const released = () =>
        !processAlive(info.pid) &&
        [hostJsonPath(dir), lockPath(dir), socketPath(dir)].every((path) => !existsSync(path));
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline && !released())
        await new Promise((resolve) => setTimeout(resolve, 50));
      return released();
    },
  };
}

export async function stopHost(
  inspect: () => Promise<StopTarget> = () => inspectStopTarget(),
): Promise<StopHostResult> {
  const target = await inspect();
  if (target.status !== "ready")
    return { stopped: target.status === "not-running", liveRuns: 0, reason: target.status };
  if (target.liveRuns > 0)
    return { stopped: false, liveRuns: target.liveRuns, reason: "active-runs" };
  try {
    const receipt = await target.stop();
    if (receipt.status === "busy")
      return { stopped: false, liveRuns: receipt.liveRuns, reason: "active-runs" };
    if (receipt.status !== "accepted" || receipt.liveRuns !== 0)
      return { stopped: false, liveRuns: 0, reason: "diagnostics-failed" };
    const stopped = await target.stopped();
    return { stopped, liveRuns: 0, reason: stopped ? "stopped" : "stop-timeout" };
  } catch (error) {
    // An older Host may not implement the safe gate. Never fall back to a
    // process signal after an RPC failure or an unsupported method.
    return {
      stopped: false,
      liveRuns: 0,
      reason: /unavailable|unknown method|not.*function/i.test(String(error))
        ? "unsupported"
        : "diagnostics-failed",
    };
  }
}

export interface Connected {
  readonly host: Host;
  readonly mode: HostMode;
  /** Fires when the Host process went away, so the app can start over. */
  onLost(listener: (reason: string) => void): void;
  /** Ends this window's session; the Host and its other windows carry on. */
  dispose(): void;
}

/** What the Host gets on top of the app's own environment: the shell's PATH, the system proxy, packaged resources. */
async function hostEnvironment(): Promise<Record<string, string>> {
  const [shell, network] = await Promise.all([shellPathEnvironment(), networkEnvironment()]);
  return { ...shell, ...network, ...packagedEnvironment() };
}

/** Only installed apps select this layout; development keeps source resource lookup. */
function packagedEnvironment(): Record<string, string> {
  if (!app.isPackaged) return {};
  const resources = join(process.resourcesPath, "host");
  return {
    ALIGN_RESOURCE_DIR: resources,
    ALIGN_RUNTIME_BIN: join(
      process.resourcesPath,
      "align-runtime",
      "bin",
      process.platform === "win32" ? "align-runtime.exe" : "align-runtime",
    ),
    ALIGN_CLI_ENTRY: join(resources, "cli.js"),
    ALIGN_HOST_ENTRY: join(resources, "main.js"),
    ALIGN_NODE_EXECUTABLE: process.execPath,
  };
}

/**
 * A Host older than the app is replaced before the app talks to it, unless
 * Runs are still going: those keep the old Host until they finish (32 §4.4
 * rule 4). Only packaged builds have a meaningful app version, so development
 * never restarts anything on this account.
 */
export async function alignVersion(dir: string, version: string): Promise<void> {
  const found = await findHost(dir);
  if (found.status !== "running") return;
  let action;
  try {
    // A fresh connection has no project. Only global diagnostics can protect
    // Runs owned by other windows/projects; failed evidence must defer upgrade.
    const diagnostics = await serviceClient(
      dir,
      found.info.userToken,
      "desktop-upgrade",
      (client) => client.platformDiagnostics(),
    );
    if (
      diagnostics.process.pid !== found.info.pid ||
      !Number.isInteger(diagnostics.liveRuns) ||
      diagnostics.liveRuns < 0
    )
      return;
    action = decideVersionAction(version, found.info.version, diagnostics.liveRuns);
  } catch {
    return;
  }
  if (action !== "restart") return;
  const result = await stopHost(() => inspectStopTarget(dir));
  if (!result.stopped && result.reason !== "active-runs")
    throw new Error(
      "旧后台服务无法安全自动替换，请在运行结束后手动退出旧服务再升级 / Safe Host upgrade unavailable",
    );
}

/**
 * Resolves to a `Host`, or rejects with a sentence the window can show: the
 * renderer already surfaces a failed Host call, and the log path is the first
 * thing anyone needs.
 */
async function connectWindow(): Promise<Connected> {
  const dir = stateDir();
  const resources = await hostEnvironment();
  if (hostMode() === "inproc") {
    // Every window is a session onto the same core, so two of them can hold
    // two repositories open without either tearing the other's down.
    // Resource locations are process-wide; Node mode is set only on internal child commands.
    Object.assign(process.env, resources);
    inprocCore ??= new HostCore({ stateDir: dir });
    const host = new RealHost(inprocCore);
    return {
      host,
      mode: "inproc",
      onLost: () => undefined,
      dispose: () => void host.close().catch(() => undefined),
    };
  }
  try {
    if (app.isPackaged) await alignVersion(dir, app.getVersion());
    await ensureHost({
      stateDir: dir,
      entry: hostEntry(),
      execPath: process.execPath,
      env: { ...resources, ELECTRON_RUN_AS_NODE: "1", ALIGN_HOST_VERSION: app.getVersion() },
    });
    const client = await connectHost(dir, undefined, "desktop");
    return {
      host: client,
      mode: "process",
      onLost: (listener) => {
        client.onClosed(listener);
      },
      dispose: () => client.close(),
    };
  } catch (error) {
    throw new Error(
      `Host 无法启动：${redactDiagnosticText(error)}\n日志：${logPath(dir)}\n` +
        `Cannot start the Host; see the log above.`,
    );
  }
}

export const hostService = new HostService({
  mode: () => (hostMode() === "process" ? "standalone" : "embedded"),
  logFile: () => logPath(stateDir()),
  inspect: async () => {
    const info = readHostInfo(stateDir());
    const empty = {
      pid: null,
      version: null,
      startedAt: null,
      liveRuns: null,
      openProjects: null,
      error: null,
    };
    if (hostMode() === "inproc") {
      const diagnostics = inprocCore?.diagnostics(null);
      return diagnostics
        ? {
            ...empty,
            ...diagnostics.process,
            liveRuns: diagnostics.liveRuns,
            openProjects: diagnostics.openProjects,
          }
        : empty;
    }
    if (!info || !processAlive(info.pid)) return empty;
    return serviceClient(stateDir(), info.userToken, "desktop-service", async (client) => {
      const diagnostics = await client.platformDiagnostics();
      if (
        diagnostics.process.pid !== info.pid ||
        !Number.isInteger(diagnostics.liveRuns) ||
        diagnostics.liveRuns < 0
      )
        throw new Error("Host diagnostics unavailable");
      return {
        ...empty,
        pid: info.pid,
        version: diagnostics.process.version,
        startedAt: diagnostics.process.startedAt,
        liveRuns: diagnostics.liveRuns,
        openProjects: diagnostics.openProjects,
      };
    }).catch((error: unknown) => ({
      ...empty,
      pid: info.pid,
      version: info.version,
      error: redactDiagnosticText(error),
    }));
  },
  start: async () => {
    const dir = stateDir();
    if (app.isPackaged) await alignVersion(dir, app.getVersion());
    await ensureHost({
      stateDir: dir,
      entry: hostEntry(),
      execPath: process.execPath,
      env: {
        ...(await hostEnvironment()),
        ELECTRON_RUN_AS_NODE: "1",
        ALIGN_HOST_VERSION: app.getVersion(),
      },
    });
  },
  stop: () => stopHost(),
});

export const connect = (): Promise<Connected> => hostService.connection(connectWindow);
