import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { parse, stringify } from "yaml";

import { lastInvocation, readInvocations } from "../../fake-clis.fixture.js";
import { RunStore } from "../../work/run-store.js";
import {
  type Bench,
  ada,
  makeBench,
  openHost,
  runOf,
  taskStatus,
  waitFor,
} from "./host.fixture.js";

/**
 * Host restart under a live Run (docs/product/32 §4.5, §11.4): the Run is
 * `interrupted`, its task stays `running`, and `resumeRun` continues on the
 * same workspace and provider session with a new Run.
 */

let bench: Bench;

beforeEach(() => {
  bench = makeBench();
});

afterEach(() => bench.dispose());

/** Rewrite the on-disk facts to what a crash would have left: a live Run and a running task. */
async function forgeCrash(runId: string, taskId: string): Promise<void> {
  const store = new RunStore(resolve(bench.repo), bench.stateDir, { language: "zh" });
  await store.load();
  // An older stopped attempt must not reset the newer interrupted attempt's task.
  const current = store.runs.get(runId)!;
  const previous = {
    ...current,
    id: `${runId}-previous`,
    startedAt: "2020-01-01T00:00:00.000Z",
    outcome: "stopped" as const,
  };
  store.runs.set(previous.id, previous);
  store.emit("runs", [previous.id]);
  store.updateRun(runId, { outcome: "running", endedAt: null, summary: null });
  store.close();
  // The task node is `in_progress` again, as `.work/nodes.yaml` would say after a crash mid-Run.
  const nodesPath = join(bench.repo, ".work", "nodes.yaml");
  const tree = parse(readFileSync(nodesPath, "utf8")) as { nodes: { id: string; state: string }[] };
  for (const node of tree.nodes) if (node.id === taskId) node.state = "in_progress";
  writeFileSync(nodesPath, stringify(tree));
}

describe("interrupted Runs", () => {
  it("marks a Run the restart cut short as interrupted, keeps its task running and resumes it on the same session", async () => {
    const first = await openHost(bench);
    const task = await first.createTask({ title: "写文件", areaId: "core" });
    const run = await first.dispatch(task.id);
    await waitFor(async () => (await taskStatus(first, task.id)) === "review");
    const workspaceId = run.workspaceId;
    const originalWorkspace = (await first.workspaces()).find(
      (workspace) => workspace.id === workspaceId,
    )!;
    const originalReview = (await first.reviews()).find((review) => review.runId === run.id)!;
    expect(lastInvocation(bench.log, "codex")!.argv).not.toContain("resume");
    await first.close();
    await forgeCrash(run.id, task.id);

    const again = await openHost(bench);
    expect(
      (await again.workspaces()).find((workspace) => workspace.id === workspaceId),
    ).toMatchObject({
      path: originalWorkspace.path,
      branch: originalWorkspace.branch,
      baseCommit: originalWorkspace.baseCommit,
      origin: originalWorkspace.origin,
      setupPhase: originalWorkspace.setupPhase,
    });
    expect((await again.reviews()).find((review) => review.runId === run.id)?.version).toEqual(
      originalReview.version,
    );
    const interrupted = (await runOf(again, run.id))!;
    expect(interrupted.outcome).toBe("interrupted");
    expect(again.liveRuns()).toEqual([]);
    expect(await taskStatus(again, task.id)).toBe("running");
    const tail = (await again.taskTimeline(task.id)).at(-1)!;
    expect(tail.kind).toBe("status");
    expect(tail.kind === "status" && tail.summary).toBe(interrupted.summary);

    const next = await again.resumeRun(run.id);
    expect(next.id).not.toBe(run.id);
    expect(next).toMatchObject({
      taskId: task.id,
      agentId: "ada",
      workspaceId,
      outcome: "running",
    });
    await waitFor(async () => (await runOf(again, next.id))?.outcome === "done");
    expect((await runOf(again, run.id))?.outcome).toBe("interrupted");
    expect(await taskStatus(again, task.id)).toBe("review");

    const resumed = readInvocations(bench.log).at(-1)!;
    // Same Agent × workspace, so the CLI continued the thread the first Run left behind.
    expect(resumed.argv).toContain("resume");
    expect(resumed.argv).toContain("thread-1");
    expect(resumed.prompt).toContain("align task get");
    expect(resumed.prompt).toContain("写文件");
    await expect(again.resumeRun(next.id)).rejects.toThrow();
    for (const provider of ["claude-code", "codex"] as const) {
      await again.saveAgent({
        ...ada,
        provider,
        runtime: provider === "claude-code" ? "claude" : "codex",
      });
      await again.say({ runId: next.id }, "检查配置切换");
      await waitFor(async () => (await runOf(again, next.id))?.outcome === "done");
      const call = readInvocations(bench.log).at(-1)!;
      expect(call.cli).toBe(provider === "claude-code" ? "claude" : provider);
      expect(call.argv.includes(provider === "codex" ? "resume" : "--resume")).toBe(
        provider === "codex",
      );
      if (provider === "codex") expect(call.argv).toContain("thread-1");
    }
    await again.close();
  });
});
