import type {
  SupervisionEvidence,
  SupervisionReadback,
  SupervisionSnapshot,
  SupervisionState,
  Review,
  Run,
  Task,
} from "@align/contracts";

import { executionBasis } from "./dependencies.js";
import type { MockState } from "./state.js";

const hash = async (value: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

function stateOf(
  run: Run | undefined,
  review: Review | undefined,
  requests: readonly { kind: string }[],
  stale: boolean,
): SupervisionState {
  if (!run) return "not_started";
  if (stale) return "stale";
  if (run.outcome === "waiting_human" || requests.length) return "waiting_human";
  if (run.outcome === "running") return "running";
  if (run.outcome === "failed") return "failed";
  if (run.outcome === "stopped") return "stopped";
  if (run.outcome === "interrupted") return "stopped";
  return review?.decision === "pending" || review?.decision === "rejected" ? "review" : "done";
}

export async function mockSupervision(state: MockState, task: Task): Promise<SupervisionReadback> {
  const runs = [...state.runs.values()]
    .filter((run) => run.taskId === task.id)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const run = runs.at(-1);
  const review = run ? state.reviews.get(run.id) : undefined;
  const workspace = run ? state.workspaces.get(run.workspaceId) : undefined;
  const requests = [...state.inbox.values()].filter(
    (item) => item.kind !== "report" && (item.taskId === task.id || item.runId === run?.id),
  );
  const workChecks = await Promise.all(
    (task.result?.checks ?? []).map(async (check, index) => ({
      id: `${task.id}:${index}`,
      source: "work_result" as const,
      runId: null,
      command: check.name,
      status:
        check.status === "passed"
          ? ("passed" as const)
          : check.status === "failed"
            ? ("failed" as const)
            : ("pending" as const),
      revision: await hash(check),
      evidenceId: `work-result-check:${task.id}:${index}`,
    })),
  );
  const reviewChecks = await Promise.all(
    (review?.checks ?? []).map(async (check, index) => ({
      id: `${review!.runId}:${index}`,
      source: "review" as const,
      runId: review!.runId,
      command: check.command,
      status: check.exitCode === 0 ? ("passed" as const) : ("failed" as const),
      revision: await hash(check),
      evidenceId: `check:${review!.runId}:${index}`,
    })),
  );
  const evidence: SupervisionEvidence[] = [
    {
      id: `work:${task.id}`,
      kind: "work",
      revision: task.inputRevision ?? (await hash(task)),
      title: task.title,
      at: task.updatedAt,
      link: { kind: "work", id: task.id },
    },
  ];
  if (task.result)
    evidence.push({
      id: `result:work:${task.id}`,
      kind: "result",
      revision: await hash(task.result),
      title: task.result.summary || task.title,
      status: workChecks.length
        ? workChecks.some((check) => check.status === "failed")
          ? "failed"
          : workChecks.some((check) => check.status === "pending")
            ? "pending"
            : "passed"
        : "recorded",
      link: { kind: "work", id: task.id },
    });
  for (const check of workChecks)
    evidence.push({
      id: check.evidenceId,
      kind: "check",
      revision: check.revision,
      title: check.command,
      status: check.status,
      link: { kind: "work", id: task.id },
    });
  for (const dependency of task.dependencies ?? [])
    evidence.push({
      id: `dependency:${dependency.id}`,
      kind: "dependency",
      revision: dependency.revision,
      title: dependency.title,
      link: { kind: "work", id: dependency.id },
    });
  if (run)
    evidence.push({
      id: `run:${run.id}`,
      kind: "run",
      revision: await hash({
        outcome: run.outcome,
        summary: run.summary,
        changedFiles: run.changedFiles,
        endedAt: run.endedAt,
      }),
      title:
        run.summary ??
        {
          running: "执行进行中",
          waiting_human: "等待用户处理",
          done: "执行已结束",
          failed: "执行失败",
          stopped: "执行已停止",
          interrupted: "执行已中断",
        }[run.outcome],
      at: run.endedAt ?? run.startedAt,
      link: { kind: "run", id: run.id, workId: task.id },
    });
  if (review)
    evidence.push({
      id: `review:${review.runId}`,
      kind: "review",
      revision: await hash(review),
      title: "候选变更与检查",
      status: review.decision,
      link: { kind: "review", id: review.runId, workId: task.id },
    });
  for (const item of requests)
    evidence.push({
      id: `request:${item.id}`,
      kind: "request",
      revision: await hash(item),
      title: item.title,
      at: item.createdAt,
      link: { kind: "inbox", id: item.id, workId: task.id },
    });
  const recordedBasis = run ? (state.executionInputs.get(run.id) ?? null) : null;
  const currentBasis = run ? executionBasis(state, task) : null;
  const stale = recordedBasis !== null && recordedBasis !== currentBasis;
  const supervisionState = stateOf(run, review, requests, stale);
  const snapshotBase = {
    version: 1 as const,
    workId: task.id,
    workRevision: task.inputRevision ?? (await hash(task)),
    workStatus: task.workState ?? task.status,
    workResultRevision: task.result ? await hash(task.result) : null,
    state: supervisionState,
    observedAt: new Date().toISOString(),
    progressPercent: null,
    recordedCostUsd: null,
    latestRun: run
      ? {
          id: run.id,
          outcome: run.outcome,
          agentId: run.agentId,
          workspaceId: run.workspaceId,
          startedAt: run.startedAt,
          endedAt: run.endedAt,
          lastActivityAt: run.lastActivity,
          summary: run.summary,
          evidenceId: `run:${run.id}`,
        }
      : null,
    executionInput: {
      status: !run ? ("unrecorded" as const) : stale ? ("stale" as const) : ("current" as const),
      recordedBasis,
      currentBasis,
      stale: run ? stale : null,
      workRevision: task.inputRevision ?? null,
      recordedWorkRevision: null,
      dependencies: [],
      recordedDependencies: [],
      checksRevision: null,
      recordedChecksRevision: null,
      materials: [],
      recordedMaterials: [],
      scopes: [],
      recordedScopes: [],
    },
    checkConfigurationRevision: await hash({
      checks: state.project?.checks ?? [],
      baseBranch: state.project?.baseBranch ?? "",
      mergeStrategy: state.project?.mergeStrategy ?? "merge",
    }),
    candidateRevision: review ? await hash(review) : null,
    candidateTarget: review?.version
      ? {
          targetBranch: review.version.targetBranch,
          relation: review.decision === "merged" ? ("contains" as const) : ("equal" as const),
          recordedCommit:
            review.decision === "merged"
              ? (review.mergedCommit ?? null)
              : review.version.targetCommit,
          currentCommit: null,
          stale: null,
          evidenceId: `review:${review.runId}`,
        }
      : null,
    dependencies: (task.dependencies ?? []).map((item) => ({
      ...item,
      evidenceId: `dependency:${item.id}`,
    })),
    workChecks,
    checks: reviewChecks,
    requests: await Promise.all(
      requests.map(async (item) => ({
        id: item.id,
        kind: item.kind as "question" | "proposal" | "conflict" | "assign",
        title: item.title,
        revision: await hash(item),
        evidenceId: `request:${item.id}`,
      })),
    ),
    evidence,
    handoff: {
      workspaceId: workspace?.id ?? null,
      branch: workspace?.branch ?? null,
      path: workspace?.path ?? null,
      candidateCommit: review?.version?.candidateCommit ?? null,
      completedEvidenceIds: evidence
        .filter(
          (item) =>
            (item.kind === "result" &&
              (!item.id.startsWith("result:work:") ||
                item.status === "passed" ||
                item.status === "recorded")) ||
            (item.kind === "review" && item.status === "merged") ||
            (item.kind === "check" && item.status === "passed"),
        )
        .map((item) => item.id),
      remainingEvidenceIds: [
        ...(task.dependencies ?? [])
          .filter((dependency) => !dependency.fulfilled)
          .map((dependency) => `dependency:${dependency.id}`),
        ...requests.map((item) => `request:${item.id}`),
        ...workChecks.filter((check) => check.status !== "passed").map((check) => check.evidenceId),
        ...(run && ["running", "setup", "quiet"].includes(supervisionState)
          ? [`run:${run.id}`]
          : []),
        ...(review && (review.decision === "pending" || review.decision === "rejected")
          ? [`review:${review.runId}`]
          : []),
        ...(run && supervisionState === "done" && !review ? [`run:${run.id}`] : []),
      ],
      questionEvidenceIds: evidence
        .filter((item) => item.kind === "request")
        .map((item) => item.id),
      continueAt: run
        ? ({ kind: "run", id: run.id, workId: task.id } as const)
        : ({ kind: "work", id: task.id } as const),
    },
  };
  const digest = await hash({ ...snapshotBase, observedAt: undefined });
  const snapshot: SupervisionSnapshot = { ...snapshotBase, digest };
  return {
    snapshot,
    pendingUpdate: {
      previousDigest: null,
      digest,
      changes: [
        {
          kind: "status",
          id: task.id,
          beforeRevision: null,
          afterRevision: snapshot.state,
          evidenceIds: [evidence[0]!.id],
        },
      ],
    },
    lastDeliveredUpdate: null,
  };
}
