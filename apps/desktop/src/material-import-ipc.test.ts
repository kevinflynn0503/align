import type { Host, PickedPdfMaterial } from "@align/contracts";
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

it("keeps explicit PDF selection separate while carrying material import through Host IPC", async () => {
  const picked: PickedPdfMaterial = { name: "brief.pdf", dataBase64: "JVBERi0=" };
  const calls: { method: string; args: unknown[] }[] = [];
  const renderer = createIpcHost({
    call: async (method: string, args: unknown[]) => {
      calls.push({ method, args });
      return { note: { id: "note" }, source: { kind: "pdf" }, version: { revision: "fixed" } };
    },
    pickSkillArchive: async () => null,
    pickPdfMaterial: async () => picked,
  } as never);
  expect(await renderer.pickPdfMaterial()).toEqual(picked);
  const input = { kind: "pdf" as const, ...picked };
  await renderer.importProjectMaterial!(input, "/repo");
  expect(calls).toEqual([{ method: "importProjectMaterial", args: [input, "/repo"] }]);

  const host = { importProjectMaterial: vi.fn(async () => ({ ok: true })) } as unknown as Host;
  registerHostIpc(async () => host, {
    onProjectOpened: async () => undefined,
    pickDirectory: async () => null,
    pickSkillArchive: async () => null,
    pickPdfMaterial: async () => picked,
    openWindow: async () => undefined,
  });
  await expect(electron.handlers.get("host:pick-pdf-material")!({ sender: {} })).resolves.toEqual(
    picked,
  );
  await expect(
    electron.handlers.get("host:call")!({ sender: { id: 1 } }, "importProjectMaterial", [
      input,
      "/repo",
    ]),
  ).resolves.toEqual({ ok: true });
  expect(host.importProjectMaterial).toHaveBeenCalledWith(input, "/repo");
});

it("imports an explicitly picked Skill archive through the desktop Host", async () => {
  const path = "/selected/workflow.skill";
  const add = vi.fn(async () => ({ created: true }));
  registerHostIpc(async () => ({ addSkill: add }) as unknown as Host, {
    onProjectOpened: async () => undefined,
    pickDirectory: async () => null,
    pickSkillArchive: async () => path,
    pickPdfMaterial: async () => null,
    openWindow: async () => undefined,
  });
  const event = { sender: { id: 1 } };
  const renderer = createIpcHost({
    pickSkillArchive: () => electron.handlers.get("host:pick-skill-archive")!(event),
    call: (method: string, args: unknown[]) =>
      electron.handlers.get("host:call")!(event, method, args),
  } as never);
  const selected = await renderer.pickSkillArchive();
  expect(await renderer.addSkill!({ kind: "archive", path: selected! })).toEqual({ created: true });
  expect(add).toHaveBeenCalledWith({ kind: "archive", path });
});
