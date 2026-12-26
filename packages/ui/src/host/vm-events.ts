import type { RunOutcome, TimelineEvent } from "@align/contracts";

import type { Event, RunMark } from "../data/model.js";
import { msg } from "../lib/i18n.js";

import { hm } from "./vm.js";
import { buildTranscript, type TranscriptItem } from "./transcript.js";
import { rejectDeliveryText } from "../lib/reject-delivery.js";

/* ── run events → conversation (32 §12.5) ─────────────────────────────── */

/**
 * The Run one slice of events belongs to, as the conversation names it (32
 * §12.5 `run started`): its ordinal on the Task, the Agent, and — for the latest
 * Run only — what it actually ran with. `outcome` is the record's word; a closed
 * Run whose events never said goodbye was interrupted.
 */
export interface RunInfo {
  /** The Run these events belong to; files on its timeline are read through it. */
  runId: string;
  agentId: string;
  agentName: string;
  n: number;
  model?: string | undefined;
  effort?: string | undefined;
  live: boolean;
  outcome?: RunOutcome | undefined;
}

function startDivider(run: RunInfo): Event {
  const tail = [run.model, run.effort].filter(Boolean).join(" · ");
  const text = msg("执行 #{0} 开始 · {1}", run.n, run.agentName);
  return { kind: "divider", mark: "start", text: tail ? `${text} · ${tail}` : text };
}

const END_MARK: { [K in Exclude<RunOutcome, "running">]: RunMark } = {
  waiting_human: "waiting",
  done: "review",
  failed: "failed",
  stopped: "stopped",
  interrupted: "interrupted",
};

function endText(outcome: Exclude<RunOutcome, "running" | "failed">, summary?: string): string {
  switch (outcome) {
    case "waiting_human":
      return msg("等你处理");
    case "done":
      return msg("执行结束 · 待审查");
    case "interrupted":
      return msg("执行中断");
    default:
      return summary ? `${msg("已停止")} · ${summary}` : msg("已停止");
  }
}

/** One `message` event, by who said it; the Host's own writes carry their undo. */
function messageEvent(e: Extract<TranscriptItem, { kind: "message" }>, agentId: string): Event {
  if (e.role === "human") return { kind: "me", at: hm(e.at), text: e.text };
  if (e.role === "system")
    return {
      kind: "system",
      at: hm(e.at),
      text: e.text,
      ...(e.changeId ? { changeId: e.changeId } : {}),
    };
  return { kind: "agent", who: agentId, at: hm(e.at), text: e.text };
}

const reviewText = (e: Extract<TimelineEvent, { kind: "review" }>) => {
  if (e.decision === "merged") return msg("你已合并这次改动");
  const said = e.reason ? msg("你已打回：{0}", e.reason) : msg("你已打回这次改动");
  return e.delivery ? `${said} · ${rejectDeliveryText(e.delivery)}` : said;
};

/** The task drawer's run timeline: the shared transcript, with run dividers around it. */
export function toEvents(events: readonly TimelineEvent[], run: RunInfo): Event[] {
  const out: Event[] = [];
  if (events.length === 0) return out;
  out.push(startDivider(run));
  // A single-turn Run needs no turn dividers; only a Run that was spoken to again does.
  const turns = events.filter((e) => e.kind === "turn" && e.phase === "started").length;
  let seenTurns = 0;
  let closed = false;
  for (const item of buildTranscript(events, { ended: !run.live })) {
    switch (item.kind) {
      case "message":
        out.push(messageEvent(item, run.agentId));
        break;
      case "thinking":
        out.push({ kind: "reasoning", text: item.text });
        break;
      case "tools":
        out.push({ kind: "tools", items: item.calls, rows: item.rows });
        break;
      case "ask":
        out.push({
          kind: "ask",
          id: item.id,
          title: item.title,
          why: item.why,
          options: item.options,
          ...(item.resolved ? { resolved: item.resolved } : {}),
          ...(item.resolvedAt ? { resolvedAt: hm(item.resolvedAt) } : {}),
        });
        break;
      case "progress":
      case "note":
        out.push({ kind: "note", text: item.text });
        break;
      case "file":
        out.push({ kind: "file", at: hm(item.at), file: item.file, runId: run.runId });
        break;
      case "error":
        out.push({
          kind: "divider",
          mark: "failed",
          text: item.text ? msg("失败：{0}", item.text) : msg("失败"),
        });
        if (item.ended) closed = true;
        break;
      case "event": {
        const e = item.event;
        if (e.kind === "usage")
          out.push({
            kind: "usage",
            inputTokens: e.inputTokens,
            outputTokens: e.outputTokens,
            ...(e.basis === undefined ? {} : { basis: e.basis }),
            ...(e.turn === undefined ? {} : { turn: e.turn }),
            ...(e.costUsd === undefined ? {} : { costUsd: e.costUsd }),
          });
        else if (e.kind === "diff")
          out.push({
            kind: "diff",
            at: hm(e.at),
            path: e.path,
            additions: e.additions,
            deletions: e.deletions,
            ...(e.patch ? { patch: e.patch } : {}),
          });
        else if (e.kind === "turn") {
          if (e.phase === "started" && ++seenTurns > 1 && turns > 1)
            out.push({ kind: "divider", mark: "turn", text: msg("第 {0} 轮", seenTurns) });
        } else if (e.kind === "review")
          out.push({ kind: "system", at: hm(e.at), text: reviewText(e) });
        else if (e.kind === "status" && e.outcome !== "running" && e.outcome !== "failed") {
          out.push({
            kind: "divider",
            mark: END_MARK[e.outcome],
            text: endText(e.outcome, e.summary),
          });
          if (e.outcome !== "waiting_human") closed = true;
        }
        break;
      }
    }
  }
  // the record says the Run is over but nothing on the wire said so: the process went away
  if (!closed && (run.outcome === "stopped" || run.outcome === "failed"))
    out.push({ kind: "divider", mark: "interrupted", text: msg("执行中断") });
  if (run.live) {
    for (let i = out.length - 1; i >= 0; i--) {
      const x = out[i]!;
      if (x.kind === "agent") {
        x.live = true;
        break;
      }
      if (x.kind === "me" || x.kind === "ask") break;
    }
  }
  return out;
}
