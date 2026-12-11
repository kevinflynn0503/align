import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import {
  checkoutReview,
  mergeBranch,
  synchronizeTarget,
  treeWithPathsFrom,
  WORKTREES_DIR,
} from "./git.js";

/*
 * Project records (`.work`) never travel on agent branches; the main project
 * is authoritative. Multica's daemon starts each worktree from a snapshot of
 * the user's directory, uncommitted `.work` included, and replays the user's
 * newer state onto the same branch on the next turn. So Align leaves the
 * branch as delivered, keeps the records out of the candidate, and lets the
 * main project's own records land at merge.
 */

const RECORDS = [".work"];
let root: string;
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
const write = (path: string, text: string) => writeFileSync(join(root, path), text);
const show = (ref: string, path: string) => git(root, "show", `${ref}:${path}`);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "align-records-"));
  git(root, "init", "-q", "-b", "main");
  mkdirSync(join(root, ".work"));
  write(".work/nodes.yaml", "status: v0\n");
  write("src.txt", "base\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "init");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** What the daemon commits as a turn's baseline: HEAD plus the user's directory. */
function snapshot(): string {
  const index = join(root, ".git", "snapshot-index");
  const env = { ...process.env, GIT_INDEX_FILE: index };
  execFileSync("git", ["read-tree", "HEAD"], { cwd: root, env });
  execFileSync("git", ["add", "-A"], { cwd: root, env });
  const tree = execFileSync("git", ["write-tree"], { cwd: root, env, encoding: "utf8" }).trim();
  rmSync(index, { force: true });
  return git(root, "commit-tree", tree, "-p", "HEAD", "-m", "snapshot");
}

it("keeps the branch as delivered, leaves records out of the candidate and lets the main project's land", async () => {
  // Turn 1: the user has uncommitted records; the daemon's branch carries them.
  write(".work/nodes.yaml", "status: W1\n");
  const first = snapshot();
  git(root, "branch", "agent/ada/chat-1", first);
  const agentTree = join(root, "agent-wt");
  git(root, "worktree", "add", "-q", agentTree, "agent/ada/chat-1");
  writeFileSync(join(agentTree, "src.txt"), "agent work\n");
  git(agentTree, "commit", "-qam", "agent");
  git(root, "worktree", "remove", agentTree);
  const delivered = git(root, "rev-parse", "agent/ada/chat-1");

  // Meanwhile the main project commits its own version of the records.
  write(".work/nodes.yaml", "status: committed-on-main\n");
  git(root, "commit", "-qam", "records on main");
  write(".work/nodes.yaml", "status: W2\n");
  const target = git(root, "rev-parse", "HEAD");

  // Align's review: synchronizing the target conflicts on nothing, and the
  // candidate that lands carries the main project's records.
  const review = join(root, WORKTREES_DIR, "ada");
  await checkoutReview(root, review, "agent/ada/chat-1");
  expect(await synchronizeTarget(review, target, RECORDS)).toMatchObject({ ok: true });
  const tip = git(review, "rev-parse", "HEAD");
  expect(git(root, "merge-base", "--is-ancestor", delivered, tip)).toBe("");
  expect(show(tip, ".work/nodes.yaml")).toBe("status: W1");
  const candidateTree = await treeWithPathsFrom(review, "HEAD", target, RECORDS);
  expect(git(root, "show", `${candidateTree}:.work/nodes.yaml`)).toBe("status: committed-on-main");
  expect(git(root, "show", `${candidateTree}:src.txt`)).toBe("agent work");

  // Turn 2: the daemon replays what the user changed since its last snapshot
  // onto the branch — cleanly, because nobody rewrote the branch's records.
  git(review, "checkout", "-q", "--detach");
  const second = snapshot();
  const replay = execFileSync("git", ["diff", "--binary", first, second, "--", ".work"], {
    cwd: root,
  });
  const next = join(root, "agent-wt-2");
  git(root, "worktree", "add", "-q", next, "agent/ada/chat-1");
  execFileSync("git", ["apply", "--3way", "--index"], { cwd: next, input: replay });
  git(root, "worktree", "remove", "--force", next);

  // Merge: the main project's committed records stay, the user's uncommitted
  // ones are untouched, the agent's work lands, and the result is what was checked.
  const merged = await mergeBranch(root, "agent/ada/chat-1", "merge", {
    expected: { candidateCommit: tip, targetCommit: target, candidateTree },
    keep: RECORDS,
  });
  expect(merged).toMatchObject({ ok: true });
  expect(show("HEAD", ".work/nodes.yaml")).toBe("status: committed-on-main");
  expect(readFileSync(join(root, ".work/nodes.yaml"), "utf8")).toBe("status: W2\n");
  expect(readFileSync(join(root, "src.txt"), "utf8")).toBe("agent work\n");
  expect(git(root, "rev-parse", "HEAD^{tree}")).toBe(candidateTree);
  expect(git(root, "rev-parse", "agent/ada/chat-1")).toBe(tip);
});
