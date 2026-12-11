import type { ReviewFinding } from "@align/contracts";
import { commandUsage, hostText } from "@align/contracts";

import { CommandError, defineCommand, optionalStr, str, type Command } from "../registry.js";

const SEVERITIES = new Set<ReviewFinding["severity"]>(["blocking", "major", "minor"]);

/** The CLI hands a list over as one JSON string; MCP hands the list itself. */
function findingsArg(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

/**
 * `review.verdict`: what an independent reviewer concludes about a candidate.
 * Any run may hand one in; it is kept on the candidate's review, and it never merges or rejects by itself.
 */
const reviewVerdict = defineCommand({
  name: "review.verdict",
  async handler(ctx, args) {
    const text = hostText(ctx.language);
    const en = ctx.language === "en";
    const record = ctx.deps.host.recordVerdict;
    if (!record || !ctx.runId || !ctx.agentId)
      throw new CommandError("unsupported", text.errors.unsupportedHere, text.hints.notConnected);
    const verdict = str(args.verdict).trim();
    if (verdict !== "pass" && verdict !== "changes_requested")
      throw new CommandError(
        "bad_args",
        en
          ? "verdict must be pass or changes_requested."
          : "verdict 只能是 pass 或 changes_requested。",
        commandUsage(reviewVerdict.descriptor),
      );
    const summary = optionalStr(args.summary);
    if (!summary)
      throw new CommandError(
        "bad_args",
        en ? "A verdict needs a summary of what was checked." : "结论需要写明核对了什么。",
        commandUsage(reviewVerdict.descriptor),
      );
    const raw = findingsArg(args.findings) ?? [];
    const findings: ReviewFinding[] = [];
    if (!Array.isArray(raw))
      throw new CommandError(
        "bad_args",
        en ? "findings must be a list." : "findings 必须是列表。",
        commandUsage(reviewVerdict.descriptor),
      );
    for (const [index, item] of raw.entries()) {
      const r = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
      const severity = str(r.severity).trim() as ReviewFinding["severity"];
      const body = str(r.text).trim();
      if (!SEVERITIES.has(severity) || !body)
        throw new CommandError(
          "bad_args",
          en
            ? `findings[${index}] needs severity (blocking | major | minor) and text.`
            : `findings[${index}] 需要 severity（blocking | major | minor）和 text。`,
          commandUsage(reviewVerdict.descriptor),
        );
      const path = optionalStr(r.path);
      findings.push({ severity, text: body, ...(path ? { path } : {}) });
    }
    const blocking = findings.some((f) => f.severity === "blocking");
    if (verdict === "pass" && blocking)
      throw new CommandError(
        "bad_args",
        en
          ? "A verdict with a blocking finding cannot be pass."
          : "有 blocking 发现时，结论不能是 pass。",
        en
          ? "Use changes_requested, or lower the severity if it does not block."
          : "改用 changes_requested，或者下调不阻塞的发现的级别。",
      );
    if (verdict === "changes_requested" && !findings.length)
      throw new CommandError(
        "bad_args",
        en
          ? "changes_requested needs at least one finding saying what to change."
          : "changes_requested 至少要有一条发现，写明要改什么。",
        commandUsage(reviewVerdict.descriptor),
      );
    const taskId = optionalStr(args.task) ?? ctx.taskId;
    if (!taskId)
      throw new CommandError("no_task", text.errors.noTaskForRun, text.hints.noTaskForRun);
    try {
      const { candidateRunId } = await record(taskId, {
        agentId: ctx.agentId,
        runId: ctx.runId,
        verdict,
        summary,
        findings,
      });
      // The Run's own summary is its verdict, the way a worker's is its `task_done` summary.
      ctx.deps.bridge.declareSummary(ctx.runId, summary);
      return {
        ok: true,
        candidateRunId,
        verdict,
        blocking: findings.filter((f) => f.severity === "blocking").length,
      };
    } catch (error) {
      if (error instanceof Error && error.message === "NO_PENDING_CANDIDATE")
        throw new CommandError(
          "no_candidate",
          en
            ? `Task ${taskId} has no candidate waiting for review.`
            : `任务 ${taskId} 没有等待审查的候选。`,
          en ? "Review only a task whose status is review." : "只审查状态是 review 的任务。",
        );
      throw error;
    }
  },
});

export const reviewCommands: readonly Command[] = [reviewVerdict];
