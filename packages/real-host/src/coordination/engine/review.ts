import type { Agent, RejectDelivery, Review, Run, Task, Workspace } from "@align/contracts";
import { hostText } from "@align/contracts";

import { mergeBranch, removeWorktree } from "../../workspace/git.js";
import type { EngineDeps } from "./deps.js";
import { freshRun } from "./recover.js";
import { assertExecutionInput, executableTask, recordExecutionInput } from "./eligibility.js";
import { assertReviewVersion } from "./verification.js";
import { recordConflict, resolveConflicts } from "./conflicts.js";
import { reviewGateRefusal } from "./verdict.js";

/** The two review decisions (docs/product/32 §9): merge the candidate, or send it back. */

const now = () => new Date().toISOString();

export interface ReviewHooks {
  liveRunCount(agentId: string): number;
  /** Start `run`'s first turn in `workspace`, now or when the Agent has a free slot. */
  launch(run: Run, task: Task, agent: Agent, workspace: Workspace): void;
}

export async function mergeRun(
  deps: EngineDeps,
  runId: string,
  options: { completeWork?: boolean } = {},
): Promise<Review> {
  const { store, project } = deps;
  const text = hostText(project().language);
  const review = store.reviews.get(runId);
  const run = store.runs.get(runId);
  if (!review || !run) throw new Error(text.errors.noReview);
  if (review.decision !== "pending" || run.outcome !== "done")
    throw new Error(text.errors.noReview);
  await assertExecutionInput(deps, run);
  if (await reviewGateRefusal(deps, review))
    throw new Error(
      project().language === "en"
        ? "The reviewer asked for changes and this channel requires a passing review; send it back, or have the reviewer judge a new candidate."
        : "审查者要求修改，而这个频道要求审查通过才能合并；请打回重做，或让审查者审查新的候选。",
    );
  if (review.checks.some((check) => check.exitCode !== 0))
    throw new Error(
      project().language === "en"
        ? "Checks failed; fix and rerun before merging."
        : "检查未通过，请修复并重新检查后再合并。",
    );
  const ws = store.workspaces.get(run.workspaceId);
  if (!ws) throw new Error("执行工作区已不可用，无法合并旧审查。");
  // A worktree run that delivered no branch changed nothing: accepting it merges nothing.
  const empty = ws.kind === "worktree" && !ws.branch;
  const version = empty ? null : await assertReviewVersion(deps, review, ws);
  let mergedCommit = version?.candidateCommit ?? null;
  let cleanupError: string | undefined;
  if (version && ws.kind === "worktree" && ws.branch) {
    const p = project();
    const title = (await deps.tasks()).find((t) => t.id === run.taskId)?.title;
    const result = await mergeBranch(p.repoRoot, ws.branch, p.mergeStrategy ?? "merge", {
      ...(p.baseBranch ? { baseBranch: p.baseBranch } : {}),
      ...(title ? { title } : {}),
      expected: version,
      keep: (await deps.managedPaths?.()) ?? [],
    });
    if (!result.ok) {
      recordConflict(deps, run, ws.branch, result.conflicts, result.error);
      throw new Error(
        result.conflicts.length ? text.errors.mergeConflict(result.conflicts) : result.error,
      );
    }
    mergedCommit = result.commit;
    try {
      if (deps.isPreviewLeased?.(ws.path))
        throw new Error("工作区仍在预览；代码已合并，退出预览后可继续清理。");
      await removeWorktree(project().repoRoot, ws, version.candidateCommit, {
        ref: `refs/heads/${version.targetBranch}`,
        commit: mergedCommit,
      });
    } catch (error) {
      cleanupError = error instanceof Error ? error.message : String(error);
    }
  }
  resolveConflicts(deps, runId);
  if (!cleanupError) {
    store.workspaces.delete(ws.id);
    store.emit("workspaces", [ws.id]);
  }
  const decided: Review = {
    ...review,
    decision: "merged",
    decidedAt: now(),
    ...(mergedCommit ? { mergedCommit } : {}),
    ...(cleanupError ? { cleanupError } : {}),
  };
  store.reviews.set(runId, decided);
  store.emit("reviews", [runId]);
  store.push(runId, { kind: "review", at: now(), decision: "merged" });
  if (options.completeWork !== false) await deps.setTaskStatus(run.taskId, "done");
  return decided;
}

export async function rejectRun(
  deps: EngineDeps,
  hooks: ReviewHooks,
  runId: string,
  reason: string,
  agents: readonly Agent[],
): Promise<Review> {
  const { store } = deps;
  const text = hostText(deps.project().language);
  const review = store.reviews.get(runId);
  const run = store.runs.get(runId);
  if (!review || !run) throw new Error(text.errors.noReview);
  const decide = (rejectDelivery: RejectDelivery): Review => {
    const { rejectDeliveredTo: _delivered, ...undelivered } = review;
    const decided: Review = {
      ...undelivered,
      decision: "rejected",
      rejectReason: reason,
      rejectDelivery,
      decidedAt: now(),
    };
    store.reviews.set(runId, decided);
    store.emit("reviews", [runId]);
    store.push(runId, {
      kind: "review",
      at: now(),
      decision: "rejected",
      reason,
      delivery: rejectDelivery,
    });
    return decided;
  };
  const task = (await deps.tasks()).find((t) => t.id === run.taskId);
  const agent = agents.find((a) => a.id === run.agentId);
  const ws = store.workspaces.get(run.workspaceId);
  if (!task || !agent || !ws) {
    const decided = decide("waiting");
    if (task) await deps.setTaskStatus(task.id, "todo");
    return decided;
  }
  // Reject records the review decision even if changed prerequisites prevent another turn.
  try {
    await executableTask(deps, task.id);
  } catch {
    const decided = decide("waiting");
    await deps.setTaskStatus(task.id, "waiting");
    return decided;
  }
  // Same worktree, so the same provider session (32 §5.4): the agent
  // continues from where it stopped. A per-turn override on the rejected
  // Run does not carry over; the new Run starts from the Agent's settings.
  // A busy Agent parks the Run in the queue; its first turn claims the reason.
  const busy = hooks.liveRunCount(agent.id) >= Math.max(1, agent.maxConcurrent ?? 1);
  const decided = decide(busy ? "queued" : "started");
  const next = freshRun(
    {
      taskId: run.taskId,
      agentId: run.agentId,
      workspaceId: run.workspaceId,
      channelId: task.areaId ?? null,
    },
    agent,
  );
  await recordExecutionInput(deps, next, task);
  store.runs.set(next.id, next);
  store.events.set(next.id, []);
  store.emit("runs", [next.id]);
  await deps.setTaskStatus(task.id, "running");
  hooks.launch(next, task, agent, ws);
  return decided;
}

/**
 * The follow-up for the task's latest rejection that no Run has carried yet,
 * recorded as delivered to `runId` so later Runs do not repeat it.
 */
export function claimRejection(deps: EngineDeps, taskId: string, runId: string): string | null {
  const { store } = deps;
  const latest = [...store.reviews.values()]
    .filter((r) => r.taskId === taskId && r.decidedAt)
    .sort((a, b) => (a.decidedAt ?? "").localeCompare(b.decidedAt ?? ""))
    .at(-1);
  if (
    !latest ||
    latest.decision !== "rejected" ||
    !latest.rejectReason ||
    !latest.rejectDelivery ||
    latest.rejectDeliveredTo
  )
    return null;
  store.reviews.set(latest.runId, {
    ...latest,
    rejectDelivery: "delivered",
    rejectDeliveredTo: runId,
  });
  store.emit("reviews", [latest.runId]);
  return hostText(deps.project().language).events.rejectFollowUp(latest.rejectReason);
}
