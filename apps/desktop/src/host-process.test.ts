import { HostService } from "./main/host-service.js";
import {
  connectHost,
  hostJsonPath,
  lockPath,
  processAlive,
  readHostInfo,
  type RpcClient,
} from "@align/real-host";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { alignVersion, stopHost } from "./main/host-process.js";

/**
 * What the app does at startup, without the app: start `align-host` as its
 * own process, talk to it over its socket, and let it clean up after a
 * SIGTERM. Skipped until real-host has been built.
 */

const entry = join(import.meta.dirname, "../../../packages/real-host/dist/platform/main.js");
const built = existsSync(entry);

let dir: string;
let stateDir: string;
let repo: string;
let other: string;
let child: ReturnType<typeof spawn> | null = null;
let client: RpcClient | null = null;
let second: RpcClient | null = null;
const home = process.env.HOME;
/** The real-host build's stand-in for Multica's daemon (fake-daemon.fixture.ts). */
const fakeDaemon = built
  ? ((await import(
      join(import.meta.dirname, "../../../packages/real-host/dist/daemon/fake-daemon.fixture.js")
    )) as typeof import("../../../packages/real-host/src/daemon/fake-daemon.fixture.js"))
  : null;
const HANG_MARKER = fakeDaemon?.HANG_MARKER ?? "";

const waitFor = async (predicate: () => boolean | Promise<boolean>, ms = 10_000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("timed out");
};

const proof = (name: string, value: unknown) => {
  const output = process.env.ALIGN_SERVICE_PROOF_DIR;
  if (output?.startsWith("/tmp/")) {
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, name + ".json"), JSON.stringify(value, null, 2));
  }
};

beforeEach(() => {
  // The Host names a project by its real path (macOS /var is /private/var).
  dir = realpathSync(mkdtempSync(join(tmpdir(), "align-host-process-")));
  stateDir = join(dir, "state");
  repo = join(dir, "repo");
  other = join(dir, "other");
  mkdirSync(stateDir, { recursive: true });
  process.env.ALIGN_STATE_DIR = stateDir;
  // A Host started here runs the test stand-in for Multica's daemon, never the
  // real one, and keeps its profile out of the person's home directory.
  mkdirSync(join(dir, "home"));
  process.env.HOME = join(dir, "home");
  if (fakeDaemon) process.env.ALIGN_RUNTIME_BIN = fakeDaemon.installFakeDaemon(join(dir, "bin"));
  for (const root of [repo, other]) {
    mkdirSync(root, { recursive: true });
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root });
    git("init", "-q", "-b", "main");
    writeFileSync(join(root, "README.md"), "# host process\n");
    git("add", ".");
    git("commit", "-q", "-m", "init");
  }
});

afterEach(() => {
  client?.close();
  second?.close();
  client = null;
  second = null;
  if (child?.pid) {
    try {
      process.kill(child.pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
  child = null;
  delete process.env.ALIGN_STATE_DIR;
  delete process.env.ALIGN_RUNTIME_BIN;
  process.env.HOME = home;
  rmSync(dir, { recursive: true, force: true });
});

it("gates an explicit Host stop on diagnostics and verified cleanup", async () => {
  const signal = vi.fn();
  const target = (liveRuns: number, stopped: boolean) => async () =>
    ({
      status: "ready",
      liveRuns,
      stop: async () => {
        signal();
        return { status: "accepted", liveRuns: 0 } as const;
      },
      stopped: async () => stopped,
    }) as const;
  // prettier-ignore
  const results = await Promise.all([stopHost(target(1, true)), stopHost(async () => ({ status: "diagnostics-failed" })), stopHost(target(0, false)), stopHost(target(0, true))]);
  // prettier-ignore
  expect(results.map(({ stopped, reason }) => `${stopped}:${reason}`).join()).toBe("false:active-runs,false:diagnostics-failed,false:stop-timeout,true:stopped");
  expect(signal).toHaveBeenCalledTimes(2);
});

describe.skipIf(!built)("align-host as its own process", () => {
  it(
    "advertises itself, serves a project and cleans up on SIGTERM",
    { timeout: 30_000 },
    async () => {
      child = spawn(process.execPath, [entry, "--state-dir", stateDir], { stdio: "ignore" });
      await waitFor(() => existsSync(hostJsonPath(stateDir)));
      expect(existsSync(lockPath(stateDir))).toBe(true);

      client = await connectHost(stateDir, undefined, "test");
      const project = await client.openProject(repo);
      expect(project.name).toBe("repo");
      expect((await client.project())?.repoRoot).toBe(project.repoRoot);
      expect(existsSync(join(repo, ".work", "project.yaml"))).toBe(true);
      // The project's runtime state belongs to the Host's state directory.
      expect(existsSync(join(stateDir, "projects"))).toBe(true);

      const firstPid = readHostInfo(stateDir)!.pid;
      let lost = "";
      client.onClosed((reason) => (lost = reason));
      process.kill(firstPid, "SIGKILL");
      await waitFor(() => !processAlive(firstPid) && Boolean(lost));
      await expect(client.project()).rejects.toThrow(/closed/);
      client.close();
      child = spawn(process.execPath, [entry, "--state-dir", stateDir], { stdio: "ignore" });
      await waitFor(() => (readHostInfo(stateDir)?.pid ?? firstPid) !== firstPid);
      client = await connectHost(stateDir, undefined, "after-crash");
      expect((await client.openProject(repo)).repoRoot).toBe(repo);

      expect(await stopHost()).toMatchObject({ stopped: true, reason: "stopped" });
      expect(processAlive(child.pid!)).toBe(false);
      // prettier-ignore
      expect([hostJsonPath(stateDir), lockPath(stateDir), join(stateDir, "host.sock")].some(existsSync)).toBe(false);
    },
  );

  it(
    "defers replacement for a Run in another project even when the checking session has no project",
    { timeout: 30_000 },
    async () => {
      // The fake daemon's canned codex turn holds until it is stopped.
      child = spawn(process.execPath, [entry, "--state-dir", stateDir], {
        stdio: "ignore",
        env: {
          ...process.env,
          ALIGN_FAKE_DAEMON_CANNED: "codex",
          ALIGN_HOST_VERSION: "old-version",
        },
      });
      await waitFor(() => existsSync(hostJsonPath(stateDir)));
      client = await connectHost(stateDir, undefined, "window-A");
      await client.openProject(repo);
      await client.saveAgent({
        id: "held",
        name: "Held",
        provider: "codex",
        runtime: "codex",
        model: "",
        instructions: "",
        isolation: "shared",
      });
      const run = await client.say({ agentId: "held" }, `${HANG_MARKER} controlled hold`);
      await waitFor(async () => (await client!.runs()).some((r) => r.outcome === "running"));
      second = await connectHost(stateDir, undefined, "unbound-window");
      expect(await second.runs()).toEqual([]);
      expect((await second.platformDiagnostics()).liveRuns).toBe(1);
      const busyReceipt = await second.requestIdleShutdown();
      expect(busyReceipt).toEqual({ status: "busy", liveRuns: 1 });
      const pid = readHostInfo(stateDir)!.pid;
      await alignVersion(stateDir, "new-version");
      expect(processAlive(pid)).toBe(true);
      expect((await client.runs()).find((r) => r.id === run.id)?.outcome).toBe("running");
      await expect(client.updateAgent("held", { archived: true })).rejects.toThrow(
        "AGENT_HAS_LIVE_RUNS",
      );
      await client.stopRun(run.id);
      expect((await client.updateAgent("held", { archived: true })).archived).toBe(true);
      const agentsFile = join(repo, ".work", "agents.yaml");
      const archived = readFileSync(agentsFile, "utf8");
      const restored = archived.replace("archived: true", "archived: false");
      expect(restored).not.toBe(archived);
      writeFileSync(agentsFile, restored);
      expect((await client.agents()).find((a) => a.id === "held")?.archived).toBe(false);
      const resumed = await client.say(
        { agentId: "held" },
        `${HANG_MARKER} controlled external-unarchive readback`,
      );
      expect(resumed.outcome).toBe("running");
      await client.stopRun(resumed.id);
      const stopReceipt = await stopHost();
      expect(stopReceipt).toMatchObject({ stopped: true });
      expect(processAlive(pid)).toBe(false);
      proof("held-run", { run, resumed, busyReceipt, hostPid: pid, stopReceipt });
    },
  );

  it(
    "controls the real Host, preserves project facts across restart, and inhibits an implicit reconnect after Stop",
    { timeout: 30_000 },
    async () => {
      const service = new HostService({
        mode: () => "standalone",
        logFile: () => join(stateDir, "host.log"),
        inspect: async () => {
          const info = readHostInfo(stateDir);
          const empty = {
            pid: null,
            version: null,
            startedAt: null,
            liveRuns: null,
            openProjects: null,
            error: null,
          };
          if (!info || !processAlive(info.pid)) return empty;
          const connection = await connectHost(stateDir);
          try {
            const d = await connection.platformDiagnostics();
            return {
              ...empty,
              pid: d.process.pid,
              version: d.process.version,
              startedAt: d.process.startedAt,
              liveRuns: d.liveRuns,
              openProjects: d.openProjects,
            };
          } finally {
            connection.close();
          }
        },
        start: async () => {
          child = spawn(process.execPath, [entry, "--state-dir", stateDir], { stdio: "ignore" });
          await waitFor(() => existsSync(hostJsonPath(stateDir)));
        },
        stop: () => stopHost(),
      });
      const started = await service.control("start");
      expect(started).toMatchObject({ accepted: true, after: { phase: "idle" } });
      client = await connectHost(stateDir, undefined, "window-A");
      second = await connectHost(stateDir, undefined, "window-B");
      await client.openProject(repo);
      await second.openProject(other);
      for (const window of [client, second])
        await window.saveArea({
          id: "core",
          title: "Core",
          parentId: null,
          owner: null,
          paths: [],
          summary: "",
          docs: [],
        });
      const a = await client.createTask({ title: "scope A", areaId: "core" });
      const b = await second.createTask({ title: "scope B", areaId: "core" });
      const old = readHostInfo(stateDir)!.pid;
      const restarted = await service.control("restart");
      expect(restarted).toMatchObject({ accepted: true, reason: "restarted" });
      expect(processAlive(old)).toBe(false);
      expect(restarted.after.pid).not.toBe(old);
      client = await connectHost(stateDir, undefined, "window-A-reconnected");
      second = await connectHost(stateDir, undefined, "window-B-reconnected");
      await client.openProject(repo);
      await second.openProject(other);
      expect((await client.tasks()).map((t) => t.id)).toContain(a.id);
      expect((await client.tasks()).map((t) => t.id)).not.toContain(b.id);
      expect((await second.tasks()).map((t) => t.id)).toContain(b.id);
      const stopped = await service.control("stop");
      expect(stopped).toMatchObject({
        accepted: true,
        after: { phase: "stopped", desiredRunning: false },
      });
      await expect(service.connection(async () => connectHost(stateDir))).rejects.toThrow(
        /manually stopped/,
      );
      expect(readHostInfo(stateDir)).toBeNull();
      const resumed = await service.control("start");
      expect(resumed).toMatchObject({ accepted: true, after: { desiredRunning: true } });
      const finalPid = resumed.after.pid!;
      expect(await service.control("stop")).toMatchObject({ accepted: true });
      expect(processAlive(finalPid)).toBe(false);
      proof("service-lifecycle", {
        started,
        restarted,
        stopped,
        resumed,
        noOwnedHostProcesses: [old, restarted.after.pid!, finalPid].every(
          (pid) => !processAlive(pid),
        ),
        projectsReadBack: [a.id, b.id],
      });
    },
  );

  it(
    "takes over from a Host that holds the lock but no longer answers",
    { timeout: 30_000 },
    async () => {
      // A stand-in for a Host stuck half-stopped: alive, holding the lock, listening nowhere.
      const stuck = spawn("sleep", ["60"], { stdio: "ignore" });
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(lockPath(stateDir), String(stuck.pid));
      child = spawn(process.execPath, [entry, "--state-dir", stateDir], { stdio: "ignore" });
      await waitFor(() => existsSync(hostJsonPath(stateDir)));
      expect(processAlive(stuck.pid!)).toBe(false);
      client = await connectHost(stateDir, undefined, "after-takeover");
      expect((await client.openProject(repo)).repoRoot).toBe(repo);
      expect(await stopHost()).toMatchObject({ stopped: true, reason: "stopped" });
    },
  );

  it("keeps two windows on two repositories at once", { timeout: 30_000 }, async () => {
    child = spawn(process.execPath, [entry, "--state-dir", stateDir], { stdio: "ignore" });
    await waitFor(() => existsSync(hostJsonPath(stateDir)));

    client = await connectHost(stateDir, undefined, "window-one");
    second = await connectHost(stateDir, undefined, "window-two");
    await client.openProject(repo);
    await second.openProject(other);

    expect((await client.project())?.name).toBe("repo");
    expect((await second.project())?.name).toBe("other");
  });
});
