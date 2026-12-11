import type { PreviewOpenInput } from "@align/contracts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  type Bench,
  git,
  makeBench,
  openHost,
  waitFor,
  taskStatus,
} from "../coordination/engine/host.fixture.js";
import { PreviewHost } from "../preview/host.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench({ "page.html": "<!doctype html><button>Actual candidate</button>" });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await bench.dispose();
});

const barrier = () => {
  let release!: () => void;
  const promise = new Promise<void>((done) => {
    release = done;
  });
  return { promise, release };
};

async function candidate(integrated = true) {
  const host = await openHost(bench);
  const file = join(bench.repo, ".work/context.yaml");
  const context = parse(readFileSync(file, "utf8"));
  context.items = [
    ...(context.items ?? []),
    {
      id: "page",
      title: "Page",
      kind: "document",
      state: "reference",
      owner: "core",
      path: "page.html",
    },
  ];
  writeFileSync(file, stringify(context));
  const task = await host.createTask({ title: "Preview cleanup", areaId: "core" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  const workspace = (await host.workspaces())[0]!;
  if (integrated) {
    git(bench.repo, "merge", "--ff-only", workspace.branch!);
    await host.recheckReview(run.id, bench.repo);
    await host.updateTask(task.id, { workState: "done" }, bench.repo);
  }
  const input: PreviewOpenInput = {
    resourceId: "page",
    source: { kind: "review", runId: run.id, workId: task.id },
  };
  return { host, workspace, input, run, task };
}

it("keeps a pending preview's real checkout until its close receipt, without changing work or Run history", async () => {
  const { host, workspace, input, task } = await candidate();
  const held = barrier(),
    entered = barrier();
  const original = PreviewHost.prototype.openReserved;
  vi.spyOn(PreviewHost.prototype, "openReserved").mockImplementationOnce(async function (
    this: PreviewHost,
    ...args
  ) {
    entered.release();
    await held.promise;
    return original.apply(this, args);
  });
  const opening = host.openPreview(input, bench.repo);
  await entered.promise;
  const history = await host.taskTimeline(task.id);
  const protectedResult = await host.cleanWorkspaces(bench.repo);
  expect(protectedResult.removed).toEqual([]);
  expect(protectedResult.retained).toContainEqual({ path: workspace.path, reason: "preview" });
  expect(existsSync(join(workspace.path, "page.html"))).toBe(true);
  held.release();
  const preview = await opening;
  expect(await (await fetch(preview.url)).text()).toContain("Actual candidate");
  await host.closePreview(preview.id, bench.repo);
  const removed = await host.cleanWorkspaces(bench.repo);
  expect(removed.removed).toEqual([workspace.path]);
  expect(await host.taskTimeline(task.id)).toEqual(history);
  expect(await taskStatus(host, task.id)).toBe("done");
});

it("rejects new previews through the complete cleanup boundary and releases a failed open", async () => {
  const { host, input, workspace } = await candidate();
  await expect(host.openPreview({ ...input, resourceId: "missing" }, bench.repo)).rejects.toThrow();
  const held = barrier(),
    entered = barrier();
  const original = PreviewHost.prototype.withCleanupGuard;
  vi.spyOn(PreviewHost.prototype, "withCleanupGuard").mockImplementationOnce(function (
    this: PreviewHost,
    action,
  ) {
    return original.call(this, async (isLeased) => {
      entered.release();
      await held.promise;
      return action(isLeased);
    });
  });
  const cleaning = host.cleanWorkspaces(bench.repo);
  await entered.promise;
  await expect(host.openPreview(input, bench.repo)).rejects.toThrow(/preview_cleanup_in_progress/);
  expect(existsSync(workspace.path)).toBe(true);
  held.release();
  expect((await cleaning).removed).toEqual([workspace.path]);
  expect(existsSync(workspace.path)).toBe(false);
});

it("merges verified code while keeping the checkout a preview is still using", async () => {
  const { host, input, workspace, run } = await candidate(false);
  const preview = await host.openPreview(input, bench.repo);
  const merged = await host.merge(run.id, bench.repo);
  expect(merged.decision).toBe("merged");
  expect(merged.cleanupError).toBeTruthy();
  expect(existsSync(workspace.path)).toBe(true);
  await host.closePreview(preview.id, bench.repo);
  expect((await host.cleanWorkspaces(bench.repo)).removed).toEqual([workspace.path]);
  expect((await host.reviews()).find((r) => r.runId === run.id)?.decision).toBe("merged");
});
