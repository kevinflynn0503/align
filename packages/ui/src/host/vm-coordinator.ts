import type { RunOutcome, TimelineEvent } from "@align/contracts";

import type { CoordinatorEvent } from "../data/model.js";
import { msg } from "../lib/i18n.js";

import { buildTranscript } from "./transcript.js";
import { hm } from "./vm.js";

const MODEL_OR_VERSION_ERROR = /invalid_request_error|requires a newer version|status.?400/i;

/** Translate a terminal coordinator Run into one user-facing conversation line. */
export function coordinatorStatusText(
  outcome: RunOutcome,
  summary: string | undefined,
  hasReply: boolean,
): string | null {
  switch (outcome) {
    case "failed":
      return msg(
        "总负责失败：{0}",
        summary && MODEL_OR_VERSION_ERROR.test(summary)
          ? msg("CLI 返回了模型或版本错误，请在 Agent 设置里更换模型或升级 CLI。")
          : summary || msg("请检查 CLI 连接后重试。"),
      );
    case "waiting_human":
      return msg("总负责正在等待你的处理。");
    case "stopped":
      // The send button turning back from stop already says so.
      return null;
    case "interrupted":
      return msg("这次对话被中断；可以重新发送。");
    case "done":
      return hasReply ? null : msg("总负责没有返回内容；可以重新发送。");
    default:
      return null;
  }
}

/**
 * One coordinator Run as conversation entries, from the shared transcript. The
 * coordinator screen is a conversation, not a trace: reasoning, turns, tokens
 * and file changes belong to the task drawer (32 §12.1).
 *
 * `answered`: something outside the stream already answered (a proposal), so
 * an empty `done` is not "no content". `progress`: who the Host's narration
 * reads as — a system line, or the coordinator's own words (onboarding).
 */
export function coordinatorEvents(
  events: readonly TimelineEvent[],
  {
    runId,
    live,
    answered = false,
    progress = "system",
  }: { runId: string; live: boolean; answered?: boolean; progress?: "system" | "coordinator" },
): CoordinatorEvent[] {
  const out: CoordinatorEvent[] = [];
  let hasReply = false;
  const pendingAsk = () => out.some((x) => x.kind === "ask" && !x.resolved);
  for (const item of buildTranscript(events, { ended: !live })) {
    const common = { key: `${runId}#${item.index}`, at: hm(item.at), time: item.at, runId };
    switch (item.kind) {
      case "tools":
        out.push({
          kind: "tools",
          ...common,
          key: `${runId}#tools:${item.index}`,
          items: item.calls,
          rows: item.rows,
        });
        break;
      case "ask":
        out.push({
          kind: "ask",
          key: `ask:${item.id}`,
          at: hm(item.at),
          runId,
          id: item.id,
          title: item.title,
          why: item.why,
          options: item.options,
          ...(item.resolved ? { resolved: item.resolved } : {}),
          ...(item.resolvedAt ? { resolvedAt: hm(item.resolvedAt) } : {}),
        });
        break;
      case "message":
        if (item.role === "human") {
          hasReply = false;
          out.push({ kind: "me", ...common, text: item.text });
        } else if (item.role === "system")
          out.push({
            kind: "system",
            ...common,
            text: item.text,
            ...(item.changeId ? { changeId: item.changeId } : {}),
          });
        else {
          out.push({
            kind: "coordinator",
            ...common,
            text: item.text,
            live: live && item.last === events.length - 1,
          });
          hasReply = true;
        }
        break;
      case "progress":
        out.push({ kind: progress, ...common, text: item.text });
        break;
      case "file":
        out.push({ kind: "file", ...common, file: item.file });
        break;
      case "error": {
        const text = coordinatorStatusText("failed", item.text || undefined, hasReply)!;
        const raw = MODEL_OR_VERSION_ERROR.test(item.text) ? { error: item.text } : {};
        out.push({ kind: "system", ...common, text, ...raw, isError: true });
        break;
      }
      case "event": {
        const e = item.event;
        if (e.kind !== "status" || e.outcome === "running") break;
        // An ask card already on screen speaks for a waiting Run.
        if (e.outcome === "waiting_human" && pendingAsk()) break;
        // A Run can end without an agent message (CLI unavailable, empty turn,
        // cancellation): keep that in the conversation so a send never looks ignored.
        const text = coordinatorStatusText(e.outcome, e.summary, hasReply || answered);
        if (text) out.push({ kind: "system", ...common, text });
        break;
      }
    }
  }
  return out;
}
