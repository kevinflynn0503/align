import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  cloneRepo,
  commitAll,
  initRepo,
  mergeBranch,
  removeWorktree,
  remoteUrl,
  worktreeUsage,
} from "./workspace/git.js";

import { reviewCheckout } from "./workspace/workspace.fixture.js";

/*
 * The three merge strategies are judged by what the base branch's history
 * looks like afterwards (32 §9): a fast-forward adds no commit of its own, a
 * merge always does, a squash lands one commit carrying the task's title.
 */

let box: string;
let root: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const log = (cwd: string) => git(cwd, "log", "--format=%s").split("\n");

/** A branch that changes `file`, committed off the current HEAD. */
function branchWith(name: string, file: string, body: string): void {
  git(root, "checkout", "-q", "-b", name);
  writeFileSync(join(root, file), body);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", `work on ${file}`);
  git(root, "checkout", "-q", "main");
}

beforeEach(async () => {
  box = mkdtempSync(join(tmpdir(), "align-git-"));
  root = join(box, "repo");
  await initRepo(root);
  writeFileSync(join(root, "README.md"), "base\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base");
});

afterEach(() => rmSync(box, { recursive: true, force: true }));

describe("mergeBranch", () => {
  it("fast-forwards without a merge commit and refuses a non-fast-forward instead of changing strategy", async () => {
    branchWith("agent/a", "a.txt", "a\n");
    expect(await mergeBranch(root, "agent/a", "ff", { baseBranch: "main" })).toMatchObject({
      ok: true,
      commit: git(root, "rev-parse", "HEAD"),
    });
    expect(log(root)).toEqual(["work on a.txt", "base", "Initial commit"]);

    // main moves on, so the next branch can no longer fast-forward
    branchWith("agent/b", "b.txt", "b\n");
    writeFileSync(join(root, "main.txt"), "moved\n");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "main moved");

    const result = await mergeBranch(root, "agent/b", "ff", { baseBranch: "main" });
    expect(result).toMatchObject({ ok: false });
    expect(log(root)[0]).toBe("main moved");
  });

  it("writes a merge commit for merge and a single titled commit for squash", async () => {
    branchWith("agent/a", "a.txt", "a\n");
    await mergeBranch(root, "agent/a", "merge", { baseBranch: "main" });
    expect(log(root)[0]).toBe("Merge branch 'agent/a'");

    branchWith("agent/b", "b.txt", "b\n");
    await mergeBranch(root, "agent/b", "squash", { baseBranch: "main", title: "补齐验证码" });
    expect(log(root)[0]).toBe("补齐验证码 (agent/b)");
    // squash keeps the branch's own commit out of the base history
    expect(log(root)).not.toContain("work on b.txt");
  });

  it.each(["merge", "squash"] as const)(
    "reports conflicts and restores Git state for %s",
    async (strategy) => {
      branchWith("agent/a", "README.md", "theirs\n");
      writeFileSync(join(root, "README.md"), "ours\n");
      git(root, "add", "-A");
      git(root, "commit", "-q", "-m", "ours");

      writeFileSync(join(root, "personal.txt"), "keep this untracked work");
      const before = git(root, "status", "--porcelain");
      const result = await mergeBranch(root, "agent/a", strategy, { baseBranch: "main" });
      expect(result).toMatchObject({ ok: false, conflicts: ["README.md"] });
      expect(log(root)[0]).toBe("ours");
      expect(git(root, "status", "--porcelain")).toBe(before);
    },
  );
});

describe("repositories on disk", () => {
  it("clones a local repository and reads its origin back", async () => {
    const bare = join(box, "origin.git");
    mkdirSync(bare);
    git(box, "clone", "--bare", root, bare);

    const target = await cloneRepo(bare, join(box, "checkouts"));
    expect(target).toBe(join(box, "checkouts", "origin"));
    expect(await remoteUrl(target)).toBe(bare);
    expect(await remoteUrl(root)).toBeNull();
  });

  it("measures every agent worktree and notices the dirty one", async () => {
    const clean = await reviewCheckout(root, "clean");
    const dirty = await reviewCheckout(root, "dirty");
    writeFileSync(join(clean.path, "done.txt"), "x".repeat(2048));
    await commitAll(clean.path, "work");
    writeFileSync(join(dirty.path, "wip.txt"), "unsaved\n");

    const usage = await worktreeUsage(root);
    expect(usage.map((w) => w.dirty).sort()).toEqual([false, true]);
    expect(usage.find((w) => w.path === dirty.path)?.dirty).toBe(true);
    expect(usage.every((w) => w.bytes > 0)).toBe(true);
  });
});

it("preserves both checkouts when checkout or commit fails and never cleans unmerged work", async () => {
  const candidate = await reviewCheckout(root, "safe");
  writeFileSync(join(candidate.path, "change.txt"), "candidate");
  await commitAll(candidate.path, "candidate");
  const before = git(root, "rev-parse", "HEAD");
  await expect(
    mergeBranch(root, candidate.branch, "merge", { baseBranch: "absent" }),
  ).rejects.toThrow();
  expect(git(root, "rev-parse", "HEAD")).toBe(before);
  expect(git(root, "branch", "--show-current")).toBe("main");
  await expect(removeWorktree(root, { id: "workspace-safe", ...candidate })).rejects.toThrow(
    "unmerged",
  );
  expect(git(candidate.path, "rev-parse", "HEAD")).not.toBe(before);
  writeFileSync(join(root, "uncommitted.txt"), "keep me");
  writeFileSync(join(root, ".git", "index.lock"), "test-owned lock");
  await expect(commitAll(root, "must fail")).rejects.toThrow();
  expect(git(root, "rev-parse", "HEAD")).toBe(before);
});
