import { IconChevronRight, IconLoader2 } from "@tabler/icons-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";

import type { CoordinatorEvent } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useTurnIndent } from "./messages.js";

/*
 * One turn of the conversation, the way Codex shows it: the person's message,
 * then a work line ("正在处理 · 8 秒" while it runs, "已处理 12 秒" after),
 * then the answer. The steps in between — tool calls, interim notes — fold
 * under the work line once the turn has settled; questions and errors stay
 * in view, and so do the writes the Host made for it (they carry an undo).
 */

export interface WorkLine {
  kind: "work";
  key: string;
  live: boolean;
  startedAt?: string;
  endedAt?: string;
  steps: CoordinatorEvent[];
}

/**
 * One reply of the agent, as one block: its work line (with the folded steps),
 * what stays visible (questions, errors, files, the Host's writes), then the answer.
 */
export interface AgentReply {
  kind: "agent";
  key: string;
  work: WorkLine | null;
  kept: CoordinatorEvent[];
  answer: Extract<CoordinatorEvent, { kind: "coordinator" }> | null;
}

export type ConversationNode = { kind: "event"; event: CoordinatorEvent } | AgentReply;

/** Groups the flat conversation into turns: message → work (folded steps) → what stays visible → answer. */
export function groupTurns(
  events: readonly CoordinatorEvent[],
  liveRunId?: string,
): ConversationNode[] {
  const out: ConversationNode[] = [];
  let turn: { me: Extract<CoordinatorEvent, { kind: "me" }>; body: CoordinatorEvent[] } | null =
    null;
  const lastMe = events.reduce((n, e, i) => (e.kind === "me" ? i : n), -1);
  const close = (last: boolean) => {
    if (!turn) return;
    const { me, body } = turn;
    const answerAt = body.reduce((n, e, i) => (e.kind === "coordinator" ? i : n), -1);
    const answer = answerAt >= 0 ? body[answerAt]! : null;
    const kept = body.filter(
      (e, i) =>
        i !== answerAt &&
        (e.kind === "ask" ||
          e.kind === "plan" ||
          e.kind === "file" ||
          (e.kind === "system" && (e.isError || e.changeId))),
    );
    const steps = body.filter((e, i) => i !== answerAt && !kept.includes(e));
    const live =
      last &&
      ((!me.runId && me.key.startsWith("echo:")) || (!!liveRunId && me.runId === liveRunId));
    const times = [...steps, ...(answer ? [answer] : [])]
      .map((e) => ("time" in e ? e.time : undefined))
      .filter((t): t is string => Boolean(t));
    const work: WorkLine | null =
      live || steps.length
        ? {
            kind: "work",
            key: `work:${me.key}`,
            live,
            ...(me.time ? { startedAt: me.time } : {}),
            ...(times.length ? { endedAt: times.at(-1)! } : {}),
            steps,
          }
        : null;
    if (work || kept.length || answer)
      out.push({
        kind: "agent",
        key: `agent:${me.key}`,
        work,
        kept,
        answer: answer?.kind === "coordinator" ? answer : null,
      });
    turn = null;
  };
  events.forEach((e, i) => {
    if (e.kind === "me") {
      close(false);
      out.push({ kind: "event", event: e });
      turn = { me: e, body: [] };
      if (i === lastMe && i === events.length - 1) close(true);
      return;
    }
    // The files a person attached stay with their message, above the work.
    if (e.kind === "file" && e.file.role === "human" && turn && turn.body.length === 0) {
      out.push({ kind: "event", event: e });
      return;
    }
    if (turn) turn.body.push(e);
    else out.push({ kind: "event", event: e });
  });
  if (turn) close(true);
  return out;
}

function seconds(from?: string, to?: string): number | null {
  if (!from) return null;
  const start = Date.parse(from);
  const end = to ? Date.parse(to) : Date.now();
  return Number.isFinite(start) && Number.isFinite(end)
    ? Math.max(0, Math.round((end - start) / 1000))
    : null;
}

function duration(total: number): string {
  if (total < 60) return msg("{0} 秒", total);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return s ? msg("{0} 分 {1} 秒", m, s) : msg("{0} 分", m);
}

/** Ticks once a second while `live`. */
function useNow(live: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  return now;
}

export function TurnWork({
  node,
  renderStep,
}: {
  node: WorkLine;
  renderStep: (event: CoordinatorEvent) => ReactNode;
}) {
  const indent = useTurnIndent();
  const now = useNow(node.live);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? node.live;
  const elapsed = node.live
    ? seconds(node.startedAt, new Date(now).toISOString())
    : seconds(node.startedAt, node.endedAt);
  const foldable = node.steps.length > 0;
  const label = node.live
    ? msg("正在处理")
    : elapsed && elapsed >= 1
      ? msg("已处理 {0}", duration(elapsed))
      : msg("处理完成");
  return (
    <div className={cn(indent, "flex flex-col gap-3")}>
      <button
        type="button"
        disabled={!foldable}
        aria-expanded={foldable ? open : undefined}
        onClick={() => setChosen(!open)}
        className={cn(
          "-ml-1 flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 text-[12.5px] text-text-3",
          foldable && "hover:text-text-1",
        )}
      >
        {node.live && <IconLoader2 size={13} className="animate-spin" aria-hidden />}
        <span className={cn(node.live && "text-text-2")}>{label}</span>
        {node.live && elapsed !== null && elapsed >= 1 && (
          <span className="font-mono text-[11.5px] tabular-nums">{duration(elapsed)}</span>
        )}
        {foldable && (
          <IconChevronRight
            size={12}
            aria-hidden
            className={cn("transition-transform", open && "rotate-90")}
          />
        )}
      </button>
      <AnimatePresence initial={false}>
        {open && foldable && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.2, 0.7, 0.2, 1] }}
            className={cn(
              indent === "ml-10" && "-ml-10",
              "flex flex-col gap-4 overflow-hidden pt-1",
            )}
          >
            {node.steps.map((step) => (
              <div key={step.key}>{renderStep(step)}</div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
