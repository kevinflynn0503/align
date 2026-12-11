import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { HostService, type ServiceBackend } from "./main/host-service.js";

function fixture() {
  let pid: number | null = 42;
  let liveRuns: number | null = 0;
  const backend: ServiceBackend = {
    mode: () => "standalone",
    logFile: () => "unused",
    inspect: async () => ({
      pid,
      liveRuns,
      openProjects: 2,
      version: "test",
      startedAt: null,
      error: null,
    }),
    start: vi.fn(async () => {
      pid = (pid ?? 42) + 1;
    }),
    stop: vi.fn(async () => {
      pid = null;
      return { stopped: true, reason: "stopped" } as const;
    }),
  };
  return {
    backend,
    service: new HostService(backend),
    activity: (value: number | null) => {
      liveRuns = value;
    },
  };
}

it("protects every project's activity and fails closed when activity cannot be confirmed", async () => {
  const { backend, service, activity } = fixture();
  activity(2);
  expect(await service.control("restart")).toMatchObject({
    accepted: false,
    reason: "active-runs",
    after: { pid: 42, desiredRunning: true },
  });
  activity(null);
  expect(await service.control("stop")).toMatchObject({
    accepted: false,
    reason: "diagnostics-failed",
  });
  expect(backend.stop).not.toHaveBeenCalled();
});

it("retains a manual stop across automatic reconnect and resumes only after explicit Start", async () => {
  const { backend, service } = fixture();
  const stopped = await service.control("stop");
  expect(stopped).toMatchObject({
    accepted: true,
    after: { phase: "stopped", desiredRunning: false },
  });
  const implicit = vi.fn(async () => true);
  await expect(service.connection(implicit)).rejects.toThrow(/manually stopped/);
  expect(implicit).not.toHaveBeenCalled();
  expect(backend.start).not.toHaveBeenCalled();
  const started = await service.control("start");
  expect(started).toMatchObject({
    accepted: true,
    after: { phase: "idle", desiredRunning: true, pid: 43 },
  });
  await expect(service.connection(implicit)).resolves.toBe(true);
  expect(started.id).not.toBe(stopped.id);
});

it("serializes lifecycle requests and does not turn a late busy refusal into a restart", async () => {
  const { backend, service } = fixture();
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  backend.stop = vi.fn(async () => {
    await wait;
    return { stopped: false, reason: "active-runs" } as const;
  });
  const restarting = service.control("restart");
  const connection = vi.fn(async () => "retained");
  const connecting = service.connection(connection);
  await vi.waitFor(() => expect(backend.stop).toHaveBeenCalledOnce());
  expect(connection).not.toHaveBeenCalled();
  expect((await service.status()).phase).toBe("stopping");
  release();
  expect(await restarting).toMatchObject({ accepted: false, reason: "active-runs" });
  expect(await connecting).toBe("retained");
  expect(backend.start).not.toHaveBeenCalled();
  backend.stop = async () => ({ stopped: false, reason: "stop-timeout" });
  expect(await service.control("stop")).toMatchObject({
    accepted: false,
    reason: "stop-timeout",
    after: { desiredRunning: false },
  });
  backend.inspect = async () => ({
    pid: null,
    version: null,
    startedAt: null,
    liveRuns: 0,
    openProjects: 0,
    error: null,
  });
  await expect(service.connection(connection)).rejects.toThrow(/manually stopped/);
  expect((await service.status()).desiredRunning).toBe(false);
  expect(backend.start).not.toHaveBeenCalled();
});

it("bounds and redacts the owned log and rejects symlink substitution", async () => {
  const dir = await mkdtemp(join(tmpdir(), "align-service-log-"));
  try {
    const { backend } = fixture();
    const path = join(dir, "host.log");
    const service = new HostService({ ...backend, logFile: () => path });
    expect(await service.log()).toMatchObject({ available: false });
    await writeFile(
      path,
      "x".repeat(100_000) +
        '\nINFO ready\nAPI_KEY=secret-canary\n{"level":"error","prompt":"private-canary"}\n',
    );
    const log = await service.log();
    expect(log).toMatchObject({ available: true, truncated: true });
    expect(Buffer.byteLength(log.text)).toBeLessThan(65536);
    expect(log.text).toContain("INFO ready");
    expect(log.text).not.toMatch(/secret-canary|private-canary/);
    await rm(path);
    await symlink(join(dir, "outside"), path);
    await writeFile(join(dir, "outside"), "must not read");
    expect(await service.log()).toMatchObject({ available: false, text: "" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
