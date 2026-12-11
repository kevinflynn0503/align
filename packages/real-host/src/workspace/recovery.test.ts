import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  type Bench,
  git,
  makeBench,
  openHost,
  waitFor,
  taskStatus,
} from "../coordination/engine/host.fixture.js";
import { initRepo } from "./git.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

it("reconstructs a missing committed checkout without changing work or history, and rejects another project", async () => {
  let host = await openHost(bench);
  const task = await host.createTask({ title: "Recovery candidate", areaId: "core" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  const workspace = (await host.workspaces())[0]!;
  const commit = git(workspace.path, "rev-parse", "HEAD").trim();
  const output = readFileSync(join(workspace.path, "agent-output.txt"), "utf8");
  const history = await host.taskTimeline(task.id);
  await host.close();
  rmSync(workspace.path, { recursive: true });
  host = await openHost(bench);
  const missing = (await host.workspaceUsage(bench.repo)).worktrees[0]!;
  expect(missing).toMatchObject({
    workspaceId: workspace.id,
    state: "missing",
    recoverable: true,
    commit,
  });
  const other = join(bench.dir, "other");
  await initRepo(other);
  await host.openProject(other);
  await expect(host.restoreWorkspace(workspace.id, commit, bench.repo)).rejects.toThrow();
  await expect(host.cleanWorkspaces(bench.repo)).rejects.toThrow();
  expect(existsSync(workspace.path)).toBe(false);
  await host.openProject(bench.repo);
  const restored = await host.restoreWorkspace(workspace.id, commit, bench.repo);
  expect(restored).toMatchObject({ id: workspace.id, path: workspace.path, setupPhase: "pending" });
  expect(readFileSync(join(workspace.path, "agent-output.txt"), "utf8")).toBe(output);
  expect((await host.runs()).map((item) => item.id)).toEqual([run.id]);
  expect(await host.taskTimeline(task.id)).toEqual(history);
  expect(await taskStatus(host, task.id)).toBe("review");
  await host.close();
  host = await openHost(bench);
  expect((await host.workspaces())[0]?.setupPhase).toBe("pending");
});

it("retries interrupted preparation after restart and refuses a workspace that switched branches", async () => {
  let host = await openHost(bench);
  await host.updateProject({
    checks: [],
    setup: [
      "touch setup-started; while [ ! -f continue-setup ]; do sleep 0.05; done; touch setup-finished",
    ],
  });
  const task = await host.createTask({ title: "Prepare then continue", areaId: "core" });
  const first = await host.dispatch(task.id);
  const workspace = (await host.workspaces())[0]!;
  await waitFor(() => existsSync(join(workspace.path, "setup-started")));
  await host.close();
  host = await openHost(bench);
  const delivered = (await host.workspaces())[0]!;
  expect(delivered.setupPhase).toBe("pending");
  git(workspace.path, "checkout", "-qb", "human-branch");
  await expect(host.resumeRun(first.id)).rejects.toThrow();
  expect((await host.runs()).map((run) => run.id)).toEqual([first.id]);
  git(workspace.path, "checkout", delivered.branch!);
  writeFileSync(join(workspace.path, "continue-setup"), "resume");
  const continued = await host.resumeRun(first.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  expect(continued.id).not.toBe(first.id);
  expect((await host.runs()).find((run) => run.id === first.id)?.outcome).toBe("interrupted");
  expect(existsSync(join(workspace.path, "setup-finished"))).toBe(true);
  expect((await host.workspaces())[0]?.setupPhase).toBe("ready");
});
