import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { DaemonHub, type TaskHandlers } from "./hub.js";
import type { DaemonTask } from "./protocol.js";

let dir: string;
let hub: DaemonHub;

/** An agent runtime that registers nothing and just stays up, recording its pid. */
function idleRuntime(): string {
  const bin = join(dir, "idle-runtime.sh");
  writeFileSync(bin, `#!/bin/sh\necho $$ > "${join(dir, "pid")}"\nexec sleep 60\n`);
  chmodSync(bin, 0o755);
  return bin;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "align-hub-"));
  hub = new DaemonHub({ stateDir: dir, binary: idleRuntime() });
  await hub.start();
});
afterEach(async () => {
  await hub.close();
  rmSync(dir, { recursive: true, force: true });
});

const token = () =>
  (
    JSON.parse(
      readFileSync(
        join(
          dir,
          "runtime/profiles",
          readdirSync(join(dir, "runtime/profiles"))[0]!,
          "config.json",
        ),
        "utf8",
      ),
    ) as {
      token: string;
    }
  ).token;
async function daemon(route: string, body: unknown = {}) {
  const res = await fetch(`${hub.url}/api/daemon/${route}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
}

/** Handlers that record how the task ended. */
function recorder() {
  const log: string[] = [];
  const handlers: TaskHandlers = {
    onMessages: () => undefined,
    onSession: () => undefined,
    onUsage: () => undefined,
    onComplete: () => log.push("complete"),
    onFail: (r) => log.push(`fail: ${r.error}`),
    onCancelled: () => log.push("cancelled"),
    onUndelivered: (text) => log.push(`unsent: ${text}`),
  };
  return { log, handlers };
}
const task = (id: string): Omit<DaemonTask, "workspace_id" | "auth_token"> =>
  ({ id, runtime_id: "rt", agent: {}, project_resources: [] }) as never;

async function claimed(id: string, handlers: TaskHandlers) {
  const registered = (await daemon("register", {
    daemon_id: "d",
    runtimes: [{ type: "claude", version: "1" }],
  })) as { body: { runtimes: { id: string }[] } };
  hub.enqueue({ ...task(id), runtime_id: registered.body.runtimes[0]!.id }, handlers);
  await daemon("tasks/claim", { runtime_ids: [registered.body.runtimes[0]!.id] });
}

it("hands back text steered into a turn that ended before the daemon claimed it", async () => {
  const { log, handlers } = recorder();
  await claimed("t1", handlers);
  expect(hub.supplement("t1", "one more thing")).toBe(true);
  await daemon("tasks/t1/complete", { output: "done" });
  expect(log).toEqual(["unsent: one more thing", "complete"]);
});

it("ends a running task when the daemon dies instead of leaving it live", async () => {
  const { log, handlers } = recorder();
  await claimed("t2", handlers);
  await expect.poll(() => existsSync(join(dir, "pid")), { timeout: 5000 }).toBe(true);
  process.kill(Number(readFileSync(join(dir, "pid"), "utf8")), "SIGKILL");
  await expect.poll(() => log.length, { timeout: 5000 }).toBe(1);
  expect(log[0]).toMatch(/^fail: /);
});

it("answers a request that makes a handler throw instead of crashing the Host", async () => {
  const { handlers } = recorder();
  await claimed("t3", {
    ...handlers,
    onMessages: () => {
      throw new Error("boom");
    },
  });
  const res = await daemon("tasks/t3/messages", { messages: [{}] });
  expect(res.status).toBe(500);
  expect((await daemon("workspaces")).status).toBe(200);
});
