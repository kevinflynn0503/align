import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { RunStore } from "../../work/run-store.js";
import { readExecutionInputReceipt } from "./eligibility.js";
import { type Bench, makeBench, openHost, runDirFor, taskStatus, waitFor } from "./host.fixture.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

it("explains changed inputs without mutating a run, accepts old receipts and distinguishes missing or damaged evidence", async () => {
  const host = await openHost(bench);
  const task = await host.createTask({ title: "核对执行输入", areaId: "core", goal: "原目标" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  const project = (await host.project())!;
  // Read the persisted run identities without opening a second database writer.
  const store = new RunStore(bench.repo, bench.stateDir);
  for (const current of await host.runs()) store.runs.set(current.id, current);
  const deps = {
    store,
    project: () => project,
    readProject: async () => (await host.project())!,
    tasks: () => host.tasks(),
    areas: () => host.areas(),
    context: {
      readContext: async (paths: readonly string[]) =>
        Promise.all(
          paths.map(async (path) => ({ path, content: await host.readFile(path, bench.repo) })),
        ),
      missing: async () => [],
    },
  };
  const path = join(runDirFor(bench, run.id), "execution-input.json");
  const before = await readFile(path, "utf8");
  const first = await readExecutionInputReceipt(deps, run.id);
  expect(first.status).toBe("current");
  expect(first.components).toEqual(first.recordedComponents);
  await host.updateTask(task.id, { goal: "修订目标" });
  const changedWork = await readExecutionInputReceipt(deps, run.id);
  expect(changedWork.status).toBe("stale");
  expect(changedWork.components?.workRevision).not.toBe(first.components?.workRevision);
  expect(changedWork.components?.checksRevision).toBe(first.components?.checksRevision);
  await host.updateTask(task.id, { goal: "原目标" });
  await host.updateProject({ checks: ["node --version"] });
  const changedChecks = await readExecutionInputReceipt(deps, run.id);
  expect(changedChecks.components?.workRevision).toBe(first.components?.workRevision);
  expect(changedChecks.components?.checksRevision).not.toBe(first.components?.checksRevision);
  expect(await readFile(path, "utf8")).toBe(before);
  expect((await host.reviews())[0]?.decision).toBe("pending");
  await host.updateProject({ checks: project.checks });
  await writeFile(path, JSON.stringify({ version: 1, basis: first.recordedBasis }));
  expect(await readExecutionInputReceipt(deps, run.id)).toMatchObject({
    status: "current",
    recordedComponents: null,
  });
  await host.merge(run.id);
  expect((await host.reviews())[0]?.decision).toBe("merged");
  await writeFile(path, "{broken");
  expect(await readExecutionInputReceipt(deps, run.id)).toMatchObject({
    status: "unavailable",
    stale: null,
  });
  await rm(path);
  expect(await readExecutionInputReceipt(deps, run.id)).toMatchObject({
    status: "unrecorded",
    stale: null,
  });
  expect(await readExecutionInputReceipt(deps, "missing")).toMatchObject({
    status: "unavailable",
    reason: "missing_run",
  });
});
