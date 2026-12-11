import type { TimelineEvent } from "@align/contracts";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readInvocations } from "../../fake-clis.fixture.js";
import type { RealHost } from "../../platform/real-host.js";
import { type Bench, makeBench, openHost, runDirFor, taskStatus, waitFor } from "./host.fixture.js";

/*
 * `project.setup` (32 §10.1): the commands a fresh checkout needs —
 * `pnpm install`, because it starts without `node_modules`. The agent's own
 * worktree belongs to Multica's daemon and is told the commands in its
 * prompt; the Host runs them once per review checkout, before its checks,
 * announces them on the Run, and a failure is reported but never blocks it.
 */

let bench: Bench;
let host: RealHost;

beforeEach(() => {
  bench = makeBench();
});

afterEach(async () => {
  await host?.close();
  await bench.dispose();
});

const untilReview = (taskId: string) =>
  waitFor(async () => (await taskStatus(host, taskId)) === "review", 20_000);

const eventsOf = async (runId: string) => {
  const events: TimelineEvent[] = [];
  for await (const e of host.runStream(runId)) events.push(e);
  return events;
};

describe("worktree setup", () => {
  it.each(["setup", "checks"] as const)(
    "stops a running %s command before returning",
    async (phase) => {
      host = await openHost(bench);
      await host.updateProject({
        setup: [],
        checks: [],
        [phase]: ["echo ready > command-ready; sleep 60; touch command-finished"],
      });
      const task = await host.createTask({ title: "写文件", areaId: "core" });
      const run = await host.dispatch(task.id);
      const workspace = (await host.workspaces()).find((item) => item.taskId === task.id)!;
      await waitFor(() => existsSync(join(workspace.path, "command-ready")));
      await host.stopRun(run.id);
      expect((await host.runs()).find((item) => item.id === run.id)?.outcome).toBe("stopped");
      expect(await taskStatus(host, task.id)).toBe("todo");
      expect(existsSync(join(workspace.path, "command-finished"))).toBe(false);
    },
    5000,
  );

  it("runs the setup commands in the new review checkout before the checks and says so on the Run", async () => {
    host = await openHost(bench);
    await host.updateProject({ checks: [], setup: ["touch setup-ran", "echo prepared >&2"] });
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    const run = await host.dispatch(task.id);
    await untilReview(task.id);

    const workspace = (await host.workspaces()).find((w) => w.taskId === task.id)!;
    expect(existsSync(join(workspace.path, "setup-ran"))).toBe(true);
    const events = await eventsOf(run.id);
    const announced = events.filter((e) => e.kind === "progress" && e.text.includes("setup-ran"));
    expect(announced).toHaveLength(1);
    expect(events.findIndex((e) => e === announced[0])).toBeGreaterThan(
      events.findIndex((e) => e.kind === "tool"),
    );
    expect(readFileSync(join(runDirFor(bench, run.id), "stderr.log"), "utf8")).toContain(
      "prepared",
    );
    expect(readInvocations(bench.log)).toHaveLength(1);
    expect(readInvocations(bench.log)[0]!.prompt).toContain("touch setup-ran");
  });

  it("reports a failing command with its output and lets the dispatch go ahead", async () => {
    host = await openHost(bench);
    await host.updateProject({
      checks: [],
      setup: ["echo boom >&2; exit 7", "touch after-failure"],
    });
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    const run = await host.dispatch(task.id);
    await untilReview(task.id);

    const workspace = (await host.workspaces()).find((w) => w.taskId === task.id)!;
    expect(existsSync(join(workspace.path, "after-failure"))).toBe(true);
    const events = await eventsOf(run.id);
    const failure = events.find((e) => e.kind === "progress" && e.text.includes("boom"));
    expect(failure).toBeTruthy();
    expect(failure && "text" in failure ? failure.text : "").toContain("7");
    expect((await host.runs()).find((r) => r.id === run.id)?.outcome).toBe("done");
  });

  it("does not run again for a worktree that already exists", async () => {
    host = await openHost(bench);
    await host.updateProject({ checks: [], setup: ["echo once >> setup-count"] });
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    const run = await host.dispatch(task.id);
    await untilReview(task.id);

    // A second Run on the same task reuses the worktree: the person rejects and the Agent redoes it.
    await host.reject(run.id, "再来一次");
    await waitFor(
      async () =>
        (await host.reviews()).filter((r) => r.taskId === task.id && r.decision === "pending")
          .length === 1,
      20_000,
    );
    expect((await host.runs()).filter((r) => r.taskId === task.id)).toHaveLength(2);
    const workspace = (await host.workspaces()).find((w) => w.taskId === task.id)!;
    expect(readFileSync(join(workspace.path, "setup-count"), "utf8")).toBe("once\n");
  });
});
