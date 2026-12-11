import type { InboxItem, TimelineEvent } from "@align/contracts";

import type { RunFile, ToolCall, ToolRow } from "../data/model.js";
import { msg } from "../lib/i18n.js";

import { toolCall } from "./vm-tools.js";

/*
 * One Run's events → its transcript, the one conversion every reader of a Run
 * shares (the task drawer, the coordinator conversation, onboarding). The
 * rules are Multica's (task-transcript build-timeline / build-steps):
 *
 * - the stream order is the sequence (a `TimelineEvent` carries no seq of its own);
 * - adjacent agent text fragments join, and so do adjacent thinking fragments,
 *   with no separator — the split is only the runtime's flush timing;
 * - a tool's start and its result pair by call id, the later status winning,
 *   wherever the result lands in the stream;
 * - a run of `FOLD_AT`+ consecutive calls of the same tool folds into one group
 *   row; a shell call never folds;
 * - a failed end stays an error item of its own;
 * - a call still running once the Run has ended was stopped.
 *
 * Each reader then maps these items to its own presentation.
 */

/** How many consecutive same-tool calls fold into one row: two reads are two lines, five are one act. */
export const FOLD_AT = 3;

type Pass<K extends TimelineEvent["kind"]> = Extract<TimelineEvent, { kind: K }>;

/** `index`: the position of the first source event, stable while later fragments join it. */
export type TranscriptItem = { index: number; last: number; at: string } & (
  | { kind: "message"; role: "agent" | "human" | "system"; text: string; changeId?: string }
  | { kind: "thinking"; text: string }
  | { kind: "tools"; calls: ToolCall[]; rows: ToolRow[] }
  | {
      kind: "ask";
      id: string;
      title: string;
      why: string;
      options: string[];
      resolved?: string;
      /** ISO time of the answer. */
      resolvedAt?: string;
    }
  /**
   * The runtime reported a failure, or the Run ended in one (`ended`); `text`
   * is what was said about it.
   */
  | { kind: "error"; text: string; ended: boolean }
  /** The Host narrating (`progress`) or an inbox item that is not a question. */
  | { kind: "progress" | "note"; text: string }
  /** A file the person attached or the agent handed over. */
  | { kind: "file"; file: RunFile }
  | { kind: "event"; event: Pass<"diff" | "turn" | "status" | "review" | "usage"> }
);

/** An inbox question as an ask, unanswered. */
export function askOf(item: Extract<InboxItem, { kind: "question" }>) {
  return { id: item.id, title: item.title, why: item.body, options: [...item.options] };
}

export const answeredText = (answer: string) => msg("你的回答：{0}", answer);

type Step =
  | { kind: "call"; index: number; at: string; id: string; shell: boolean }
  | Exclude<TranscriptItem, { kind: "tools" }>;

const truncated = (e: Pass<"tool">) =>
  "outputTruncated" in e && (e as { outputTruncated?: unknown }).outputTruncated === true;

export function buildTranscript(
  events: readonly TimelineEvent[],
  { ended }: { ended: boolean },
): TranscriptItem[] {
  const calls = new Map<string, ToolCall>();
  const steps: Step[] = [];
  /** The last step that is not a usage report: usage never breaks two fragments apart. */
  const tail = () => {
    for (let i = steps.length - 1; i >= 0; i--) {
      const s = steps[i]!;
      if (!(s.kind === "event" && s.event.kind === "usage")) return s;
    }
    return undefined;
  };
  events.forEach((e, index) => {
    const base = { index, last: index, at: e.at };
    switch (e.kind) {
      case "tool": {
        const prior = calls.get(e.id);
        const next = { ...toolCall(e), ...(truncated(e) ? { outputTruncated: true } : {}) };
        if (prior) {
          calls.set(e.id, {
            ...prior,
            ...next,
            name: next.name || prior.name,
            summary: next.summary || prior.summary,
            input: next.input || prior.input,
          });
          return;
        }
        calls.set(e.id, next);
        const shell =
          e.category === "bash" ||
          typeof e.input === "string" ||
          typeof (e.input as { command?: unknown } | null)?.command === "string";
        steps.push({ kind: "call", ...base, id: e.id, shell });
        return;
      }
      case "message": {
        const prev = tail();
        if (e.role === "agent" && prev?.kind === "message" && prev.role === "agent") {
          prev.text += e.text;
          prev.last = index;
          return;
        }
        steps.push({
          kind: "message",
          ...base,
          role: e.role,
          text: e.text,
          ...(e.changeId ? { changeId: e.changeId } : {}),
        });
        return;
      }
      case "reasoning": {
        const prev = tail();
        if (prev?.kind === "thinking") {
          prev.text += e.text;
          prev.last = index;
          return;
        }
        steps.push({ kind: "thinking", ...base, text: e.text });
        return;
      }
      case "inbox":
        if (e.item.kind === "question") steps.push({ kind: "ask", ...base, ...askOf(e.item) });
        else steps.push({ kind: "note", ...base, text: e.item.title });
        return;
      case "inbox_resolved": {
        // the "waiting" end that followed the question is stale once it is answered
        const prev = steps.at(-1);
        if (prev?.kind === "event" && prev.event.kind === "status") {
          if (prev.event.outcome === "waiting_human") steps.pop();
        }
        for (let i = steps.length - 1; i >= 0; i--) {
          const s = steps[i]!;
          if (s.kind === "ask" && s.id === e.itemId) {
            s.resolved = answeredText(e.answer);
            s.resolvedAt = e.at;
            break;
          }
        }
        return;
      }
      case "progress":
        steps.push({ kind: "progress", ...base, text: e.text });
        return;
      case "file":
        steps.push({
          kind: "file",
          ...base,
          file: {
            role: e.role,
            name: e.name,
            path: e.path,
            contentType: e.contentType,
            size: e.size,
          },
        });
        return;
      case "error":
        steps.push({ kind: "error", ...base, text: e.text, ended: false });
        return;
      case "status": {
        if (e.outcome !== "failed") {
          steps.push({ kind: "event", ...base, event: e });
          return;
        }
        // a failure the runtime already reported on its own stays one error item
        const text = e.summary ?? "";
        const prev = tail();
        if (prev?.kind === "error" && !prev.ended && (!text || prev.text === text)) {
          prev.last = index;
          prev.ended = true;
          return;
        }
        steps.push({ kind: "error", ...base, text, ended: true });
        return;
      }
      default:
        steps.push({ kind: "event", ...base, event: e });
    }
  });

  const out: TranscriptItem[] = [];
  let block: Extract<Step, { kind: "call" }>[] = [];
  const flush = () => {
    if (!block.length) return;
    const first = block[0]!;
    const shown = block.map((s) => {
      const call = calls.get(s.id)!;
      return ended && call.status === "running" ? { ...call, status: "stopped" as const } : call;
    });
    out.push({
      kind: "tools",
      index: first.index,
      last: block.at(-1)!.index,
      at: first.at,
      calls: shown,
      rows: foldRows(shown, block),
    });
    block = [];
  };
  for (const s of steps) {
    if (s.kind === "call") {
      block.push(s);
      continue;
    }
    // usage reports sit between calls without splitting their block
    if (s.kind === "event" && s.event.kind === "usage" && block.length) {
      out.push(s);
      continue;
    }
    flush();
    out.push(s);
  }
  flush();
  return out;
}

function foldRows(calls: ToolCall[], steps: { shell: boolean }[]): ToolRow[] {
  const rows: ToolRow[] = [];
  let run: ToolCall[] = [];
  const close = () => {
    if (run.length >= FOLD_AT)
      rows.push({ kind: "group", name: run[0]!.name, tool: run[0]!.tool, calls: run });
    else rows.push(...run.map((call) => ({ kind: "call" as const, call })));
    run = [];
  };
  calls.forEach((call, i) => {
    if (steps[i]!.shell) {
      close();
      rows.push({ kind: "call", call });
      return;
    }
    if (run.length && run[0]!.name !== call.name) close();
    run.push(call);
  });
  close();
  return rows;
}
