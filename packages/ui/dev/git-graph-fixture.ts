import type { GitBranch, GitCommit, Host } from "@align/contracts";

/** Deterministic visual-review history: 36 refs, repeated three-parent
 * merges, joins across a live track, unmerged heads and a truncated tail.
 * Install with Object.assign(mockHost, busyGitHistory) before rendering. */
const hash = (index: number) => (0x1000000 + index).toString(16).padEnd(40, "0");
export const busyCommits: GitCommit[] = [];
function add(subject: string, parents: number[]) {
  const index = busyCommits.length;
  busyCommits.push({
    hash: hash(index),
    parents: parents.map(hash),
    subject,
    author: "Align Demo",
    at: new Date(Date.UTC(2026, 8, 10, 12) - index * 60_000).toISOString(),
  });
}
for (let head = 0; head < 4; head++) add(`Explore workspace variant ${head + 1}`, [4]);
for (let batch = 0; batch < 32; batch++) {
  const start = busyCommits.length;
  const base = start + 6;
  add(`Merge workspace improvements ${batch + 1}`, [start + 1, start + 2, start + 3]);
  add("Keep the current work visible", [base]);
  add("Connect related work and review", [start + 5]);
  add("Preserve local draft changes", [start + 4]);
  add("Restore the saved workspace", [base]);
  add("Add review navigation", [base]);
}
while (busyCommits.length < 200) add("Prepare workspace history", [busyCommits.length + 1]);

const local: GitBranch[] = Array.from({ length: 18 }, (_, index) => {
  const name =
    index === 0 ? "main" : index === 1 ? "agent/window-bounds" : `feature/workspace-${index}`;
  const tip = index === 0 ? 4 : index < 5 ? index - 1 : 6 + (index - 5) * 6;
  return { name, ref: `refs/heads/${name}`, hash: hash(tip), current: index === 0, remote: false };
});
export const busyBranches: GitBranch[] = [
  ...local,
  ...local.map((branch) => ({
    ...branch,
    name: `origin/${branch.name}`,
    ref: `refs/remotes/origin/${branch.name}`,
    current: false,
    remote: true,
  })),
];

export const busyGitHistory: Required<
  Pick<Host, "gitBranches" | "gitCommits" | "gitCommitChanges">
> = {
  gitBranches: async () => busyBranches,
  gitCommits: async (limit = 200, head) => {
    if (!head) return busyCommits.slice(0, limit);
    const byHash = new Map(busyCommits.map((commit) => [commit.hash, commit]));
    const reachable = new Set<string>();
    const pending = [head];
    while (pending.length) {
      const next = pending.pop()!;
      if (reachable.has(next)) continue;
      reachable.add(next);
      pending.push(...(byHash.get(next)?.parents ?? []));
    }
    return busyCommits.filter((commit) => reachable.has(commit.hash)).slice(0, limit);
  },
  gitCommitChanges: async () => [
    {
      path: "src/workspace.ts",
      status: "modified",
      additions: 1,
      deletions: 1,
      binary: false,
      patch:
        "@@ -1 +1 @@\n-export const preserveDraft = false;\n+export const preserveDraft = true;\n",
    },
  ],
};
