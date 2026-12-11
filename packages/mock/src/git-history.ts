import type { GitBranch, GitCommit, GitCommitChange } from "@align/contracts";

/** Deterministic development fixtures, confined to the mock Host. */
const hash = (n: number) => n.toString(16).repeat(40);
export const demoCommits: readonly GitCommit[] = [
  {
    hash: hash(4),
    parents: [hash(2), hash(3)],
    subject: "Merge window bounds",
    author: "Align Demo",
    at: "2026-09-09T10:00:00Z",
  },
  {
    hash: hash(3),
    parents: [hash(1)],
    subject: "Remember window bounds",
    author: "Align Demo",
    at: "2026-09-09T09:30:00Z",
  },
  {
    hash: hash(2),
    parents: [hash(1)],
    subject: "Add workspace title",
    author: "Align Demo",
    at: "2026-09-09T09:00:00Z",
  },
  {
    hash: hash(1),
    parents: [],
    subject: "Create workspace",
    author: "Align Demo",
    at: "2026-09-08T10:00:00Z",
  },
];
export const demoBranches: readonly GitBranch[] = [
  { name: "main", ref: "refs/heads/main", hash: hash(4), current: true, remote: false },
  {
    name: "agent/window-bounds",
    ref: "refs/heads/agent/window-bounds",
    hash: hash(3),
    current: false,
    remote: false,
  },
  {
    name: "origin/main",
    ref: "refs/remotes/origin/main",
    hash: hash(2),
    current: false,
    remote: true,
  },
];

export function demoCommitChanges(commit: string): readonly GitCommitChange[] {
  if (!demoCommits.some((c) => c.hash === commit)) throw new Error("Commit was not found");
  const bounds = commit === hash(3) || commit === hash(4);
  const path = bounds ? "src/window.ts" : "README.md";
  const text = bounds ? "export const restoreWindowBounds = true;" : "# Workspace";
  return [
    {
      path,
      status: "added",
      binary: false,
      additions: 1,
      deletions: 0,
      patch: `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1 @@\n+${text}\n`,
    },
  ];
}

/** The same reachable-ancestor restriction as git log <head>. */
export function demoHistory(limit: number, head?: string): readonly GitCommit[] {
  if (!head) return demoCommits.slice(0, limit);
  const reachable = new Set<string>();
  const pending = [head];
  while (pending.length) {
    const hash = pending.pop()!;
    if (reachable.has(hash)) continue;
    reachable.add(hash);
    pending.push(...(demoCommits.find((commit) => commit.hash === hash)?.parents ?? []));
  }
  return demoCommits.filter((commit) => reachable.has(commit.hash)).slice(0, limit);
}
