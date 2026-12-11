import type { ProjectPatch } from "@align/contracts";
import { hostText } from "@align/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ASK_MARKER, readInvocations } from "../../fake-clis.fixture.js";
import {
  ada,
  type Bench,
  makeBench,
  openHost,
  runOf,
  taskStatus,
  waitFor,
  git,
} from "./host.fixture.js";

/**
 * Repo-level concurrency (docs/product/32 §8.3): past `maxParallelRuns` a
 * dispatch still creates its Run, but the CLI is not launched until a slot
 * frees; stopping a queued Run takes it out of the line.
 */

const bob = { ...ada, id: "bob", name: "Bob" };
const carol = { ...ada, id: "carol", name: "Carol" };

let bench: Bench;

beforeEach(() => {
  bench = makeBench();
});

afterEach(async () => {
  await bench.dispose();
});

const launches = () => readInvocations(bench.log).length;

describe("run queue", () => {
  it("holds the second dispatch until the first Run ends, then starts it", async () => {
    const host = await openHost(bench, [ada, bob]);
    await host.updateProject({ maxParallelRuns: 1 } as unknown as ProjectPatch);
    const t1 = await host.createTask({ title: `写文件 ${ASK_MARKER}`, areaId: "core" });
    const t2 = await host.createTask({ title: "写文件", areaId: "core" });
    const first = await host.dispatch(t1.id, { kind: "agent", id: "ada" });
    await waitFor(async () => (await host.inbox()).length === 1);

    const second = await host.dispatch(t2.id, { kind: "agent", id: "bob" });
    expect(second.outcome).toBe("running");
    expect(await taskStatus(host, t2.id)).toBe("running");
    await new Promise((r) => setTimeout(r, 300));
    expect(launches(), "the queued Run must not have started a CLI").toBe(1);
    expect((await runOf(host, second.id))?.queued, "a parked Run says so").toBe(true);
    const timeline = await host.taskTimeline(t2.id);
    expect(timeline.map((e) => (e.kind === "progress" ? e.text : e.kind))).toEqual([
      hostText("zh").events.queued(1),
    ]);

    await host.resolveInbox((await host.inbox())[0]!.id, "Ada");
    await waitFor(async () => (await taskStatus(host, t1.id)) === "review");
    await waitFor(async () => (await taskStatus(host, t2.id)) === "review");
    expect(launches()).toBe(2);
    expect((await runOf(host, first.id))?.outcome).toBe("done");
    expect((await runOf(host, second.id))?.outcome).toBe("done");
    expect((await runOf(host, second.id))?.queued).toBe(false);
    await host.close();
  });

  it("drops a queued Run when it is stopped, without ever launching it", async () => {
    const host = await openHost(bench, [ada, bob, carol]);
    await host.updateProject({ maxParallelRuns: 1 } as unknown as ProjectPatch);
    const t1 = await host.createTask({ title: `写文件 ${ASK_MARKER}`, areaId: "core" });
    const t2 = await host.createTask({ title: "写文件二", areaId: "core" });
    const t3 = await host.createTask({ title: "写文件三", areaId: "core" });
    await host.dispatch(t1.id, { kind: "agent", id: "ada" });
    await waitFor(async () => (await host.inbox()).length === 1);
    const queued = await host.dispatch(t2.id, { kind: "agent", id: "bob" });
    const third = await host.dispatch(t3.id, { kind: "agent", id: "carol" });
    expect(
      (await host.taskTimeline(t3.id)).map((e) => (e.kind === "progress" ? e.text : e.kind)),
    ).toEqual([hostText("zh").events.queued(2)]);

    await host.stopRun(queued.id);
    expect((await runOf(host, queued.id))?.outcome).toBe("stopped");
    expect(await taskStatus(host, t2.id)).toBe("todo");

    await host.resolveInbox((await host.inbox())[0]!.id, "Ada");
    await waitFor(async () => (await taskStatus(host, t3.id)) === "review");
    expect((await runOf(host, third.id))?.outcome).toBe("done");
    expect(launches(), "only the first and third Runs ran a CLI").toBe(2);
    await host.close();
  });

  it("isolates concurrent workspaces and resumes the exact Agent/workspace session", async () => {
    const host = await openHost(bench, [ada, bob]);
    await host.updateProject({ maxParallelRuns: 2, checks: [] });
    const base = git(bench.repo, "rev-parse", "HEAD").trim();
    const tasks = await Promise.all([
      host.createTask({ title: "First parallel task", areaId: "core" }),
      host.createTask({ title: "Second parallel task", areaId: "core" }),
    ]);
    const runs = await Promise.all(
      tasks.map((task, index) =>
        host.dispatch(task.id, { kind: "agent", id: index ? "bob" : "ada" }),
      ),
    );
    await waitFor(async () => (await host.reviews()).length === 2);
    const workspaces = await host.workspaces();
    expect(new Set(runs.map((run) => run.workspaceId)).size).toBe(2);
    for (const run of runs) {
      const workspace = workspaces.find((value) => value.id === run.workspaceId)!;
      expect(workspace.baseCommit).toBe(base);
      expect(git(workspace.path, "branch", "--show-current").trim()).toBe(workspace.branch);
    }
    expect(readInvocations(bench.log)).toHaveLength(2);
    expect(readInvocations(bench.log).every((call) => !call.argv.includes("resume"))).toBe(true);
    const thirdTask = await host.createTask({ title: "Ada on another work line", areaId: "core" });
    const third = await host.dispatch(thirdTask.id, { kind: "agent", id: "ada" });
    await waitFor(async () => (await runOf(host, third.id))?.outcome === "done");
    expect(third.workspaceId).not.toBe(runs[0]!.workspaceId);
    expect(readInvocations(bench.log).at(-1)!.argv).not.toContain("resume");
    const stableWorkspaceIds = (await host.workspaces()).map((workspace) => workspace.id).sort();
    await host.reject(runs[0]!.id, "Continue the first work line");
    await waitFor(
      async () =>
        (await host.runs()).length === 4 &&
        (await host.reviews()).filter((review) => review.decision === "pending").length === 3,
    );
    const continued = (await host.runs()).find(
      (run) => run.id !== third.id && !runs.some((old) => old.id === run.id),
    )!;
    expect(continued.workspaceId).toBe(runs[0]!.workspaceId);
    expect(readInvocations(bench.log).at(-1)!.argv).toContain("resume");
    expect((await host.workspaces()).map((workspace) => workspace.id).sort()).toEqual(
      stableWorkspaceIds,
    );
  });
});
