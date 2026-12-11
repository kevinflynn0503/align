import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { RealHost } from "../../platform/real-host.js";

import { type Bench, git, makeBench, openHost, taskStatus, waitFor } from "./host.fixture.js";

/*
 * Merging a reviewed Run is where `project.mergeStrategy` shows (32 §9): what
 * the base branch's history looks like afterwards, and what happens when the
 * branch cannot land at all.
 */

let bench: Bench;

const log = () =>
  execFileSync("git", ["log", "--format=%s"], { cwd: bench.repo, encoding: "utf8" })
    .trim()
    .split("\n");

/** Dispatch one task through the fake CLI and stop at 待审查. */
async function upToReview(host: RealHost, title: string): Promise<string> {
  const task = await host.createTask({ title, areaId: "core" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  return run.id;
}

beforeEach(() => (bench = makeBench()));
afterEach(() => bench.dispose());

describe("merge strategy", () => {
  it("folds the branch into one commit titled after the task when squash is chosen", async () => {
    const host = await openHost(bench);
    await host.updateProject({ mergeStrategy: "squash" });
    const runId = await upToReview(host, "补齐输出文件");

    await host.merge(runId);

    expect(log()[0]).toContain("补齐输出文件");
    expect(log()).not.toContain("candidate");
    expect(await host.workspaces()).toEqual([]);
    await host.close();
  });

  it("reports a recheck conflict once, restores both checkouts and clears it after resolution", async () => {
    const host = await openHost(bench);
    const runId = await upToReview(host, "写文件");
    const workspace = (await host.workspaces())[0]!;
    const candidate = git(workspace.path, "rev-parse", "HEAD");
    // main claims the same file while the run was in review
    writeFileSync(join(bench.repo, "agent-output.txt"), "human wrote this first\n");
    git(bench.repo, "add", "-A");
    git(bench.repo, "commit", "-q", "-m", "human edit");

    await expect(host.merge(runId)).rejects.toThrow();
    expect((await host.inbox()).filter((item) => item.kind === "conflict")).toEqual([]);
    const review = await host.recheckReview(runId, bench.repo);
    expect(review.version).toBeUndefined();
    expect(review.checks.some((check) => check.exitCode !== 0)).toBe(true);
    await expect(host.merge(runId)).rejects.toThrow();

    const item = (await host.inbox()).find((i) => i.kind === "conflict");
    expect(item).toBeDefined();
    if (item?.kind === "conflict") expect(item.files).toEqual(["agent-output.txt"]);
    await host.recheckReview(runId, bench.repo);
    expect((await host.inbox()).filter((entry) => entry.kind === "conflict")).toEqual([item]);
    expect(log()[0]).toBe("human edit");
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: bench.repo }).toString()).toBe("");
    expect(git(workspace.path, "rev-parse", "HEAD")).toBe(candidate);
    expect(git(workspace.path, "status", "--porcelain")).toBe("");
    writeFileSync(join(workspace.path, "agent-output.txt"), "human wrote this first\n");
    const resolved = await host.recheckReview(runId, bench.repo);
    expect(resolved.version).toBeDefined();
    expect(resolved.checks.every((check) => check.exitCode === 0)).toBe(true);
    expect((await host.inbox()).filter((entry) => entry.kind === "conflict")).toEqual([]);
    await host.close();
  });
});
