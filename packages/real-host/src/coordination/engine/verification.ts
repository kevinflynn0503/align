import type { Review, Run, Workspace } from "@align/contracts";
import {
  changedPaths,
  commitAll,
  currentBranch,
  diffAgainst,
  head,
  revision,
  synchronizeTarget,
  treeRevision,
  workspaceState,
  assertNoGitOperation,
  mergeBase,
  treeWithPathsFrom,
} from "../../workspace/git.js";
import type { EngineDeps } from "./deps.js";
import { runChecks } from "./steps.js";
import { assertExecutionInput } from "./eligibility.js";
import { recordConflict, resolveConflicts } from "./conflicts.js";

export const versionChanged = () => new Error("候选或目标分支已变化，请重新检查后再合并。");
const managedMatch = (path: string, managed: readonly string[]) =>
  managed.some((value) => path === value || path.startsWith(value + "/"));

/** Seal the actual candidate, integrate a newer target there, then bind checks to exactly those bytes. */
export async function verifyCandidate(
  deps: EngineDeps,
  run: Run,
  ws: Workspace,
  signal?: AbortSignal,
): Promise<Review> {
  const project = (await deps.readProject?.()) ?? deps.project();
  const managed = (await deps.managedPaths?.()) ?? [];
  // No branch came back: the agent changed nothing, so there is nothing to check.
  if (ws.kind === "worktree" && !ws.branch)
    return {
      runId: run.id,
      taskId: run.taskId,
      files: [],
      checks: [],
      decision: "pending",
      rejectReason: null,
      decidedAt: null,
    };
  await assertNoGitOperation(ws.path);
  if (ws.branch && (await currentBranch(ws.path)) !== ws.branch)
    throw new Error("执行工作区已切到其他分支，请先确认候选位置。");
  const targetBranch = project.baseBranch || (await currentBranch(project.repoRoot));
  if (!targetBranch) throw new Error("请先选择一个本地目标分支。");
  const targetCommit = await revision(project.repoRoot, `refs/heads/${targetBranch}`);
  if (ws.kind === "shared" && (await currentBranch(ws.path)) !== targetBranch)
    throw new Error("直接执行的仓库分支与目标不一致，请先确认目标分支。");
  await commitAll(ws.path, `Candidate for ${run.taskId}`, managed);
  // Project records never travel on agent branches: Multica's daemon starts
  // each worktree from a snapshot of the user's directory, so the branch may
  // carry whatever state `.work` had then. The branch stays as delivered (its
  // next turn replays the user's newer state onto it); the candidate leaves
  // the records out and, at merge, the main project's own versions land.
  const own = (file: { path: string }) => !managedMatch(file.path, managed);
  const delivered = (
    await diffAgainst(
      ws.path,
      ws.kind === "shared" ? ws.baseCommit : await mergeBase(ws.path, "HEAD", targetCommit),
    )
  ).filter(own);
  if (ws.kind === "worktree") {
    const synchronized = await synchronizeTarget(ws.path, targetCommit, managed);
    if (!synchronized.ok) {
      recordConflict(
        deps,
        run,
        ws.branch ?? targetBranch,
        synchronized.conflicts,
        synchronized.error,
      );
      return {
        runId: run.id,
        taskId: run.taskId,
        files: delivered,
        checks: [
          {
            command: "同步目标分支",
            exitCode: 1,
            tail: `${synchronized.error}\n${synchronized.conflicts.join("\n")}`,
          },
        ],
        decision: "pending",
        rejectReason: null,
        decidedAt: null,
      };
    }
    resolveConflicts(deps, run.id);
  }
  const candidateCommit = await head(ws.path);
  const candidateTree =
    ws.kind === "worktree"
      ? await treeWithPathsFrom(ws.path, "HEAD", targetCommit, managed)
      : await treeRevision(ws.path);
  const candidateState = await workspaceState(ws.path, managed);
  const expectedTarget = ws.kind === "shared" ? candidateCommit : targetCommit;
  const files = (
    await diffAgainst(ws.path, ws.kind === "shared" ? ws.baseCommit : targetCommit)
  ).filter(own);
  const checks = await runChecks(project.checks, ws.path, signal, {
    registry: deps.store,
    runId: run.id,
  });
  if (signal?.aborted) throw new Error("检查已停止。");
  await assertExecutionInput(deps, run);
  const unchanged =
    candidateCommit === (await head(ws.path)) &&
    candidateState === (await workspaceState(ws.path, managed)) &&
    expectedTarget === (await revision(project.repoRoot, `refs/heads/${targetBranch}`));
  if (!unchanged)
    checks.push({ command: "核对受检版本", exitCode: 1, tail: versionChanged().message });
  return {
    runId: run.id,
    taskId: run.taskId,
    files,
    checks,
    decision: "pending",
    rejectReason: null,
    decidedAt: null,
    ...(unchanged
      ? {
          version: {
            candidateCommit,
            candidateTree,
            candidateState,
            targetBranch,
            targetCommit: expectedTarget,
            checkedAt: new Date().toISOString(),
          },
        }
      : {}),
  };
}

export async function assertReviewVersion(deps: EngineDeps, review: Review, ws: Workspace) {
  const version = review.version;
  if (!version) throw new Error("这份审查没有当前版本的检查记录，请重新检查。");
  await assertNoGitOperation(ws.path);
  await assertNoGitOperation(deps.project().repoRoot);
  const project = (await deps.readProject?.()) ?? deps.project();
  const target = project.baseBranch || (await currentBranch(project.repoRoot));
  const managed = (await deps.managedPaths?.()) ?? [];
  if (
    target !== version.targetBranch ||
    (await revision(project.repoRoot, `refs/heads/${version.targetBranch}`)) !==
      version.targetCommit ||
    (await head(ws.path)) !== version.candidateCommit ||
    (await workspaceState(ws.path, managed)) !== version.candidateState ||
    (ws.branch &&
      (await revision(project.repoRoot, `refs/heads/${ws.branch}`)) !== version.candidateCommit)
  )
    throw versionChanged();
  if ((await currentBranch(project.repoRoot)) !== version.targetBranch)
    throw new Error(`请在目标分支 ${version.targetBranch} 的项目窗口合并；当前分支保持不变。`);
  if ((await changedPaths(project.repoRoot, managed)).length)
    throw new Error("目标目录有未提交代码，已保留；请先提交或另行保存这些修改。");
  return version;
}
