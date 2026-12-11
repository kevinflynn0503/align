import { execFileSync } from "node:child_process";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { gitBranches, gitCommits, gitCommitChanges } from "./git-history.js";

let root: string;
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const commit = (subject: string) => {
  git("add", "-A");
  git("commit", "-qm", subject);
  return git("rev-parse", "HEAD");
};
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "align-history-"));
  git("init", "-q", "-b", "main");
  git("config", "user.name", "History Test");
  git("config", "user.email", "history@example.invalid");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("reads a merge's branch refs, both parents and first-parent diff without changing the checkout", async () => {
  writeFileSync(join(root, "README.md"), "base\n");
  const base = commit("base");
  git("checkout", "-qb", "agent/change");
  writeFileSync(join(root, "branch.txt"), "from the branch\n");
  const branch = commit("branch change");
  git("checkout", "-q", "main");
  writeFileSync(join(root, "main.txt"), "from main\n");
  const main = commit("main change");
  git("merge", "--no-ff", "-qm", "merge branch", "agent/change");
  const merged = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/main", main);
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  writeFileSync(join(root, "untracked.txt"), "keep me\n");
  const before = git("status", "--porcelain=v1");
  const branches = await gitBranches(root);
  expect(branches.find((b) => b.current)).toMatchObject({ name: "main", hash: merged });
  expect(branches.find((b) => b.name === "agent/change")?.hash).toBe(branch);
  expect(branches.filter((b) => b.remote)).toMatchObject([{ name: "origin/main", hash: main }]);
  expect((await gitCommits(root, 200, branch)).map((entry) => entry.hash)).toEqual([branch, base]);
  const history = await gitCommits(root);
  expect(history[0]).toMatchObject({ hash: merged, parents: [main, branch] });
  expect(history.at(-1)).toMatchObject({ hash: base, parents: [] });
  for (const entry of history)
    for (const parent of entry.parents)
      expect(history.findIndex((c) => c.hash === parent)).toBeGreaterThan(history.indexOf(entry));
  expect(await gitCommitChanges(root, merged)).toMatchObject([
    {
      path: "branch.txt",
      status: "added",
      additions: 1,
      patch: expect.stringContaining("+from the branch"),
    },
  ]);
  expect(git("status", "--porcelain=v1")).toBe(before);
  expect(git("rev-parse", "HEAD")).toBe(merged);
});

it("keeps unusual paths, renames and binary changes intact, including a root commit", async () => {
  const oldPath = "old\tname.txt";
  const newPath = ":(glob)*.txt";
  writeFileSync(join(root, oldPath), "first\nsecond\nthird\n");
  const base = commit("root");
  expect(await gitCommitChanges(root, base)).toMatchObject([
    { path: oldPath, additions: 3, deletions: 0, status: "added" },
  ]);
  renameSync(join(root, oldPath), join(root, newPath));
  writeFileSync(join(root, "binary.dat"), Buffer.from([0, 1, 2, 0]));
  const renamed = commit("rename and binary");
  const changes = await gitCommitChanges(root, renamed);
  expect(changes.find((c) => c.path === newPath)).toMatchObject({
    previousPath: oldPath,
    status: "renamed",
    additions: 0,
    deletions: 0,
    patch: expect.stringContaining("rename to"),
  });
  expect(changes.find((c) => c.path === "binary.dat")).toMatchObject({
    binary: true,
    status: "added",
  });
  git("checkout", "--detach", "-q", base);
  writeFileSync(join(root, "detached.txt"), "detached\n");
  const detached = commit("detached change");
  expect((await gitCommits(root)).some((c) => c.hash === detached)).toBe(true);
  expect((await gitBranches(root)).some((b) => b.current)).toBe(false);
});

it("answers empty for an unborn repository and rejects invalid references and limits", async () => {
  expect(await gitBranches(root)).toEqual([]);
  expect(await gitCommits(root)).toEqual([]);
  await expect(gitCommitChanges(root, "--output=unexpected")).rejects.toThrow();
  await expect(gitCommitChanges(root, "HEAD~1")).rejects.toThrow();
  await expect(gitCommitChanges(root, "f".repeat(40))).rejects.toThrow();
  await expect(gitCommits(root, 0)).rejects.toThrow();
  await expect(gitCommits(root, 1.5)).rejects.toThrow();
  await expect(gitCommits(root, 200, "--all")).rejects.toThrow();
});
