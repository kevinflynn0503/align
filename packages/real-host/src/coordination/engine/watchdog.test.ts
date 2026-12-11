import type { AgentInput } from "@align/contracts";
import { hostText } from "@align/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { HANG_MARKER } from "../../daemon/fake-daemon.fixture.js";
import { type Bench, makeBench, openHost, runOf, taskStatus, waitFor } from "./host.fixture.js";
import { limitsOf } from "./watchdog.js";

/**
 * The per-turn inactivity watchdog and the Run wall clock (docs/product/32
 * §4.5), driven against a fake Claude that never finishes its turn.
 */

const cc: AgentInput = {
  id: "cc",
  name: "CC",
  provider: "claude-code",
  model: "",
  instructions: "",
  isolation: "worktree",
};

let bench: Bench;

beforeEach(() => {
  bench = makeBench();
  process.env.ALIGN_FAKE_DAEMON_CANNED = "claude";
});

afterEach(async () => {
  delete process.env.ALIGN_FAKE_DAEMON_CANNED;
  delete process.env.ALIGN_TURN_IDLE_MS;
  delete process.env.ALIGN_RUN_MAX_MS;
  await bench.dispose();
});

const openWithCc = async () => {
  const host = await openHost(bench, [cc]);
  await host.saveArea({
    id: "core",
    title: "核心",
    parentId: null,
    owner: { kind: "agent", id: "cc" },
    paths: [],
    summary: "",
    docs: [],
  });
  return host;
};

describe("watchdogs", () => {
  it("asks whether a silent turn is stuck; waiting re-arms it and stopping ends the Run", async () => {
    process.env.ALIGN_TURN_IDLE_MS = "500";
    const host = await openWithCc();
    const task = await host.createTask({ title: `写文件 ${HANG_MARKER}`, areaId: "core" });
    const run = await host.dispatch(task.id);

    await waitFor(async () => (await host.inbox()).length === 1);
    const first = (await host.inbox())[0]!;
    if (first.kind !== "question") throw new Error("expected a question");
    expect(first).toMatchObject({ runId: run.id, taskId: task.id, agentId: "cc" });
    expect(first.options).toHaveLength(2);
    // The Agent may still be working; the question does not park the Run.
    expect((await runOf(host, run.id))?.outcome).toBe("running");

    await host.resolveInbox(first.id, first.options[1]!);
    await waitFor(async () => (await host.inbox()).some((i) => i.id !== first.id));
    const second = (await host.inbox())[0]!;
    if (second.kind !== "question") throw new Error("expected a second question");
    expect(second.id).not.toBe(first.id);
    expect((await runOf(host, run.id))?.outcome).toBe("running");

    await host.resolveInbox(second.id, second.options[0]!);
    await waitFor(async () => (await taskStatus(host, task.id)) === "todo");
    expect((await runOf(host, run.id))?.outcome).toBe("stopped");
    expect(await host.inbox()).toEqual([]);
    await host.close();
  });

  it("fails a Run that outlives its wall clock and hands the task back", async () => {
    process.env.ALIGN_RUN_MAX_MS = "600";
    const host = await openWithCc();
    const task = await host.createTask({ title: `写文件 ${HANG_MARKER}`, areaId: "core" });
    const run = await host.dispatch(task.id);
    await waitFor(async () => (await runOf(host, run.id))?.outcome === "failed");
    const ended = (await runOf(host, run.id))!;
    expect(ended.summary).toBe(
      hostText("zh").events.runTimedOut(limitsOf((await host.project())!).maxHours),
    );
    expect(await taskStatus(host, task.id)).toBe("todo");
    expect(await host.inbox()).toEqual([]);
    await host.close();
  });

  it("ends a chat turn that never finishes at the wall clock too", async () => {
    process.env.ALIGN_RUN_MAX_MS = "600";
    const host = await openWithCc();
    const run = await host.say({ agentId: "cc" }, `问一下 ${HANG_MARKER}`);
    await waitFor(async () => (await runOf(host, run.id))?.outcome === "failed");
    expect((await runOf(host, run.id))!.summary).toBe(
      hostText("zh").events.runTimedOut(limitsOf((await host.project())!).maxHours),
    );
    await host.close();
  });

  it("reads the limits from the project with sane defaults", () => {
    const base = {
      id: "p",
      name: "p",
      repoRoot: "/",
      checks: [],
      defaultProvider: "codex" as const,
      coordinatorId: null,
      language: "zh" as const,
    };
    expect(limitsOf(base)).toMatchObject({ idleMinutes: 30, maxHours: 4, maxParallelRuns: 4 });
    const tuned = { ...base, turnIdleTimeoutMin: 5, runMaxHours: 1, maxParallelRuns: 2 };
    expect(limitsOf(tuned)).toMatchObject({ idleMinutes: 5, maxHours: 1, maxParallelRuns: 2 });
    // Nonsense values fall back rather than disabling a guard.
    const broken = { ...base, maxParallelRuns: 0, runMaxHours: -1 };
    expect(limitsOf(broken)).toMatchObject({
      maxHours: 4,
      maxParallelRuns: 4,
    });
    process.env.ALIGN_TURN_IDLE_MS = "250";
    expect(limitsOf(tuned).idleMs).toBe(250);
  });
});
