import type { RunOutcome } from "@align/contracts";

import type { Event, ToolKind } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";

/*
 * The turn-level state of a run (32 §12.5 `turn`), read off its conversation:
 * what the agent is doing right now, why it stopped, or that nothing said it
 * stopped. Pure, so the status bar and the Agent workstation share one answer.
 */

export type RunStatus =
  | { kind: "thinking" }
  | { kind: "tool"; tool: ToolKind; detail: string }
  | { kind: "waiting"; title: string }
  | { kind: "review" }
  | { kind: "stopped" }
  | { kind: "failed"; summary: string }
  | { kind: "interrupted" };

export interface RunFacts {
  outcome: RunOutcome;
  summary?: string | null | undefined;
}

/** The events of the latest run: everything after its opening divider. */
export function latestRunEvents(events: readonly Event[]): readonly Event[] {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.kind === "divider" && e.mark === "start") return events.slice(i + 1);
  }
  return events;
}

/** The question the agent is still waiting on, if any. */
function pendingAsk(events: readonly Event[]) {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.kind === "ask") return e.resolved ? undefined : e;
  }
  return undefined;
}

export function deriveRunStatus(events: readonly Event[], run: RunFacts): RunStatus {
  const tail = latestRunEvents(events);
  const closed = tail.some(
    (e) => e.kind === "divider" && (e.mark === "stopped" || e.mark === "failed"),
  );
  switch (run.outcome) {
    case "done":
      return { kind: "review" };
    case "interrupted":
      return { kind: "interrupted" };
    case "stopped":
      return closed ? { kind: "stopped" } : { kind: "interrupted" };
    case "failed":
      return closed || Boolean(run.summary?.trim())
        ? { kind: "failed", summary: run.summary ?? "" }
        : { kind: "interrupted" };
    case "waiting_human":
      return { kind: "waiting", title: pendingAsk(tail)?.title ?? "" };
    case "running": {
      const ask = pendingAsk(tail);
      if (ask) return { kind: "waiting", title: ask.title };
      const last = tail.at(-1);
      if (last?.kind === "tools") {
        const step = last.items.at(-1);
        if (step?.status === "running") {
          return { kind: "tool", tool: step.tool, detail: step.summary };
        }
      }
      return { kind: "thinking" };
    }
  }
}

/** What the run has spent so far, from the latest `usage` of the latest run. */
export function latestUsage(events: readonly Event[]): Extract<Event, { kind: "usage" }> | null {
  const tail = latestRunEvents(events);
  for (let i = tail.length - 1; i >= 0; i--) {
    const e = tail[i]!;
    if (e.kind === "usage") return e;
  }
  return null;
}

export const TOOL_LABEL: { [K in ToolKind]: string } = {
  read: "读取",
  edit: "修改",
  write: "写入",
  bash: "运行",
  search: "搜索",
  web: "联网",
  other: "工具",
};

/** The one line a person reads for a status. */
export function statusText(s: RunStatus): string {
  switch (s.kind) {
    case "thinking":
      return msg("思考中");
    case "tool":
      return `${msg(TOOL_LABEL[s.tool])} ${s.detail} …`;
    case "waiting":
      return s.title ? msg("等你：{0}", s.title) : msg("等你处理");
    case "review":
      return msg("待审查");
    case "stopped":
      return msg("已停止");
    case "failed":
      return s.summary ? msg("失败：{0}", s.summary) : msg("失败");
    case "interrupted":
      return msg("执行中断");
  }
}

/** `m:ss` since `startedAt`, or `h:mm:ss` past an hour. */
export function elapsed(startedAt: string, nowMs = Date.now()): string {
  const t = Date.parse(startedAt);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.floor((nowMs - t) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
