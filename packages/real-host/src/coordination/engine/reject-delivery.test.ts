import { afterEach, beforeEach, expect, it } from "vitest";

import { HANG_MARKER, WRITE_MARKER, readDaemonTasks } from "../../daemon/fake-daemon.fixture.js";
import type { RealHost } from "../../platform/real-host.js";
import { type Bench, makeBench, openHost, runOf, taskStatus, waitFor } from "./host.fixture.js";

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

/** Task A waits in review while task B keeps the only slot of the Agent busy. */
async function busyWithReview(host: RealHost) {
  await host.updateProject({ checks: [] });
  const a = await host.createTask({ title: `A ${WRITE_MARKER}`, areaId: "core" });
  const first = await host.dispatch(a.id);
  await waitFor(async () => (await taskStatus(host, a.id)) === "review");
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
  const delivered = (await host.reviews()).find((r) => r.runId === first.id);
  expect(delivered?.rejectDelivery).toBe("delivered");
  await host.close();
});

it("keeps an undelivered reason across a Host restart for a manual dispatch", async () => {
  const host = await openHost(bench);
  const { a, first, busy } = await busyWithReview(host);
  await host.reject(first.id, REASON);
  const queued = (await host.runs()).find((r) => r.taskId === a.id && r.id !== first.id)!;
  await host.stopRun(queued.id);
  await host.stopRun(busy.id);
  await waitFor(async () => (await runOf(host, busy.id))?.outcome !== "running");
  await host.close();

  const reopened = await openHost(bench);
  await reopened.dispatch(a.id);
  await waitFor(async () => prompts().length === 3);
  expect(mentions(prompts()[2]!)).toBe(1);
  await reopened.close();
});
