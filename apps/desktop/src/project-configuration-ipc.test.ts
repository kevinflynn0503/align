import type { Host, ProjectConfiguration } from "@align/contracts";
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
import { createIpcHost } from "./renderer/ipc-host.js";

beforeEach(() => electron.handlers.clear());

it("carries project navigation read and CAS save through both desktop bridge layers", async () => {
  const configuration = {
    definition: {
      path: ".work/definition.yaml",
      name: "Custom",
      description: "",
      scenario: "custom",
      typeIds: [],
      views: [],
    },
    navigation: { revision: "r1", items: [] },
  } as ProjectConfiguration;
  const calls: { method: string; args: unknown[] }[] = [];
  const renderer = createIpcHost({
    call: async (method: string, args: unknown[]) => {
      calls.push({ method, args });
      return configuration;
    },
  } as never);
  const input = { expectedRevision: "r1", items: configuration.navigation.items };
  await renderer.projectTemplates!();
  await renderer.openProject("/repo", { templateId: "research" });
  await renderer.projectConfiguration!("/repo");
  await renderer.saveProjectNavigation!(input, "/repo");
  expect(calls).toEqual([
    { method: "projectTemplates", args: [] },
    { method: "openProject", args: ["/repo", { templateId: "research" }] },
    { method: "projectConfiguration", args: ["/repo"] },
    { method: "saveProjectNavigation", args: [input, "/repo"] },
  ]);

  const host = {
    projectTemplates: vi.fn(async () => []),
    openProject: vi.fn(async () => ({ id: "research" })),
    projectConfiguration: vi.fn(async () => configuration),
    saveProjectNavigation: vi.fn(async () => configuration),
  } as unknown as Host;
  registerHostIpc(async () => host, {
    onProjectOpened: async () => undefined,
    pickDirectory: async () => null,
    pickSkillArchive: async () => null,
    pickPdfMaterial: async () => null,
    openWindow: async () => undefined,
  });
  const invoke = electron.handlers.get("host:call")!;
  await expect(invoke({ sender: { id: 1 } }, "projectTemplates", [])).resolves.toEqual([]);
  await invoke({ sender: { id: 1 } }, "openProject", ["/repo", { templateId: "research" }]);
  expect(host.openProject).toHaveBeenCalledWith("/repo", { templateId: "research" });
  await expect(invoke({ sender: { id: 1 } }, "projectConfiguration", ["/repo"])).resolves.toEqual(
    configuration,
  );
  await expect(
    invoke({ sender: { id: 1 } }, "saveProjectNavigation", [input, "/repo"]),
  ).resolves.toEqual(configuration);
});
