import { HOST_METHODS, HOST_NON_CALL_MEMBERS } from "@align/contracts";
import { CALL_METHOD_SET } from "@align/real-host";
import { expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { fromWebContents: vi.fn() },
}));
vi.mock("electron", () => electron);

import { CALLABLE } from "./main/host-ipc.js";
import type { AlignBridge } from "./preload/index.js";
import { createIpcHost } from "./renderer/ipc-host.js";

/*
 * A Host method used to be written down three times by hand: `CALL_METHODS`
 * (what the Host serves over RPC and to the development browser bridge),
 * `CALLABLE` (what the main process lets the renderer invoke) and the object
 * `createIpcHost` returns (what the renderer can actually reach). Nothing made
 * them agree: every member of `Host` is optional, so a proxy that omits a
 * method still type-checks, the UI reads the absence as "this Host cannot do
 * it" and falls back silently. 共同理解 was reachable in the development
 * browser and absent from the packaged app for exactly that reason.
 *
 * All three now derive from `HOST_METHODS`, which `tsc` holds equal to
 * `keyof Host`. What no compiler covers is the step from that list to a live
 * object — the forwards are generated at run time, and the main process guards
 * by name — so that is what these tests read back.
 */

/** Shell affordances and the two members with a channel of their own. */
const NOT_A_NAMED_CALL = [
  ...HOST_NON_CALL_MEMBERS,
  "onConnectionChange",
  "connectionState",
] as const;

const sorted = (names: Iterable<string>) => [...names].sort();

it("exposes the same Host methods over the desktop bridge as over RPC", () => {
  const host = createIpcHost({} as AlignBridge);
  const excluded = new Set<string>(NOT_A_NAMED_CALL);
  const renderer = sorted(Object.keys(host).filter((name) => !excluded.has(name)));
  const expected = sorted(HOST_METHODS);

  // A method the renderer proxy offers but the main process blocks rejects at
  // run time with "host method not allowed", which no type or build catches.
  expect(renderer.filter((name) => !CALLABLE.has(name))).toEqual([]);
  // A method the main process allows but the Host does not serve is dead weight
  // that reads as an allowed call right up to the socket.
  expect(sorted(CALLABLE).filter((name) => !CALL_METHOD_SET.has(name))).toEqual([]);
  // A method served over RPC but unreachable in the packaged app is a feature
  // that works in development and is missing from the product.
  expect(sorted(CALL_METHOD_SET).filter((name) => !renderer.includes(name))).toEqual([]);
  // And the generated proxy really produced all of them, as functions: the
  // three checks above would all pass on a proxy that generated nothing.
  expect(renderer).toEqual(expected);
  const members = host as unknown as Record<string, unknown>;
  expect(expected.filter((name) => typeof members[name] !== "function")).toEqual([]);
});

it("keeps the bridge-only and own-channel members out of the call surface", () => {
  const host = createIpcHost({} as AlignBridge);
  const keys = new Set(Object.keys(host));
  // Excluding a member the proxy does not even offer would hide a real gap.
  expect(NOT_A_NAMED_CALL.filter((name) => !keys.has(name))).toEqual([]);
  // None of them may also travel as a named Host call.
  expect(NOT_A_NAMED_CALL.filter((name) => CALL_METHOD_SET.has(name))).toEqual([]);
});

function recordingHost() {
  const calls: { method: string; args: unknown[] }[] = [];
  const host = createIpcHost({
    call: (method: string, args: unknown[]) => {
      calls.push({ method, args });
      return Promise.resolve(undefined);
    },
  } as unknown as AlignBridge);
  return { calls, host };
}

it("lets the renderer read and rewrite the shared understanding", () => {
  const { calls, host } = recordingHost();

  void host.understanding?.("core");
  void host.updateUnderstanding?.(null, "goal", "ship login first", "human");

  expect(calls).toEqual([
    { method: "understanding", args: ["core"] },
    { method: "updateUnderstanding", args: [null, "goal", "ship login first", "human"] },
  ]);
  for (const { method } of calls) expect(CALLABLE.has(method)).toBe(true);
});

it("forwards all tree blackboard calls over the desktop bridge", () => {
  const { calls, host } = recordingHost();

  void host.boardEntries?.({ scopeType: "channel", scopeId: "auth", sinceSeq: 2 });
  void host.postBoardEntry?.({
    scopeType: "channel",
    scopeId: "auth",
    kind: "progress",
    summary: "done",
  });
  void host.boardClaims?.("auth");
  void host.claimBoardPaths?.({ runId: "run-1", paths: ["packages/auth/**"] });
  void host.releaseBoardClaim?.("run-1");

  expect(calls.map((entry) => entry.method)).toEqual([
    "boardEntries",
    "postBoardEntry",
    "boardClaims",
    "claimBoardPaths",
    "releaseBoardClaim",
  ]);
  for (const { method } of calls) {
    expect(CALLABLE.has(method)).toBe(true);
    expect(CALL_METHOD_SET.has(method)).toBe(true);
  }
});

it("drops the optional arguments a caller left off, and keeps the ones it gave", () => {
  const { calls, host } = recordingHost();

  // An omitted optional argument must not travel: `JSON.stringify` turns an
  // `undefined` array item into `null`, and the Host asks
  // `expectedRepoRoot !== undefined` — so sending it refuses the call as a
  // stale one from a window that has since switched projects.
  void host.readFile("docs/a.md");
  void host.updateTask("t-1", { title: "写文件" });
  void host.workspaceUsage?.();
  // An `undefined` between two given arguments stays, or the ones after it
  // would shift a position left.
  void host.writeFile("docs/a.md", "next", undefined, "before");
  // A given argument is never dropped for being last.
  void host.readFile("docs/a.md", "/repo");

  expect(calls).toEqual([
    { method: "readFile", args: ["docs/a.md"] },
    { method: "updateTask", args: ["t-1", { title: "写文件" }] },
    { method: "workspaceUsage", args: [] },
    { method: "writeFile", args: ["docs/a.md", "next", undefined, "before"] },
    { method: "readFile", args: ["docs/a.md", "/repo"] },
  ]);
});
