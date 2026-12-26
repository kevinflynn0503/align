import type { HostServiceReceipt, HostServiceStatus } from "@align/contracts";
import { expect, it, vi } from "vitest";

import { HostUpgradeWatcher, type PendingHost } from "./host-upgrade.js";

const base: HostServiceStatus = {
  phase: "running",
  desiredRunning: true,
  pid: 7,
  version: "0.1.0",
  startedAt: null,
  liveRuns: 2,
  openProjects: 1,
  observedAt: "",
  error: null,
  mode: "standalone",
  idleExitMs: 600000,
};

it("keeps a deferred Host while Runs are live or unreadable, replaces it at zero and reconnects", async () => {
  let status = base;
  const restart = vi.fn(async () => ({ accepted: true }) as HostServiceReceipt);
  const reconnect = vi.fn(async () => undefined);
  const published: (PendingHost | null)[] = [];
  const watcher = new HostUpgradeWatcher({
    appVersion: "0.1.1",
    status: async () => status,
    restart,
    reconnect,
    publish: (pending) => published.push(pending),
    everyMs: 60_000,
  });
  await watcher.tick();
  expect(watcher.pending).toEqual({ version: "0.1.0", liveRuns: 2 });
  status = { ...base, liveRuns: null, error: "diagnostics failed" };
  await watcher.tick();
  expect(restart).not.toHaveBeenCalled();
  status = { ...base, liveRuns: 0 };
  await watcher.tick();
  watcher.stop();
  expect(restart).toHaveBeenCalledOnce();
  expect(reconnect).toHaveBeenCalledOnce();
  expect(published).toEqual([{ version: "0.1.0", liveRuns: 2 }, null]);
});
