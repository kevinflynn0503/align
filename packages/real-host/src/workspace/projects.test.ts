import type { Task, Workspace } from "@align/contracts";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { initRepo, inspectCheckout, restoreWorktree } from "./git.js";
import { reviewCheckout } from "./workspace.fixture.js";

import { cleanWorkspaces, workspaceUsage } from "./projects.js";

/*
 * Recents are judged by what comes back out of the state directory; cleanup
 * by which checkouts are still on disk afterwards (32 §9). A dirty worktree
 * survives whatever its task says.
 */

let box: string;
let stateDir: string;
let root: string;

const task = (id: string, status: Task["status"]): Task => ({
  id,
  title: id,
  areaId: "root",
  parentId: null,
  status,
  assignee: null,
  acceptance: "",
  createdAt: "",
  updatedAt: "",
});

const workspace = (id: string, path: string, branch: string, taskId: string): Workspace => ({
  id,
  kind: "worktree",
  path,
  branch,
  baseCommit: "",
  dirty: false,
  taskId,
});

beforeEach(async () => {
  box = mkdtempSync(join(tmpdir(), "align-projects-"));
  stateDir = join(box, "state");
  root = join(box, "repo");
  await initRepo(root);
  writeFileSync(join(root, "README.md"), "base\n");
  execFileSync("git", ["add", "-A"], { cwd: root });
  execFileSync("git", ["commit", "-q", "-m", "base"], { cwd: root });
});

afterEach(() => rmSync(box, { recursive: true, force: true }));

describe("workspace usage and cleanup", () => {
  it("removes the done, clean checkout and keeps the dirty and the running one", async () => {
    const done = await reviewCheckout(root, "done");
    const dirty = await reviewCheckout(root, "dirty");
    const busy = await reviewCheckout(root, "busy");
    writeFileSync(join(dirty.path, "wip.txt"), "unsaved\n");
    const workspaces = [
      workspace("w-done", done.path, done.branch, "t-done"),
      workspace("w-dirty", dirty.path, dirty.branch, "t-dirty"),
      workspace("w-busy", busy.path, busy.branch, "t-busy"),
    ];
    const scope = {
      repoRoot: root,
      runsDir: join(stateDir, "runs"),
      workspaces,
      tasks: [task("t-done", "done"), task("t-dirty", "done"), task("t-busy", "running")],
    };

    const before = await workspaceUsage(scope);
    expect(before.worktrees.map((w) => w.taskId).sort()).toEqual(["t-busy", "t-dirty", "t-done"]);
    expect(before.worktrees.find((w) => w.taskId === "t-dirty")?.dirty).toBe(true);

    const forgotten: string[] = [];
    const result = await cleanWorkspaces({ ...scope, forget: (id) => forgotten.push(id) });
    expect(result.removed).toEqual([done.path]);
    expect(forgotten).toEqual(["w-done"]);

    const after = await workspaceUsage({
      ...scope,
      workspaces: workspaces.filter((w) => !forgotten.includes(w.id)),
    });
    expect(after.worktrees.map((w) => w.taskId).sort()).toEqual(["t-busy", "t-dirty"]);
  });
  it("keeps active previews, unmerged and unowned worktrees, without pruning Run history", async () => {
    const preview = await reviewCheckout(root, "preview");
    const candidate = await reviewCheckout(root, "candidate");
    const manual = await reviewCheckout(root, "manual");
    writeFileSync(join(candidate.path, "candidate.txt"), "not delivered\n");
    execFileSync("git", ["add", "."], { cwd: candidate.path });
    execFileSync("git", ["commit", "-qm", "candidate"], { cwd: candidate.path });
    const runsDir = join(stateDir, "runs");
    mkdirSync(join(runsDir, "old-run"), { recursive: true });
    const history = join(runsDir, "old-run", "stdout.log");
    writeFileSync(history, "kept execution history");
    const scope = {
      repoRoot: root,
      runsDir,
      workspaces: [
        workspace("p", preview.path, preview.branch, "p"),
        workspace("c", candidate.path, candidate.branch, "c"),
      ],
      tasks: [task("p", "done"), task("c", "done")],
    };
    const kept = await cleanWorkspaces({
      ...scope,
      isPreviewLeased: (path) => path === preview.path,
    });
    expect(kept.removed).toEqual([]);
    expect(kept.retained.map((entry) => entry.path).sort()).toEqual(
      [preview.path, candidate.path, manual.path].sort(),
    );
    const released = await cleanWorkspaces(scope);
    expect(released.removed).toEqual([preview.path]);
    expect(readFileSync(history, "utf8")).toBe("kept execution history");
    expect(readFileSync(join(candidate.path, "candidate.txt"), "utf8")).toBe("not delivered\n");
  });

  it("recovers only the inspected branch commit and preserves a missing checkout's staged contents", async () => {
    const staged = await reviewCheckout(root, "staged");
    writeFileSync(join(staged.path, "valuable.txt"), "staged work\n");
    execFileSync("git", ["add", "."], { cwd: staged.path });
    rmSync(staged.path, { recursive: true });
    const stagedRecord = workspace("w-staged", staged.path, staged.branch, "staged");
    const inspection = await inspectCheckout(root, staged.path, staged.branch);
    expect(inspection).toMatchObject({ exists: false, recoverable: false });
    await expect(restoreWorktree(root, stagedRecord, staged.base)).rejects.toThrow();
    const [one, two] = await Promise.all([
      reviewCheckout(root, "one"),
      reviewCheckout(root, "two"),
    ]);
    expect(one.path).not.toBe(two.path);
    expect(one.base).toBe(two.base);
    for (const checkout of [one, two])
      expect(await inspectCheckout(root, checkout.path, checkout.branch)).toMatchObject({
        exists: true,
        registered: true,
        commit: one.base,
        branch: checkout.branch,
        dirty: false,
      });
    await expect(reviewCheckout(root, "one")).rejects.toThrow();
    expect(readFileSync(join(one.path, "README.md"), "utf8")).toBe("base\n");
    expect(
      execFileSync(
        "git",
        ["--git-dir", join(root, ".git/worktrees/staged"), "show", ":valuable.txt"],
        { encoding: "utf8" },
      ),
    ).toBe("staged work\n");
    const lost = await reviewCheckout(root, "lost");
    writeFileSync(join(lost.path, "README.md"), "committed candidate\n");
    execFileSync("git", ["add", "."], { cwd: lost.path });
    execFileSync("git", ["commit", "-qm", "candidate"], { cwd: lost.path });
    const commit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: lost.path,
      encoding: "utf8",
    }).trim();
    rmSync(lost.path, { recursive: true });
    const record = workspace("w-lost", lost.path, lost.branch, "lost");
    expect(await inspectCheckout(root, lost.path, lost.branch)).toMatchObject({
      exists: false,
      recoverable: true,
      commit,
    });
    await expect(restoreWorktree(root, record, lost.base)).rejects.toThrow();
    expect(existsSync(lost.path)).toBe(false);
    await restoreWorktree(root, record, commit);
    expect(readFileSync(join(lost.path, "README.md"), "utf8")).toBe("committed candidate\n");
    expect(await inspectCheckout(root, lost.path, lost.branch)).toMatchObject({
      exists: true,
      registered: true,
      commit,
      dirty: false,
    });
  });

  it("reports a removed directory separately when its branch could not be safely deleted", async () => {
    const checkout = await reviewCheckout(root, "partial");
    const record = workspace("w-partial", checkout.path, checkout.branch, "partial");
    const branchLock = join(root, ".git/refs/heads/main.lock");
    writeFileSync(branchLock, "owned by another operation");
    const forgotten: string[] = [];
    const result = await cleanWorkspaces({
      repoRoot: root,
      runsDir: join(stateDir, "runs"),
      workspaces: [record],
      tasks: [task("partial", "done")],
      forget: (id) => forgotten.push(id),
    });
    expect(result.removed).toEqual([checkout.path]);
    expect(result.warnings).toHaveLength(1);
    expect(result.retained).toEqual([]);
    expect(forgotten).toEqual([]);
    expect(existsSync(checkout.path)).toBe(false);
    expect(await inspectCheckout(root, checkout.path, checkout.branch)).toMatchObject({
      exists: false,
      recoverable: true,
      commit: checkout.base,
    });
    unlinkSync(branchLock);
    await restoreWorktree(root, record, checkout.base);
    expect(readFileSync(join(checkout.path, "README.md"), "utf8")).toBe("base\n");
  });
});
