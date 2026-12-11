import type { Run, Task, WorkspaceUsage, Workspace } from "@align/contracts";
import { join } from "node:path";

import type { RunStore } from "../work/run-store.js";
import { applyRetention } from "../work/store/retention.js";

import * as projects from "./projects.js";
import { restoreWorktree, inspectCheckout } from "./git.js";

/*
 * What the open project costs on disk (docs/product/32 §9, §10.3). The Host
 * owns the objects; this is the view of them `core/projects.ts` works from, so
 * the pure disk arithmetic stays out of the Host class.
 */

export interface HostScope {
  readonly repoRoot: string;
  readonly tasks: () => Promise<readonly Task[]>;
  readonly store: RunStore;
  /** Runs that are still executing or parked; their directories are never pruned. */
  isLive(run: Run): boolean;
  readonly isPreviewLeased?: (path: string) => boolean;
}

const runsDir = (c: HostScope) => join(c.store.dir, "runs");
const liveRunIds = (c: HostScope) =>
  [...c.store.runs.values()].filter((r) => c.isLive(r)).map((r) => r.id);
const mergedRunIds = (c: HostScope) =>
  [...c.store.reviews.values()].filter((r) => r.decision === "merged").map((r) => r.runId);

async function scope(c: HostScope): Promise<projects.WorkspaceScope> {
  return {
    repoRoot: c.repoRoot,
    runsDir: runsDir(c),
    workspaces: [...c.store.workspaces.values()],
    tasks: await c.tasks(),
    runs: [...c.store.runs.values()],
    reviews: [...c.store.reviews.values()],
    ...(c.isPreviewLeased ? { isPreviewLeased: c.isPreviewLeased } : {}),
  };
}

export async function usage(c: HostScope): Promise<WorkspaceUsage> {
  return projects.workspaceUsage(await scope(c));
}

export async function clean(
  c: HostScope,
  isPreviewLeased = c.isPreviewLeased,
): Promise<projects.CleanResult> {
  const { store } = c;
  const result = await projects.cleanWorkspaces({
    ...(await scope(c)),
    ...(isPreviewLeased ? { isPreviewLeased } : {}),
    forget: (id) => {
      store.workspaces.delete(id);
      store.emit("workspaces", [id]);
    },
  });
  return result;
}

export async function restore(
  c: HostScope,
  workspaceId: string,
  expectedCommit: string,
  isPreviewLeased = c.isPreviewLeased,
): Promise<Workspace> {
  const workspace = c.store.workspaces.get(workspaceId);
  if (!workspace || workspace.kind !== "worktree")
    throw new Error("The execution worktree is unavailable");
  if (
    isPreviewLeased?.(workspace.path) ||
    [...c.store.runs.values()].some((run) => run.workspaceId === workspaceId && c.isLive(run))
  )
    throw new Error("The workspace is still in use; it was preserved");
  const before = await inspectCheckout(c.repoRoot, workspace.path, workspace.branch);
  if (before.exists || !before.recoverable || before.commit !== expectedCommit)
    throw new Error(before.error ?? "The recovery source changed; refresh before restoring");
  // Persist before creating the directory, so a crash cannot mark an unprepared checkout as ready.
  const restored: Workspace = { ...workspace, dirty: false, setupPhase: "pending" };
  c.store.workspaces.set(workspace.id, restored);
  c.store.emit("workspaces", [workspace.id]);
  await restoreWorktree(c.repoRoot, restored, expectedCommit);
  c.store.emit("workspaces", [workspace.id]);
  return restored;
}

/** The retention pass a freshly opened project runs; failures are not worth a screen. */
export function pruneRuns(c: HostScope): void {
  void applyRetention({
    runsDir: runsDir(c),
    liveRunIds: new Set(liveRunIds(c)),
    mergedRunIds: new Set(mergedRunIds(c)),
  }).catch(() => undefined);
}
