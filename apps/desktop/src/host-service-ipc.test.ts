import type { AlignDesktop } from "./preload/index.js";
import { expect, it, vi } from "vitest";
const electron = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  desktop: undefined as AlignDesktop | undefined,
}));
vi.mock("electron", () => ({
  contextBridge: {
    exposeInMainWorld: (name: string, value: AlignDesktop) => {
      if (name === "alignDesktop") electron.desktop = value;
    },
  },
  ipcRenderer: {
    invoke: async (channel: string, ...args: unknown[]) =>
      electron.handlers.get(channel)!({}, ...structuredClone(args)),
  },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      electron.handlers.set(channel, handler),
  },
}));
import "./preload/index.js";
import { HostService } from "./main/host-service.js";
import { registerHostServiceIpc } from "./main/host-service-ipc.js";

it("keeps service control on the desktop bridge while project RPC is disconnected", async () => {
  let pid: number | null = null;
  const service = new HostService({
    mode: () => "standalone",
    logFile: () => "/nonexistent/host.log",
    inspect: async () => ({
      pid,
      version: "test",
      startedAt: null,
      liveRuns: 0,
      openProjects: 0,
      error: null,
    }),
    start: async () => {
      pid = 42;
    },
    stop: async () => {
      pid = null;
      return { stopped: true, reason: "stopped" };
    },
  });
  const reconnect = vi.fn(async () => undefined);
  registerHostServiceIpc(service, reconnect);
  const bridge = electron.desktop!;
  expect((await bridge.hostServiceStatus()).phase).toBe("stopped");
  expect(await bridge.controlHostService("start")).toMatchObject({
    accepted: true,
    after: { pid: 42 },
  });
  expect(reconnect).toHaveBeenCalledOnce();
  expect(await bridge.controlHostService("stop")).toMatchObject({
    accepted: true,
    after: { desiredRunning: false },
  });
  expect(reconnect).toHaveBeenCalledOnce();
  await expect(
    electron.handlers.get("desktop:host-service:control")!({}, "force-stop"),
  ).rejects.toThrow(/Invalid/);
  expect(await bridge.hostServiceLog()).toMatchObject({ available: false });
});
