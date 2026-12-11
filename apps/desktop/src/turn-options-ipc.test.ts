import type { Host, TurnOptions } from "@align/contracts";
import { expect, it, vi } from "vitest";
import type { AlignBridge } from "./preload/index.js";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  bridge: undefined as AlignBridge | undefined,
  sender: { id: 1 },
}));
vi.mock("electron", () => ({
  BrowserWindow: { fromWebContents: () => null },
  contextBridge: {
    exposeInMainWorld: (name: string, bridge: AlignBridge) => {
      if (name === "alignHost") electron.bridge = bridge;
    },
  },
  ipcRenderer: {
    invoke: async (channel: string, ...args: unknown[]) =>
      electron.handlers.get(channel)!({ sender: electron.sender }, ...structuredClone(args)),
  },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      electron.handlers.set(channel, handler),
  },
}));

import "./preload/index.js";
import { registerHostIpc } from "./main/host-ipc.js";
import { createIpcHost } from "./renderer/ipc-host.js";

it("distinguishes stream errors, successful completion and explicit cancellation", async () => {
  for (const ending of [undefined, "stream failed"]) {
    let end!: (error?: string) => void;
    const stop = vi.fn();
    const host = createIpcHost({
      ...electron.bridge!,
      startStream: (_id, _run, _event, done) => {
        end = done;
        return stop;
      },
    });
    const stream = host.runStream("r")[Symbol.asyncIterator]();
    end(ending);
    if (ending) await expect(stream.next()).rejects.toThrow(ending);
    else expect(await stream.next()).toEqual({ done: true, value: undefined });
    await stream.return!();
    expect(await stream.next()).toEqual({ done: true, value: undefined });
    expect(stop).toHaveBeenCalledOnce();
  }
});

/*
 * `omitted` is what the Host must be called with when the caller left `options`
 * off. The trailing `undefined` is dropped before the call crosses the bridge,
 * because the same proxy shape travels over the RPC wire, where
 * `JSON.stringify` would turn it into `null` — and a `null` in an optional
 * trailing position is not "absent", it is a value the Host has to reject. What
 * the receiver reads for `options` is `undefined` either way.
 */
const cases = [
  {
    method: "dispatch",
    args: ["task", { kind: "agent", id: "agent" }],
    omitted: ["task", { kind: "agent", id: "agent" }],
    call: (host: Host, options?: TurnOptions) =>
      host.dispatch("task", { kind: "agent", id: "agent" }, options),
  },
  {
    method: "dispatch",
    args: ["task", undefined],
    omitted: ["task"],
    call: (host: Host, options?: TurnOptions) => host.dispatch("task", undefined, options),
  },
  {
    method: "say",
    args: [{ agentId: "agent" }, "hello"],
    omitted: [{ agentId: "agent" }, "hello"],
    call: (host: Host, options?: TurnOptions) => host.say({ agentId: "agent" }, "hello", options),
  },
  {
    method: "proposeTree",
    args: ["agent", "brief"],
    omitted: ["agent", "brief"],
    call: (host: Host, options?: TurnOptions) => host.proposeTree("agent", "brief", options),
  },
] as const;

it.each(cases)(
  "forwards $method options, omission, results and errors through preload/main",
  async ({ method, args, omitted, call }) => {
    const result = method === "proposeTree" ? undefined : { id: "run", model: "turn-model" };
    const handler = vi.fn(async () => result);
    const host = { [method]: handler } as unknown as Host;
    registerHostIpc(async () => host, {
      onProjectOpened: async () => undefined,
      pickDirectory: async () => null,
      pickSkillArchive: async () => null,
      pickPdfMaterial: async () => null,
      openWindow: async () => undefined,
    });
    const renderer = createIpcHost(electron.bridge!);
    const options = Object.freeze({ model: "turn-model", effort: "low" });
    await expect(call(renderer, options)).resolves.toEqual(result);
    expect(handler).toHaveBeenLastCalledWith(...args, options);
    await expect(call(renderer)).resolves.toEqual(result);
    expect(handler).toHaveBeenLastCalledWith(...omitted);
    // Whatever the arity, every argument the caller left off reads as absent.
    const received = handler.mock.lastCall as unknown[];
    for (let i = omitted.length; i < args.length + 1; i++) expect(received[i]).toBeUndefined();
    const error = new Error("Host refused the turn");
    handler.mockRejectedValueOnce(error);
    await expect(call(renderer, options)).rejects.toBe(error);
    expect(handler).toHaveBeenCalledTimes(3);
  },
);
