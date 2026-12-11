import type { SupervisionReadback } from "@align/contracts";

const STATE_TEXT = {
  zh: {
    not_started: "无 Host 运行记录",
    setup: "正在准备工作区",
    running: "运行中",
    quiet: "运行中但暂时没有新活动",
    waiting_human: "等待用户处理",
    failed: "失败",
    stopped: "已停止",
    cancelled: "已取消",
    done: "执行已结束",
    review: "等待检查或审查",
    stale: "方向或执行输入已变化",
  },
  en: {
    not_started: "no Host run recorded",
    setup: "preparing the workspace",
    running: "running",
    quiet: "running without recent activity",
    waiting_human: "waiting for the user",
    failed: "failed",
    stopped: "stopped",
    cancelled: "cancelled",
    done: "execution finished",
    review: "awaiting checks or review",
    stale: "direction or execution inputs changed",
  },
} as const;

/** Stable payload: retries for one delivery id cannot drift with wall-clock reads. */
export function describeSupervision(readback: SupervisionReadback, language: "zh" | "en"): string {
  const { snapshot, pendingUpdate } = readback;
  const work = snapshot.evidence.find((item) => item.id === `work:${snapshot.workId}`);
  const facts = (pendingUpdate?.changes ?? [])
    .map(
      (change) =>
        `${change.kind}:${change.id} ${change.beforeRevision?.slice(0, 10) ?? "∅"}→${change.afterRevision?.slice(0, 10) ?? "∅"}`,
    )
    .join("; ");
  const evidence = snapshot.evidence
    .filter((item) => pendingUpdate?.changes.some((change) => change.evidenceIds.includes(item.id)))
    .map((item) => `${item.id}@${item.revision.slice(0, 12)}`)
    .join(", ");
  const branch = snapshot.handoff.branch ?? "∅";
  const cost = snapshot.recordedCostUsd === null ? "unknown" : String(snapshot.recordedCostUsd);
  const workChecks = snapshot.workChecks
    .map((check) => `${check.command}=${check.status}`)
    .join(", ");
  return language === "zh"
    ? [
        `【监督读回】${snapshot.workId}「${work?.title ?? snapshot.workId}」执行状态：${STATE_TEXT.zh[snapshot.state]}；工作记录状态：${snapshot.workStatus}。`,
        `快照：${snapshot.digest}；执行输入：${snapshot.executionInput.status}；进度：未知；已记录费用：${cost}。`,
        `变化：${facts || "无"}。`,
        ...(workChecks ? [`正式结果检查：${workChecks}。`] : []),
        `证据：${evidence || `work:${snapshot.workId}@${snapshot.workRevision.slice(0, 12)}`}。`,
        `接手：分支 ${branch}；已保留依据 ${snapshot.handoff.completedEvidenceIds.length} 项；未满足 ${snapshot.handoff.remainingEvidenceIds.length} 项；待回答 ${snapshot.handoff.questionEvidenceIds.length} 项。`,
      ].join("\n")
    : [
        `[supervision readback] ${snapshot.workId} “${work?.title ?? snapshot.workId}” execution is ${STATE_TEXT.en[snapshot.state]}; work record status is ${snapshot.workStatus}.`,
        `Snapshot: ${snapshot.digest}; execution input: ${snapshot.executionInput.status}; progress: unknown; recorded cost: ${cost}.`,
        `Changes: ${facts || "none"}.`,
        ...(workChecks ? [`Formal work-result checks: ${workChecks}.`] : []),
        `Evidence: ${evidence || `work:${snapshot.workId}@${snapshot.workRevision.slice(0, 12)}`}.`,
        `Handoff: branch ${branch}; ${snapshot.handoff.completedEvidenceIds.length} retained evidence items, ${snapshot.handoff.remainingEvidenceIds.length} unsatisfied, ${snapshot.handoff.questionEvidenceIds.length} questions.`,
      ].join("\n");
}
