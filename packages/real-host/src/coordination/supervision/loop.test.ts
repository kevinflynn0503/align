import type { AgentInput, Task } from "@align/contracts";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Bench, core, git, makeBench, openHost, waitFor } from "../engine/host.fixture.js";
import { freshRun } from "../engine/recover.js";
import { RunStore } from "../../work/run-store.js";
import { RpcClient } from "../../platform/rpc/client.js";
import { RpcServer } from "../../platform/rpc/server.js";
import { RealHost } from "../../platform/real-host.js";
import { SupervisionLoop } from "./loop.js";

/*
 * The front desk hears about a child's stop point without the person relaying
 * it (36 §4, §7): a worker finishes → the supervisor gets a supervision turn
 * whose opening line is the Host's [supervision] system message, on a Run the
 * conversation view can fold. A person's edit to the shared understanding
 * arrives the same way.
 */

const worker: AgentInput = {
  id: "cc",
  name: "CC",
  provider: "claude-code",
  model: "",
  instructions: "",
  isolation: "worktree",
};

const front: AgentInput = { ...worker, id: "front", name: "Front" };
/** A front desk whose turns write nothing (the fake daemon's canned codex). */
const quietFront: AgentInput = { ...front, provider: "codex" };

let bench: Bench;

async function supervisionSettled(host: RealHost, taskId: string) {
  const runs = (await host.runs()).filter((run) => run.purpose === "supervision");
  return (
    runs.length > 0 &&
    runs.every((run) => run.outcome === "done") &&
    (await host.supervisionSnapshot(taskId, bench.repo)).pendingUpdate === null
  );
}

beforeEach(() => {
  bench = makeBench();
  process.env.ALIGN_SUPERVISE_COALESCE_MS = "50";
});

afterEach(async () => {
  delete process.env.ALIGN_SUPERVISE_COALESCE_MS;
  delete process.env.ALIGN_FAKE_DAEMON_CANNED;
  delete process.env.ALIGN_SUPERVISE;
  await bench.dispose();
});

describe("supervision loop", () => {
  async function bareLoop(now: () => number = Date.now) {
    const store = new RunStore(bench.repo, bench.stateDir);
    await store.load();
    const wake = vi.fn(async () => {});
    const loop = new SupervisionLoop({
      store,
      supervisorId: () => "front",
      agents: async () => [],
      language: () => "zh",
      wake,
      tasks: async () => [],
      coalesceMs: 0,
      now,
    });
    const child = (taskId: string) => {
      const run = freshRun(
        { taskId, agentId: "worker", workspaceId: "w" },
        { model: "", effort: "" },
      );
      store.runs.set(run.id, run);
      return run;
    };
    return { store, wake, loop, child };
  }

  it("does not wake the supervisor when the person stops a run", async () => {
    const { store, wake, loop, child } = await bareLoop();
    loop.start();
    store.push(child("t").id, { kind: "status", at: new Date().toISOString(), outcome: "stopped" });
    await new Promise((r) => setTimeout(r, 50));
    expect(wake).not.toHaveBeenCalled();
    await loop.stop();
  });

  it("holds wakes while the supervisor's own turns keep failing", async () => {
    let clock = Date.parse("2026-12-10T12:00:00Z");
    const { store, wake, loop, child } = await bareLoop(() => clock);
    for (const minute of [0, 1]) {
      const at = new Date(clock - (2 - minute) * 1000).toISOString();
      const failed = {
        ...freshRun({ taskId: "", agentId: "front", workspaceId: "w" }, { model: "", effort: "" }),
        purpose: "supervision" as const,
        outcome: "failed" as const,
        startedAt: at,
        endedAt: at,
      };
      store.runs.set(failed.id, failed);
    }
    loop.start();
    store.push(child("t").id, { kind: "status", at: new Date().toISOString(), outcome: "failed" });
    await new Promise((r) => setTimeout(r, 100));
    expect(wake).not.toHaveBeenCalled();
    await loop.stop();
  });

  it("drains an in-flight task read on stop and does not wake the supervisor afterwards", async () => {
    const store = new RunStore(bench.repo, bench.stateDir);
    await store.load();
    const reading = Promise.withResolvers<readonly Task[]>();
    const entered = Promise.withResolvers<void>();
    const wake = vi.fn(async () => {});
    const loop = new SupervisionLoop({
      store,
      supervisorId: () => "front",
      agents: async () => [],
      language: () => "zh",
      wake,
      tasks: () => {
        entered.resolve();
        return reading.promise;
      },
      coalesceMs: 0,
    });
    const run = freshRun(
      { taskId: "task", agentId: "worker", workspaceId: "workspace" },
      { model: "", effort: "" },
    );
    store.runs.set(run.id, run);
    loop.start();
    store.push(run.id, { kind: "status", at: new Date().toISOString(), outcome: "done" });
    await entered.promise;
    let stopped = false;
    const closing = loop.stop().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);
    reading.resolve([]);
    await closing;
    expect(wake).not.toHaveBeenCalled();
    store.close();
  });

  it("wakes the front desk when a child task stops, on a supervision Run", async () => {
    const host = await openHost(bench, [worker, front]);
    await host.updateProject({ coordinatorId: "front" });
    await host.saveArea(core({ owner: { kind: "agent", id: "cc" } }));
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    const child = await host.dispatch(task.id);
    await waitFor(
      async () => (await host.runs()).find((r) => r.id === child.id)?.outcome === "done",
    );

    await waitFor(async () => {
      const readback = await host.supervisionSnapshot(task.id, bench.repo);
      return readback.snapshot.state === "review" && readback.pendingUpdate === null;
    });
    await waitFor(() => supervisionSettled(host, task.id));
    const messages = [];
    for (const run of (await host.runs()).filter((item) => item.purpose === "supervision"))
      for await (const event of host.runStream(run.id))
        if (event.kind === "message" && event.role === "system") messages.push(event.text);
    expect(messages.some((text) => text.includes("【监督读回】") && text.includes(task.id))).toBe(
      true,
    );
    expect(messages.some((text) => text.includes("等待检查或审查"))).toBe(true);
    await host.close();
  });

  it("rereads missed facts, deduplicates unchanged wakes and locates a changed direction", async () => {
    const host = await openHost(bench, [worker, front]);
    await host.updateProject({ coordinatorId: "front" });
    await host.saveArea(core({ owner: { kind: "agent", id: "cc" } }));
    const task = await host.createTask({ title: "监督输入", areaId: "core", goal: "第一方向" });
    const child = await host.dispatch(task.id);
    await waitFor(
      async () => (await host.runs()).find((run) => run.id === child.id)?.outcome === "done",
    );
    await waitFor(async () => {
      const readback = await host.supervisionSnapshot(task.id, bench.repo);
      return readback.snapshot.state === "review" && readback.pendingUpdate === null;
    });
    const baseline = (await host.runs()).filter((run) => run.purpose === "supervision").length;
    const first = await host.supervisionSnapshot(task.id, bench.repo);
    const repeated = await host.supervisionSnapshot(task.id, bench.repo);
    expect(repeated.snapshot.digest).toBe(first.snapshot.digest);
    expect(first.snapshot).toMatchObject({
      state: "review",
      progressPercent: null,
      executionInput: { status: "current" },
      handoff: { branch: expect.any(String), candidateCommit: expect.any(String) },
    });
    await host.updateTask(task.id, { ownerLabel: "仍由原执行者负责" });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await host.runs()).filter((run) => run.purpose === "supervision")).toHaveLength(
      baseline,
    );
    await host.updateTask(task.id, { goal: "第二方向" });
    await waitFor(async () => {
      const readback = await host.supervisionSnapshot(task.id, bench.repo);
      return readback.snapshot.state === "stale" && readback.pendingUpdate === null;
    });
    const changed = await host.supervisionSnapshot(task.id, bench.repo);
    expect(changed.snapshot.state).toBe("stale");
    expect(changed.snapshot.executionInput.workRevision).not.toBe(
      changed.snapshot.executionInput.recordedWorkRevision,
    );
    await waitFor(() => supervisionSettled(host, task.id));
    const messages = [];
    for (const run of (await host.runs()).filter((item) => item.purpose === "supervision"))
      for await (const event of host.runStream(run.id))
        if (event.kind === "message" && event.role === "system") messages.push(event.text);
    expect(
      messages.some((text) => text.includes("执行输入：stale") && text.includes("work:")),
    ).toBe(true);
  });

  it("tells the front desk when the person rewrites the shared understanding", async () => {
    const host = await openHost(bench, [front]);
    await host.updateProject({ coordinatorId: "front" });
    const before = await host.understanding(null);
    expect(before.goal.text).toBe("");

    const after = await host.updateUnderstanding(null, "goal", "先把登录做完，不做支付。", "human");
    expect(after.goal).toMatchObject({ text: "先把登录做完，不做支付。", source: "human" });
    expect(await host.readFile(".work/understanding/project.md")).toContain("## 目标");

    await waitFor(async () =>
      (await host.runs()).some((r) => r.agentId === "front" && r.purpose === "supervision"),
    );
    const sup = (await host.runs()).find((r) => r.agentId === "front")!;
    const events = [];
    for await (const e of host.runStream(sup.id)) events.push(e);
    const opening = events.find((e) => e.kind === "message") as { text: string };
    expect(opening.text).toContain("【对齐】");
    expect(opening.text).toContain("不做支付");
    await host.close();
  });

  it("keeps a merged candidate current across normal target progress and flags a reset", async () => {
    process.env.ALIGN_FAKE_DAEMON_CANNED = "codex";
    const host = await openHost(bench, [worker, quietFront]);
    await host.updateProject({ coordinatorId: "front" });
    await host.saveArea(core({ owner: { kind: "agent", id: "cc" } }));
    const task = await host.createTask({ title: "合入目标", areaId: "core" });
    const run = await host.dispatch(task.id);
    await waitFor(
      async () => (await host.runs()).find((item) => item.id === run.id)?.outcome === "done",
    );
    const pending = await host.supervisionSnapshot(task.id, bench.repo);
    expect(pending.snapshot.candidateTarget).toMatchObject({ relation: "equal", stale: false });
    await waitFor(() => supervisionSettled(host, task.id));
    const mergedReview = await host.merge(run.id);
    expect((await host.tasks()).find((item) => item.id === task.id)?.status).toBe("done");
    await waitFor(async () => {
      const readback = await host.supervisionSnapshot(task.id, bench.repo);
      return (
        readback.snapshot.candidateTarget?.relation === "contains" &&
        readback.snapshot.candidateTarget.stale === false &&
        readback.pendingUpdate === null
      );
    });
    const merged = await host.supervisionSnapshot(task.id, bench.repo);
    const supervisionRuns = (await host.runs()).filter(
      (item) => item.purpose === "supervision",
    ).length;
    git(bench.repo, "commit", "--allow-empty", "-q", "-m", "normal target progress");
    const advanced = await host.supervisionSnapshot(task.id, bench.repo);
    expect(advanced.snapshot).toMatchObject({
      state: "done",
      candidateRevision: merged.snapshot.candidateRevision,
      candidateTarget: { relation: "contains", stale: false },
    });
    expect(advanced.snapshot.digest).toBe(merged.snapshot.digest);
    expect(advanced.pendingUpdate).toBeNull();
    expect((await host.runs()).filter((item) => item.purpose === "supervision")).toHaveLength(
      supervisionRuns,
    );
    git(bench.repo, "update-ref", "refs/heads/main", mergedReview.version!.targetCommit);
    const reset = await host.supervisionSnapshot(task.id, bench.repo);
    expect(reset.snapshot).toMatchObject({
      state: "stale",
      candidateTarget: {
        relation: "contains",
        recordedCommit: mergedReview.mergedCommit,
        stale: true,
      },
    });
    // The reset is reported as a candidate change; the background loop may already have picked
    // it up (one more supervision run) by the time this reads it — both mean it was noticed.
    const noticed =
      reset.pendingUpdate?.changes.some((change) => change.kind === "candidate") ||
      (await host.runs()).filter((item) => item.purpose === "supervision").length > supervisionRuns;
    expect(noticed).toBe(true);
  });

  it("carries the same evidence snapshot across the public RPC boundary", async () => {
    const host = await openHost(bench, [worker]);
    const task = await host.createTask({ title: "RPC 监督", areaId: "core" });
    const socket = join(bench.dir, "supervision.sock");
    const server = new RpcServer(() => host, { socketPath: socket, token: "test" });
    await server.listen();
    const client = await RpcClient.connect(socket, "test");
    try {
      const direct = await host.supervisionSnapshot(task.id, bench.repo);
      const remote = await client.supervisionSnapshot(task.id, bench.repo);
      expect(remote.snapshot).toMatchObject({
        workId: task.id,
        state: "not_started",
        digest: direct.snapshot.digest,
        progressPercent: null,
        recordedCostUsd: null,
      });
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("baselines old file-managed work, then reports one later status change without a Run", async () => {
    process.env.ALIGN_SUPERVISE = "0";
    const initial = await openHost(bench, [worker, front]);
    await initial.updateProject({ coordinatorId: "front" });
    const task = await initial.createTask({
      title: "外部文件任务",
      areaId: "core",
      workState: "done",
    });
    await initial.close();
    delete process.env.ALIGN_SUPERVISE;
    const reopened = new RealHost({
      stateDir: bench.stateDir,
      mcpShimPath: join(bench.dir, "shim", "mcp-stdio.js"),
    });
    bench.hosts.push(reopened);
    await reopened.openProject(bench.repo);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await reopened.runs()).filter((run) => run.purpose === "supervision")).toHaveLength(0);
    await reopened.updateTask(task.id, { workState: "blocked" });
    await waitFor(
      async () =>
        (await reopened.runs()).filter((run) => run.purpose === "supervision").length === 1,
    );
    const snapshot = await reopened.supervisionSnapshot(task.id, bench.repo);
    expect(snapshot.snapshot).toMatchObject({ latestRun: null, workStatus: "blocked" });
    await reopened.updateTask(task.id, { workState: "blocked" });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await reopened.runs()).filter((run) => run.purpose === "supervision")).toHaveLength(1);
  });
});
