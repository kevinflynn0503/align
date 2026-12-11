import type { TurnAttachment } from "@align/contracts";
import { IconCheck } from "@tabler/icons-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { AgentAvatar, Button, NodeMark } from "../../components/primitives.js";
import type { CoordinatorEvent } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { rise, useQuiet } from "../../lib/motion.js";
import { useCoordinatorEvents, useCoordinatorRuns, useStore } from "../../store.js";

import {
  AgentBlock,
  AnswerText,
  ConversationTurn,
  RetrySend,
  TurnLayout,
  useTurnIndent,
} from "./messages.js";
import { groupTurns, TurnWork } from "./turn-work.js";
import { coordinatorOf } from "./who.js";

/** A message the person just sent: `observed` is how many identical ones the stream held before. */
interface Echo {
  id: number;
  text: string;
  observed: number;
  /** The files sent with it, shown as images until the Run records them. */
  files: readonly TurnAttachment[];
}
const echoKey = (e: Echo) => `echo:${e.id}`;

type PlanEvent = Extract<CoordinatorEvent, { kind: "plan" }>;

/** What happened to a plan after the inbox item is gone: kept here, it is not a fact the Host stores. */
interface Outcome {
  at: string;
  text: string;
  error?: string;
  isError?: boolean;
  retryText?: string;
  kind: "system" | "coordinator";
}

/**
 * The coordinator conversation as one state: the turns to show, the send path
 * with its optimistic echo, and the run that is live. The coordinator screen
 * and the first-run guide read the same thing, so both show one conversation.
 */
export function useCoordinatorChat({
  exclude,
}: {
  /** Runs another view already shows (the guide shows onboarding's own planning turns as steps). */
  exclude?: ReadonlySet<string>;
} = {}) {
  const s = useStore();
  const events = useCoordinatorEvents();
  const coordinatorRuns = useCoordinatorRuns(events);
  const activeRun = coordinatorRuns.find((run) => run.live || run.waiting);
  const liveRun = activeRun?.live ? activeRun : undefined;
  const coordinator = coordinatorOf(s);
  const [pending, setPending] = useState<Echo | null>(null);
  // What was sent most recently. It outlives `pending`: once the Run stream carries the
  // recorded message, that message keeps the echo's key so the bubble (and the agent block
  // that hangs off its key) is the same React element before and after, not a swap.
  const [echo, setEcho] = useState<Echo | null>(null);
  const echoes = useRef(0);
  const aliases = useRef(new Map<string, string>());
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  // the echoed request shows immediately; it leaves once the run stream carries it
  useEffect(() => {
    if (!pending) return;
    const recorded = events.filter((e) => e.kind === "me" && e.text === pending.text).length;
    // Compare with the count from the moment of sending. A previous turn may
    // contain the same sentence; it must not hide this turn's optimistic echo.
    if (recorded > pending.observed) setPending(null);
  }, [events, pending]);
  const fail = (error: string | undefined, retryText: string) => {
    setOutcomes((current) => [
      ...current,
      {
        at: msg("刚刚"),
        text: msg("发送失败，请检查 CLI 连接后重试。"),
        ...(error ? { error } : {}),
        retryText,
        isError: true,
        kind: "system",
      },
    ]);
  };
  const send = async (text: string, attachments: TurnAttachment[] = []): Promise<boolean> => {
    // The composer stays locked until this promise settles. This prevents two
    // clicks from racing before the Host's `runs` notification reaches React.
    if (pending !== null) return false;
    const observed = events.filter((e) => e.kind === "me" && e.text === text).length;
    const sent = { id: ++echoes.current, text, observed, files: attachments };
    setPending(sent);
    setEcho(sent);
    try {
      let hostError: string | undefined;
      const ok = await s.askCoordinator(text, { attachments }, (message) => {
        hostError = message;
      });
      if (ok) {
        s.setChatDraft("");
        return true;
      }
      // The Host rejected the command before it could open a Run. Keep that
      // fact in the conversation so the optimistic echo does not hang forever.
      setPending((current) => (current?.id === sent.id ? null : current));
      setEcho((current) => (current?.id === sent.id ? null : current));
      fail(hostError, text);
      return false;
    } catch (cause) {
      // Actions normally convert Host failures into `false`, but retain the
      // draft if a custom Host rejects before the action wrapper can handle it.
      setPending((current) => (current?.id === sent.id ? null : current));
      setEcho((current) => (current?.id === sent.id ? null : current));
      fail(cause instanceof Error && cause.message ? cause.message : undefined, text);
      return false;
    }
  };
  const accept = async (e: PlanEvent) => {
    const ok = await s.acceptPlan(e.id);
    if (!ok) return;
    setOutcomes((o) => [
      ...o,
      {
        at: msg("刚刚"),
        kind: "coordinator",
        text: e.newNodes.length
          ? msg(
              "已写入 {0} 个任务、{1} 个节点到工作树，负责人按节点继承。可以在「任务」里直接派发。",
              e.items.length,
              e.newNodes.length,
            )
          : msg(
              "已写入 {0} 个任务到工作树，负责人按节点继承。可以在「任务」里直接派发。",
              e.items.length,
            ),
      },
    ]);
  };

  // The send action renders an optimistic echo while the Host opens the Run.
  // As soon as the Run stream contains the recorded human event, use that
  // durable event only. Computing this at render time avoids one paint with
  // two identical bubbles when the stream wins the race with the optimistic
  // state update.
  const recordedEcho = echo
    ? events.filter((e) => e.kind === "me" && e.text === echo.text)[echo.observed]
    : undefined;
  const pendingEcho = echo && !recordedEcho ? echo : null;
  const kept = exclude?.size
    ? events.filter((e) => e.kind === "plan" || !e.runId || !exclude.has(e.runId))
    : events;
  // idempotent per render: the same recorded event always maps to the same echo key
  if (echo && recordedEcho) aliases.current.set(recordedEcho.key, echoKey(echo));
  const shownEvents: readonly CoordinatorEvent[] = aliases.current.size
    ? kept.map((e) => {
        const alias = e.kind === "me" ? aliases.current.get(e.key) : undefined;
        return alias ? { ...e, key: alias } : e;
      })
    : kept;
  const shown: CoordinatorEvent[] = [
    ...shownEvents,
    ...outcomes.map((o, i): CoordinatorEvent =>
      o.kind === "system"
        ? {
            kind: "system",
            key: `outcome:${i}`,
            at: o.at,
            text: o.text,
            ...(o.error ? { error: o.error } : {}),
            ...(o.isError ? { isError: true } : {}),
            ...(o.retryText ? { retryText: o.retryText } : {}),
          }
        : { kind: "coordinator", key: `outcome:${i}`, at: o.at, text: o.text },
    ),
    ...(pendingEcho
      ? [
          { kind: "me" as const, key: echoKey(pendingEcho), at: "", text: pendingEcho.text },
          ...pendingEcho.files.map((file, i): CoordinatorEvent => ({
            kind: "file",
            key: `${echoKey(pendingEcho)}:file:${i}`,
            at: "",
            runId: "",
            preview: file.dataUrl,
            file: {
              role: "human",
              name: file.name,
              path: "",
              contentType: /^data:([^;,]+)/.exec(file.dataUrl)?.[1] ?? "application/octet-stream",
              size: Math.floor((file.dataUrl.length - file.dataUrl.indexOf(",") - 1) * 0.75),
            },
          })),
        ]
      : []),
  ];
  return { s, coordinator, shown, activeRun, liveRun, pending, send, accept };
}

/** The coordinator's proposal as a card: the tasks it would write, and the one decision left. */
function PlanCard({ e, onAccept }: { e: PlanEvent; onAccept: () => void }) {
  const s = useStore();
  const indent = useTurnIndent();
  return (
    <div
      className={cn(indent, "overflow-hidden rounded-xl border border-purple-border bg-purple-bg")}
    >
      <div className="flex items-center gap-2 px-4 py-2.5 text-[12.5px] font-medium">
        {msg("拆解方案 · {0} 个任务", e.items.length)}
        {e.newNodes.length ? msg(" · 新增 {0} 个节点", e.newNodes.length) : ""}
        <span className="flex-1" />
        {e.accepted ? (
          <span className="inline-flex items-center gap-1 text-[12px] font-normal text-green">
            <IconCheck size={14} /> {msg("已写入工作树")}
          </span>
        ) : (
          <span className="text-[12px] font-normal text-text-3">{msg("确认后写入 .work/")}</span>
        )}
      </div>
      <div className="mx-2 mb-2 divide-y divide-line-1 rounded-lg bg-panel">
        {e.items.map((it, j) => {
          const agent =
            s.helpers.agentById(it.assignee) ??
            s.helpers.ownerOf({ assignee: null, node: it.node }).agent;
          return (
            <div key={j} className="flex items-start gap-3 px-3.5 py-3">
              <NodeMark title={it.nodeTitle} size={16} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium">{it.title}</p>
                <p className="mt-0.5 text-[12px] text-text-3">
                  {s.helpers.nodePath(it.node).join(" / ") || it.nodeTitle}
                  {it.acceptance ? msg(" · 验收：{0}", it.acceptance) : ""}
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-text-2">
                <AgentAvatar agent={agent} size={18} />
                {agent?.name ?? msg("待定")}
              </span>
            </div>
          );
        })}
      </div>
      {!e.accepted && (
        <div className="flex items-center gap-2 px-3 pb-3">
          <Button
            variant="primary"
            size="xs"
            onClick={onAccept}
            leftSection={<IconCheck size={13} />}
          >
            {msg("接受并写入")}
          </Button>
          <Button variant="ghost" size="xs" onClick={() => s.resolve(e.id, "dismiss")}>
            {msg("忽略")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The turns of a conversation, grouped the way the coordinator screen shows them. */
export function CoordinatorTurns({
  shown,
  liveRunId,
  accept,
  retry,
  layout = "indented",
}: {
  shown: readonly CoordinatorEvent[];
  liveRunId?: string | undefined;
  accept: (e: PlanEvent) => void | Promise<void>;
  /** Sends a failed message again. */
  retry?: ((text: string) => void) | undefined;
  /** `flush` writes the agent's side flush left, for the first-run guide. */
  layout?: "indented" | "flush";
}) {
  const quiet = useQuiet();
  const renderEvent = (e: CoordinatorEvent) =>
    e.kind === "plan" ? (
      <PlanCard e={e} onAccept={() => void accept(e)} />
    ) : (
      <ConversationTurn e={e} />
    );
  return (
    <RetrySend.Provider value={retry}>
      <TurnLayout.Provider value={layout}>
        <AnimatePresence initial={false}>
          {groupTurns(shown, liveRunId).map((node) => (
            <motion.div
              key={node.kind === "agent" ? node.key : node.event.key}
              data-run={
                node.kind === "event" && node.event.kind !== "plan" ? node.event.runId : undefined
              }
              variants={rise}
              initial={quiet ? false : "hidden"}
              animate="visible"
            >
              {node.kind === "agent" ? (
                <AgentBlock
                  at={node.answer?.at}
                  copy={node.answer && !node.answer.live ? node.answer.text : undefined}
                >
                  {node.work && <TurnWork node={node.work} renderStep={renderEvent} />}
                  {node.kept.map((e) => (
                    <div key={e.key}>{renderEvent(e)}</div>
                  ))}
                  {node.answer && <AnswerText e={node.answer} />}
                </AgentBlock>
              ) : (
                renderEvent(node.event)
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </TurnLayout.Provider>
    </RetrySend.Provider>
  );
}
