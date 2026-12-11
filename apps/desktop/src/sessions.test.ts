import type { Host, Project } from "@align/contracts";
import type { WebContents } from "electron";
import { afterEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ desiredRunning: true, connections: [] as unknown[] }));
vi.mock("electron", () => ({
  app: { dock: { setBadge: vi.fn() }, setBadgeCount: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));
vi.mock("./main/host-process.js", () => ({
  connect: async () => harness.connections.shift(),
  hostService: {
    get desiredRunning() {
      return harness.desiredRunning;
    },
  },
}));

import * as sessions from "./main/sessions.js";

const contents = (id: number) =>
  ({ id, isDestroyed: () => false, once: vi.fn(), send: vi.fn() }) as unknown as WebContents;
function connection(name: string, fail = false) {
  const opened: string[] = [];
  let lost: ((reason: string) => void) | null = null;
  const host = {
    openProject: async (repoRoot: string) => {
      opened.push(repoRoot);
      if (fail) throw new Error("repository temporarily unavailable");
      return { id: name, name, repoRoot } as Project;
    },
    subscribe: () => () => undefined,
    inbox: async () => [],
  } as unknown as Host;
  const value = {
    host,
    mode: "process" as const,
    onLost: (listener: (reason: string) => void) => (lost = listener),
    dispose: vi.fn(),
  };
  return { host, opened, value, lose: (reason: string) => lost?.(reason) };
}
afterEach(() => {
  sessions.disposeAllSessions();
  harness.connections.length = 0;
  harness.desiredRunning = true;
});

it("recovers the exact window root and ignores callbacks from its old connection", async () => {
  const alpha = connection("alpha"),
    fresh = connection("fresh"),
    second = connection("second"),
    unavailable = connection("unavailable", true),
    recovered = connection("recovered");
  harness.connections.push(
    alpha.value,
    fresh.value,
    second.value,
    unavailable.value,
    recovered.value,
  );
  sessions.configureSessions({
    remember: async () => undefined,
    lastProject: async () => "/repos/beta",
  });
  const first = contents(7);
  sessions.intendProject(first.id, "/repos/alpha");
  const oldHost = await sessions.hostFor(first);
  const open = oldHost.openProject.bind(oldHost);
  let release!: () => void;
  oldHost.openProject = (root) =>
    new Promise((resolve) => (release = () => void open(root).then(resolve)));
  const lateOpen = oldHost.openProject("/repos/obsolete");
  alpha.lose("host connection closed");
  expect(await sessions.hostFor(first)).toBe(fresh.host);
  release();
  await lateOpen;
  await expect(sessions.noteProject(first.id, "/repos/obsolete", oldHost)).rejects.toThrow(
    "Host connection changed",
  );
  alpha.lose("late close event");
  expect(sessions.connectionState(first.id)).toMatchObject({
    status: "ready",
    repoRoot: "/repos/alpha",
    epoch: 2,
  });
  expect(fresh.value.dispose).not.toHaveBeenCalled();
  const other = contents(8);
  sessions.intendProject(other.id, "/repos/alpha");
  await sessions.hostFor(other);
  second.lose("host crashed");
  await expect(sessions.hostFor(other)).rejects.toThrow("temporarily unavailable");
  expect(sessions.connectionState(other.id)).toMatchObject({
    status: "disconnected",
    repoRoot: "/repos/alpha",
  });
  await sessions.hostFor(other);
  expect(unavailable.opened).toEqual(["/repos/alpha"]);
  expect(recovered.opened).toEqual(["/repos/alpha"]);
  expect(sessions.connectionState(other.id)).toMatchObject({
    status: "ready",
    repoRoot: "/repos/alpha",
  });
});

it("marks a manual stop non-retryable and restores the exact project on an explicit start", async () => {
  const old = connection("old"),
    fresh = connection("fresh");
  harness.connections.push(old.value, fresh.value);
  const window = contents(91);
  sessions.intendProject(window.id, "/repos/manual-stop");
  await sessions.hostFor(window);
  harness.desiredRunning = false;
  old.lose("service manually stopped");
  expect(sessions.connectionState(window.id)).toMatchObject({
    status: "disconnected",
    retryable: false,
    repoRoot: "/repos/manual-stop",
  });
  harness.desiredRunning = true;
  await sessions.hostFor(window);
  expect(fresh.opened).toEqual(["/repos/manual-stop"]);
  expect(sessions.connectionState(window.id)).toMatchObject({
    status: "ready",
    repoRoot: "/repos/manual-stop",
  });
});
