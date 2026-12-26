import { afterEach, beforeEach, expect, it } from "vitest";

import {
  CRASH_MARKER,
  HANG_MARKER,
  WRITE_MARKER,
  readDaemonTasks,
} from "../../daemon/fake-daemon.fixture.js";
import type { RealHost } from "../../platform/real-host.js";
import { type Bench, ada, makeBench, openHost, taskStatus, waitFor } from "./host.fixture.js";

// The idle reject → immediate follow-up case is covered in golden-paths.test.ts.
let bench: Bench;
beforeEach(() => {
  bench = makeBench();
  process.env.ALIGN_FAKE_DAEMON_CANNED = "codex";
});
afterEach(async () => {
  delete process.env.ALIGN_FAKE_DAEMON_CANNED;
  await bench.dispose();
});

const REASON = "把输出改成两行";
const prompts = () => readDaemonTasks(bench.daemonLog).map((t) => String(t.chat_message));
const mentions = (prompt: string) => prompt.split(REASON).length - 1;
const delivery = async (host: RealHost, runId: string) =>
  (await host.reviews()).find((r) => r.runId === runId)?.rejectDelivery;

async function inReview(host: RealHost) {
  await host.updateProject({ checks: [] });
  const a = await host.createTask({ title: `A ${WRITE_MARKER}`, areaId: "core" });
  const first = await host.dispatch(a.id);
  await waitFor(async () => (await taskStatus(host, a.id)) === "review");
  return { a, first };
}

/** Task A waits in review while task B keeps the only slot of the Agent busy. */
async function busyWithReview(host: RealHost) {
  const { a, first } = await inReview(host);
  const b = await host.createTask({ title: `B ${HANG_MARKER}`, areaId: "core" });
  const busy = await host.dispatch(b.id);
  await waitFor(async () => prompts().length === 2);
  return { a, first, busy };
}

it("queues the follow-up behind the busy Agent and gives it the reason once", async () => {
  const host = await openHost(bench);
  const { a, first, busy } = await busyWithReview(host);

  expect((await host.reject(first.id, REASON)).rejectDelivery).toBe("queued");
  await host.stopRun(busy.id);
  await waitFor(async () => (await taskStatus(host, a.id)) === "review");
  expect(prompts().map(mentions)).toEqual([0, 0, 1]);

  await host.dispatch(a.id);
  await waitFor(async () => prompts().length === 4);
  expect(mentions(prompts()[3]!)).toBe(0);
  expect(await delivery(host, first.id)).toBe("delivered");
  await host.close();
});

it("says a reason still queued at a Host restart waits for the next dispatch", async () => {
  const host = await openHost(bench);
  const { a, first } = await busyWithReview(host);
  await host.reject(first.id, REASON);
  await host.close();

  const reopened = await openHost(bench);
  expect(await delivery(reopened, first.id)).toBe("waiting");
  await reopened.dispatch(a.id);
  await waitFor(async () => prompts().length === 3);
  expect(mentions(prompts()[2]!)).toBe(1);
  await reopened.close();
});

it("keeps the reason when the follow-up's CLI is not available", async () => {
  process.env.ALIGN_OPENCODE_BIN = "/nonexistent/opencode";
  const host = await openHost(bench);
  const { a, first } = await inReview(host);
  await host.saveAgent({ ...ada, provider: "opencode" });
  await host.reject(first.id, REASON);
  await waitFor(async () => (await taskStatus(host, a.id)) === "todo");
  expect(await delivery(host, first.id)).toBe("waiting");
  await host.saveAgent(ada);
  await host.dispatch(a.id);
  await waitFor(async () => prompts().length === 2);
  expect(mentions(prompts()[1]!)).toBe(1);
  await host.close();
});

it("does not repeat a reason whose turn started and then failed", async () => {
  const host = await openHost(bench);
  const { a, first } = await inReview(host);
  await host.reject(first.id, `${REASON} ${CRASH_MARKER}`);
  await waitFor(async () => (await taskStatus(host, a.id)) === "todo");
  expect(await delivery(host, first.id)).toBe("delivered");
  await host.dispatch(a.id);
  await waitFor(async () => (await taskStatus(host, a.id)) === "review");
  expect(prompts().map(mentions)).toEqual([0, 1, 0]);
  await host.close();
});
