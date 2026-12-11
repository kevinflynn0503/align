import type { Host } from "@align/contracts";
import { beforeEach, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
}));
vi.mock("electron", () => ({
  BrowserWindow: { fromWebContents: () => null },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      electron.handlers.set(channel, handler),
  },
}));

import { registerHostIpc } from "./main/host-ipc.js";
import { guardPreviewNavigation } from "./main/preview-navigation.js";
import { createIpcHost } from "./renderer/ipc-host.js";

beforeEach(() => electron.handlers.clear());

it("allows preview open and close across both desktop bridge layers", async () => {
  const calls: { method: string; args: unknown[] }[] = [];
  const bridge = {
    call: async (method: string, args: unknown[]) => {
      calls.push({ method, args });
      return method === "openPreview"
        ? { id: "p", url: "http://preview", status: "ready" }
        : method === "previewStatus"
          ? { id: "p", status: "ready", checkedAt: "now" }
          : method === "supervisionSnapshot"
            ? { snapshot: { workId: "work", digest: "revision" } }
            : { id: "p", status: "closed" };
    },
  };
  const renderer = createIpcHost(bridge as never);
  const input = { resourceId: "page", source: { kind: "project" as const } };
  await renderer.openPreview!(input, "/repo");
  await renderer.previewStatus!("p", "/repo");
  await renderer.closePreview!("p", "/repo");
  await renderer.supervisionSnapshot!("work", "/repo");
  expect(calls).toEqual([
    { method: "openPreview", args: [input, "/repo"] },
    { method: "previewStatus", args: ["p", "/repo"] },
    { method: "closePreview", args: ["p", "/repo"] },
    { method: "supervisionSnapshot", args: ["work", "/repo"] },
  ]);

  const real = {
    openPreview: vi.fn(async () => ({ id: "p" })),
    previewStatus: vi.fn(async () => ({ id: "p", status: "ready" })),
    closePreview: vi.fn(async () => ({ id: "p", status: "closed" })),
    supervisionSnapshot: vi.fn(async () => ({ snapshot: { workId: "work" } })),
  } as unknown as Host;
  registerHostIpc(async () => real, {
    onProjectOpened: async () => undefined,
    pickDirectory: async () => null,
    pickSkillArchive: async () => null,
    pickPdfMaterial: async () => null,
    openWindow: async () => undefined,
  });
  const invoke = electron.handlers.get("host:call")!;
  const sender = { sender: { id: 1 } };
  await expect(invoke(sender, "openPreview", [input, "/repo"])).resolves.toEqual({ id: "p" });
  await expect(invoke(sender, "previewStatus", ["p", "/repo"])).resolves.toEqual({
    id: "p",
    status: "ready",
  });
  await expect(invoke(sender, "closePreview", ["p", "/repo"])).resolves.toEqual({
    id: "p",
    status: "closed",
  });
  await expect(invoke(sender, "supervisionSnapshot", ["work", "/repo"])).resolves.toEqual({
    snapshot: { workId: "work" },
  });
  expect(real.supervisionSnapshot).toHaveBeenCalledWith("work", "/repo");
});

it("keeps script and meta navigation inside the current preview capability", () => {
  const event = (url: string, source: string) => {
    const preventDefault = vi.fn();
    guardPreviewNavigation({
      url,
      isMainFrame: false,
      isSameDocument: false,
      frame: { url: source },
      preventDefault,
      defaultPrevented: false,
    } as never);
    return preventDefault;
  };
  const source = "http://127.0.0.1:4321/preview/secret/index.html";
  expect(event("http://127.0.0.1:4321/preview/secret/next.html", source)).not.toHaveBeenCalled();
  expect(event("https://example.com/script", source)).toHaveBeenCalledOnce();
  expect(event("https://example.com/meta", source)).toHaveBeenCalledOnce();
  expect(event("http://127.0.0.1:4321/preview/other/page.html", source)).toHaveBeenCalledOnce();
  expect(event("https://example.com/app", "file:///app/index.html")).not.toHaveBeenCalled();
});
