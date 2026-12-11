import { IconSparkles } from "@tabler/icons-react";
import { createContext, useContext, useState, type ReactNode } from "react";

import { ErrorCard } from "../../components/error-card.js";
import { Markdown } from "../../components/markdown.js";
import { MessageActions, ReplyActions } from "../../components/message-actions.js";
import { AgentAvatar, Button } from "../../components/primitives.js";
import { RunFileCard } from "../../components/run-file-card.js";
import type { CoordinatorEvent } from "../../data/model.js";
import { AskCard } from "../../drawer/session/events/ask-card.js";
import { ToolGroup } from "../../drawer/session/events/tool-group.js";
import { useRefLinks } from "../../drawer/session/refs.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";

import { coordinatorOf } from "./who.js";

/**
 * How a conversation is laid out: the coordinator screen indents the agent's
 * side under its avatar; the first-run guide writes everything flush left, like
 * its own lines.
 */
/** Sends a message again; set by the screen that owns the send path. */
export const RetrySend = createContext<((text: string) => void) | undefined>(undefined);
export const TurnLayout = createContext<"indented" | "flush">("indented");
/** The left offset that lines the agent's side up with its message text. */
export function useTurnIndent(): string {
  // `ml-0` also cancels a component's own offset (the tool group's) in the flush layout.
  return useContext(TurnLayout) === "flush" ? "ml-0" : "ml-10";
}

/*
 * One turn of the coordinator's conversation as 32 §12.5 renders it: the
 * person's message as a block, the coordinator's as Markdown under its mark,
 * collapsible tool calls, inline approval/question cards, and what it wrote
 * into `.work/` as a system line with the one decision left.
 */

/** What the coordinator wrote for you, with the one decision left: take it back. */
export function SystemLine({ e }: { e: Extract<CoordinatorEvent, { kind: "system" }> }) {
  const indent = useTurnIndent();
  const s = useStore();
  const [undone, setUndone] = useState(false);
  const [reverting, setReverting] = useState(false);
  const retry = useContext(RetrySend);

  if (e.isError || e.error)
    return (
      <ErrorCard
        text={e.text}
        error={e.error}
        at={e.at}
        onRetry={e.retryText && retry ? () => retry(e.retryText!) : undefined}
        className={indent}
      />
    );

  return (
    <div className={cn(indent, "flex min-w-0 items-center gap-2 text-[12px] text-text-3")}>
      <span className="min-w-0 truncate" title={e.text}>
        {e.text}
      </span>
      {e.changeId && (
        <Button
          variant="ghost"
          size="xs"
          disabled={undone || reverting}
          onClick={() => {
            setReverting(true);
            void s
              .revertChange(e.changeId!)
              .then((ok) => {
                if (ok) setUndone(true);
              })
              .catch(() => {
                setUndone(false);
              })
              .finally(() => setReverting(false));
          }}
        >
          {msg("撤销")}
        </Button>
      )}
      <span className="flex-1" />
      <span className="shrink-0">{e.at}</span>
    </div>
  );
}

function HumanMessage({ text, at }: { text: string; at?: string }) {
  const refs = useRefLinks();
  return (
    <div className="group/msg flex items-center justify-end gap-1">
      <MessageActions text={text} at={at} />
      <div className="min-w-0 max-w-[78%] rounded-2xl bg-block px-4 py-2.5">
        <Markdown content={text} compact refs={refs} />
      </div>
    </div>
  );
}

function CoordinatorMessage({ e }: { e: Extract<CoordinatorEvent, { kind: "coordinator" }> }) {
  const s = useStore();
  const refs = useRefLinks();
  const coordinator = coordinatorOf(s);
  const flush = useContext(TurnLayout) === "flush";
  if (flush)
    return (
      <div className="group/msg min-w-0">
        <div
          className={cn(
            "min-w-0 text-[13.5px]",
            e.live && "caret text-text-3 [&>div]:inline-block",
          )}
        >
          <Markdown content={e.text} compact refs={refs} />
        </div>
        {!e.live && <ReplyActions text={e.text} at={e.at} />}
      </div>
    );
  return (
    <div className="group/msg flex gap-3">
      {coordinator ? (
        <AgentAvatar agent={coordinator} size={28} className="mt-0.5" />
      ) : (
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-purple-bg text-purple">
          <IconSparkles size={15} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2 text-[12px] text-text-3">
          <span className="font-medium text-text-1">{coordinator?.name ?? msg("前台")}</span>
          <span>{e.at}</span>
        </div>
        <div className={cn("min-w-0", e.live && "caret text-text-3 [&>div]:inline-block")}>
          <Markdown content={e.text} compact refs={refs} />
        </div>
        {!e.live && <ReplyActions text={e.text} />}
      </div>
    </div>
  );
}

/**
 * One reply of the agent as one block: under its avatar and name come the work
 * line, what stays visible, and the answer. In the guide (flush) there is no
 * avatar; the block is written flush left like the guide's own lines.
 */
export function AgentBlock({
  at,
  copy,
  children,
}: {
  at?: string | undefined;
  /** The answer's text, once it is final: what the copy button under the block puts on the clipboard. */
  copy?: string | undefined;
  children: ReactNode;
}) {
  const s = useStore();
  const coordinator = coordinatorOf(s);
  const flush = useContext(TurnLayout) === "flush";
  const body = (
    <TurnLayout.Provider value="flush">
      <div className="flex min-w-0 flex-col gap-3">{children}</div>
    </TurnLayout.Provider>
  );
  if (flush)
    return (
      <div className="group/msg min-w-0">
        {body}
        {copy && <ReplyActions text={copy} at={at} />}
      </div>
    );
  return (
    <div className="group/msg flex gap-3">
      {coordinator ? (
        <AgentAvatar agent={coordinator} size={28} className="mt-0.5" />
      ) : (
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-purple-bg text-purple">
          <IconSparkles size={15} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2 text-[12px] text-text-3">
          <span className="font-medium text-text-1">{coordinator?.name ?? msg("前台")}</span>
          {at && <span>{at}</span>}
        </div>
        {body}
        {copy && <ReplyActions text={copy} />}
      </div>
    </div>
  );
}

/** The answer's text inside an agent block. */
export function AnswerText({ e }: { e: Extract<CoordinatorEvent, { kind: "coordinator" }> }) {
  const refs = useRefLinks();
  return (
    <div
      className={cn("min-w-0 text-[13.5px]", e.live && "caret text-text-3 [&>div]:inline-block")}
    >
      <Markdown content={e.text} compact refs={refs} />
    </div>
  );
}

/** Every kind of turn except the plan card, which each screen frames itself. */
export function ConversationTurn({ e }: { e: CoordinatorEvent }) {
  const indent = useTurnIndent();
  if (e.kind === "system") return <SystemLine e={e} />;
  if (e.kind === "me") return <HumanMessage text={e.text} {...(e.at ? { at: e.at } : {})} />;
  if (e.kind === "file")
    return (
      <RunFileCard
        runId={e.runId}
        file={e.file}
        previewSrc={e.preview}
        className={e.file.role === "agent" ? indent : ""}
      />
    );
  if (e.kind === "coordinator") return <CoordinatorMessage e={e} />;
  if (e.kind === "tools") return <ToolGroup items={e.items} rows={e.rows} className={indent} />;
  if (e.kind === "ask") return <AskCard e={e} className={indent} />;
  return null;
}
