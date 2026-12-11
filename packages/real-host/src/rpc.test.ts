import type { Change, Host, TimelineEvent, Task } from "@align/contracts";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { RpcClient } from "./platform/rpc/client.js";
import { RpcServer } from "./platform/rpc/server.js";

/**
 * The wire between the app and the Host process: one request/response, one
 * server push per collection change, and a Run stream that completes.
 */

const task: Task = {
  id: "t-1",
  title: "写文件",
  areaId: "core",
  parentId: null,
  status: "todo",
  assignee: null,
  acceptance: "",
  createdAt: "2026-09-05T00:00:00.000Z",
  updatedAt: "2026-09-05T00:00:00.000Z",
};

const event = (text: string): TimelineEvent => ({ kind: "progress", at: text, text });

function fakeHost() {
  const listeners = new Set<(c: Change) => void>();
  let live = true;
  const host = {
    tasks: async () => [task],
    readFile: async (path: string) => {
      if (path === "missing") throw new Error("找不到文件");
      return `内容 ${path}`;
    },
    subscribe: (l: (c: Change) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    async *runStream(): AsyncIterable<TimelineEvent> {
      yield event("一");
      yield event("二");
      while (live) await new Promise((r) => setTimeout(r, 10));
      yield event("三");
    },
  };
  return {
    host: host as unknown as Host,
    emit: (change: Change) => listeners.forEach((l) => l(change)),
    finish: () => (live = false),
  };
}

const waitFor = async (predicate: () => boolean, ms = 2000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("timed out");
};

let dir: string;
let server: RpcServer;
let socket: string;

beforeEach(() => {
  dir = mkdtempSync(join("/tmp", "align-rpc-"));
  socket = join(dir, "host.sock");
});

afterEach(async () => {
  await server?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("host rpc", () => {
  it("answers calls, pushes changes and streams a run until it ends", async () => {
    const fake = fakeHost();
    server = new RpcServer(() => fake.host, { socketPath: socket, token: "s3cret" });
    await server.listen();
    const client = await RpcClient.connect(socket, "s3cret", "test");

    expect((await client.tasks()).map((t) => t.title)).toEqual(["写文件"]);
    expect(await client.readFile("README.md")).toBe("内容 README.md");
    await expect(client.readFile("missing")).rejects.toThrow("找不到文件");

    const changes: Change[] = [];
    client.subscribe((c) => changes.push(c));
    await waitFor(() => server.clientCount === 1);
    fake.emit({ collection: "tasks", ids: ["t-1"] });
    await waitFor(() => changes.length === 1);
    expect(changes[0]).toEqual({ collection: "tasks", ids: ["t-1"] });

    const seen: string[] = [];
    const collected = (async () => {
      for await (const e of client.runStream("run-1")) if (e.kind === "progress") seen.push(e.text);
    })();
    await waitFor(() => seen.length === 2);
    fake.finish();
    await collected;
    expect(seen).toEqual(["一", "二", "三"]);

    const secret = `ALIGN_TOKEN=ASSIGN_CANARY
Authorization: Bearer BEARER_CANARY
https://example.invalid/?api_key=QUERY_CANARY&session=URL_SESSION_CANARY
sessionId=SESSION_CANARY
{"authorization":"JSON_AUTH_CANARY","cookie":"JSON_COOKIE_CANARY"}
-----BEGIN PRIVATE KEY-----
PEM_CANARY
-----END PRIVATE KEY-----
prompt=private words`;
    Object.assign(fake.host, {
      readFile: async () => {
        throw new Error(secret);
      },
      async *runStream() {
        yield event("redaction probe");
        throw new Error(secret);
      },
    });
    const callError = await client.readFile("README.md").catch((value: Error) => value.message);
    let streamError = "";
    try {
      for await (const _event of client.runStream("run-2")) void _event;
    } catch (value) {
      streamError = (value as Error).message;
    }
    for (const error of [callError, streamError]) {
      expect(error).not.toMatch(/CANARY|private words|s3cret/);
      expect(error).toContain("[REDACTED]");
    }
    client.close();
  });

  it("closes a connection that presents the wrong token", async () => {
    const fake = fakeHost();
    server = new RpcServer(() => fake.host, { socketPath: socket, token: "s3cret" });
    await server.listen();
    await expect(RpcClient.connect(socket, "guess", "test")).rejects.toThrow(/unauthorized/);
    expect(server.clientCount).toBe(0);
  });
});
