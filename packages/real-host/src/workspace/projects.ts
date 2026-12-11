import type { Task, WorkspaceUsage, Workspace, WorktreeUsage, Run, Review } from "@align/contracts";
import { resolve } from "node:path";

import {
  cloneRepo,
  initRepo,
  removeWorktree,
  worktreeUsage,
  inspectCheckout,
  isAncestor,
  treeRevision,
  currentBranch,
  revision,
} from "./git.js";
import { runsDirUsage } from "../work/store/retention.js";

/*
 * Everything about the repository as an object of its own (docs/product/32 §9):
 * how a new one comes into being (init or
 * clone), and what the worktrees and Run directories under it cost. None of it
 * needs an open project, so it lives beside the Host rather than inside it.
 */

/** `git init` a plain directory so it can be opened as a project. */
export async function initRepository(dir: string): Promise<void> {
  await initRepo(resolve(dir));
}

/** Clones `url` under `into` and answers with the repository root to open. */
export async function cloneRepository(url: string, into: string): Promise<string> {
  return cloneRepo(url, resolve(into));
}

export interface WorkspaceScope {
  readonly repoRoot: string;
  readonly runsDir: string;
  readonly workspaces: readonly Workspace[];
  readonly tasks: readonly Task[];
  readonly runs?: readonly Run[];
  readonly reviews?: readonly Review[];
  readonly isPreviewLeased?: (path: string) => boolean;
}

/** The path a Workspace record and a checkout on disk agree on. */
const sameCheckout = (a: string, b: string) => resolve(a) === resolve(b);

export async function workspaceUsage(scope: WorkspaceScope): Promise<WorkspaceUsage> {
  const onDisk = await worktreeUsage(scope.repoRoot);
  const paths = [
    ...new Set([
      ...onDisk.map((w) => w.path),
      // A worktree record gets its review checkout only once a branch was delivered.
      ...scope.workspaces.filter((w) => w.kind === "worktree" && w.branch).map((w) => w.path),
    ]),
  ];
  const worktrees = await Promise.all(
    paths.map(async (path): Promise<WorktreeUsage> => {
      const workspace = scope.workspaces.find((w) => sameCheckout(w.path, path));
      const task = scope.tasks.find((t) => t.id === workspace?.taskId);
      const runs = (scope.runs ?? []).filter((run) => run.workspaceId === workspace?.id);
      const live = runs.some((run) => run.outcome === "running" || run.outcome === "waiting_human");
      const latest = [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
      const interrupted = latest?.outcome === "interrupted" ? latest : null;
      const leased = scope.isPreviewLeased?.(path) ?? false;
      const base = {
        path,
        taskId: workspace?.taskId ?? null,
        workspaceId: workspace?.id ?? null,
        bytes: onDisk.find((w) => sameCheckout(w.path, path))?.bytes ?? 0,
        resumeRunId: interrupted?.id ?? null,
      };
      try {
        const readback = await inspectCheckout(scope.repoRoot, path, workspace?.branch ?? null);
        const state: NonNullable<WorktreeUsage["state"]> = !readback.exists
          ? "missing"
          : readback.error
            ? "unavailable"
            : leased
              ? "preview"
              : live
                ? "running"
                : readback.locked
                  ? "locked"
                  : readback.dirty
                    ? "dirty"
                    : !workspace
                      ? "unmanaged"
                      : interrupted
                        ? "interrupted"
                        : task?.status !== "done"
                          ? "unfinished"
                          : (await integratedCandidate(scope, workspace, readback.commit!))
                            ? "ready"
                            : "unmerged";
        return {
          ...base,
          dirty: readback.dirty,
          branch: readback.branch,
          commit: readback.commit,
          state,
          recoverable: Boolean(workspace && readback.recoverable && !live && !leased),
          ...(readback.error ? { reason: readback.error } : {}),
        };
      } catch (error) {
        return {
          ...base,
          dirty: true,
          branch: workspace?.branch ?? null,
          commit: null,
          state: "unavailable",
          recoverable: false,
          reason: error instanceof Error ? error.message : String(error),
        };
      }
    }),
  );
  return { worktrees, runs: await runsDirUsage(scope.runsDir) };
}

/** Squash commits need the retained merge receipt; task status alone is not integration proof. */
async function integratedCandidate(
  scope: WorkspaceScope,
  workspace: Workspace,
  candidate: string,
): Promise<{ ref: string; commit: string } | null> {
  const current = await currentBranch(scope.repoRoot);
  if (current) {
    const ref = `refs/heads/${current}`;
    const commit = await revision(scope.repoRoot, ref);
    if (await isAncestor(scope.repoRoot, candidate, commit)) return { ref, commit };
  }
  const proof = (scope.reviews ?? []).find(
    (review) =>
      review.decision === "merged" &&
      review.version?.candidateCommit === candidate &&
      review.mergedCommit &&
      scope.runs?.some((run) => run.id === review.runId && run.workspaceId === workspace.id),
  );
  if (!proof?.version || !proof.mergedCommit) return null;
  const ref = `refs/heads/${proof.version.targetBranch}`;
  const commit = await revision(scope.repoRoot, ref);
  return (await isAncestor(scope.repoRoot, proof.mergedCommit, commit)) &&
    (await treeRevision(scope.repoRoot, proof.mergedCommit)) === proof.version.candidateTree
    ? { ref, commit }
    : null;
}

export interface CleanResult {
  readonly removed: string[];
  readonly retained: { path: string; reason: string }[];
  readonly warnings: { path: string; reason: string }[];
}

/**
 * Removes the checkouts that have nothing left to lose — the task is `done`
 * and the reviewed candidate was integrated. Work records and Run history
 * are not part of this action.
 */
export async function cleanWorkspaces(
  scope: WorkspaceScope & { readonly forget?: (workspaceId: string) => void },
): Promise<CleanResult> {
  const usage = await workspaceUsage(scope);
  const removed: string[] = [];
  const retained: { path: string; reason: string }[] = [];
  const warnings: { path: string; reason: string }[] = [];
  for (const w of usage.worktrees) {
    if (w.state !== "ready") {
      retained.push({ path: w.path, reason: w.reason ?? w.state ?? "unavailable" });
      continue;
    }
    const record = scope.workspaces.find((x) => sameCheckout(x.path, w.path));
    if (!record || scope.isPreviewLeased?.(w.path)) {
      retained.push({ path: w.path, reason: record ? "preview" : "unmanaged" });
      continue;
    }
    try {
      // Recheck proof at the destructive boundary, still inside the project lifecycle guard.
      const proof = w.commit && (await integratedCandidate(scope, record, w.commit));
      if (!proof) throw new Error("Candidate integration could not be confirmed");
      await removeWorktree(scope.repoRoot, record, w.commit!, proof);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const actual = await inspectCheckout(scope.repoRoot, w.path, record.branch).catch(() => null);
      if (!actual || actual.exists || actual.registered) {
        retained.push({ path: w.path, reason });
        continue;
      }
      warnings.push({ path: w.path, reason });
    }
    const actual = await inspectCheckout(scope.repoRoot, w.path, record.branch);
    if (actual.exists || actual.registered) {
      retained.push({ path: w.path, reason: "Worktree removal could not be confirmed" });
      continue;
    }
    if (!actual.commit) scope.forget?.(record.id);
    else if (!warnings.some((entry) => entry.path === w.path))
      warnings.push({
        path: w.path,
        reason: "The checkout was removed, but its branch is still present",
      });
    removed.push(w.path);
  }
  return { removed, retained, warnings };
}
