import { IconChevronRight } from "@tabler/icons-react";
import { memo, useState } from "react";

import { CliMark } from "../../../components/brand.js";
import { ErrorCard } from "../../../components/error-card.js";
import { Markdown } from "../../../components/markdown.js";
import { MessageActions, ReplyActions } from "../../../components/message-actions.js";
import { RunFileCard } from "../../../components/run-file-card.js";
import { AgentAvatar } from "../../../components/primitives.js";
import type { Event, RunMark } from "../../../data/model.js";
import { cn } from "../../../lib/cn.js";
import { msg } from "../../../lib/i18n.js";
import { useStore } from "../../../store.js";
import { useRefLinks } from "../refs.js";

import { AskCard } from "./ask-card.js";
import { FileDiff } from "./file-diff.js";
import { ToolGroup } from "./tool-group.js";

const MARK_TEXT: { [K in RunMark]: string } = {
  start: "text-text-3",
  turn: "text-text-4",
  waiting: "text-amber",
  review: "text-purple",
  stopped: "text-text-3",
  failed: "text-red",
  interrupted: "text-red",
};

/** One event of a conversation, in the single column of 32 §12.5. */
export const EventView = memo(function EventView({
  e,
  live,
  readOnly = false,
}: {
  e: Event;
  live: boolean;
  readOnly?: boolean;
}) {
  const s = useStore();
  const refs = useRefLinks();
  if (e.kind === "agent") {
    const a = s.helpers.agentById(e.who);
    return (
      <div className="group/msg flex min-w-0 gap-2.5">
        <AgentAvatar agent={a} size={24} />
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2 text-[12px] text-text-3">
            <span className="min-w-0 truncate font-medium text-text-1">{a?.name}</span>
            {a && <CliMark runtime={a.runtime} size={13} />}
            <span className="shrink-0">{e.at}</span>
          </div>
          {/* while streaming, the blinking caret trails the text: the markdown box shrinks to fit so it lands right after the last line */}
          <div className={cn("min-w-0", e.live && live && "caret [&>div]:inline-block")}>
            <Markdown content={e.text} compact refs={refs} />
          </div>
          {!(e.live && live) && <ReplyActions text={e.text} />}
        </div>
      </div>
    );
  }
  if (e.kind === "me")
    return (
      <div className="group/msg flex items-center justify-end gap-1">
        <MessageActions text={e.text} at={e.at} />
        <div className="min-w-0 max-w-[82%] rounded-2xl bg-block px-3.5 py-2">
          <Markdown content={e.text} compact />
        </div>
      </div>
    );
  if (e.kind === "file")
    return (
      <RunFileCard
        runId={e.runId}
        file={e.file}
        className={e.file.role === "agent" ? "ml-[34px]" : ""}
      />
    );
  if (e.kind === "system") return <SystemLine e={e} readOnly={readOnly} />;
  if (e.kind === "tools") return <ToolGroup items={e.items} rows={e.rows} />;
  if (e.kind === "diff") return <FileDiff e={e} />;
  if (e.kind === "reasoning") return <Thought text={e.text} />;
  // What the run cost belongs in the footer, not in the conversation.
  if (e.kind === "usage") return null;
  if (e.kind === "note") return <p className="ml-[34px] text-[12px] text-text-3">{e.text}</p>;
  if (e.kind === "divider") {
    if (e.mark === "failed") return <ErrorCard text={e.text} className="ml-[34px]" />;
    return (
      <div className={cn("ml-[34px] flex items-center gap-3 text-[11px]", MARK_TEXT[e.mark])}>
        <span className="h-px flex-1 bg-line-1" />
        <span className="min-w-0 truncate" title={e.text}>
          {e.text}
        </span>
        <span className="h-px flex-1 bg-line-1" />
      </div>
    );
  }
  return <AskCard e={e} readOnly={readOnly} />;
});

/**
 * What the Host wrote for the agent (32 §8.2). The write already happened —
 * the file is in git — so the only decision left is to take it back.
 */
export function SystemLine({
  e,
  readOnly = false,
}: {
  e: Extract<Event, { kind: "system" }>;
  readOnly?: boolean;
}) {
  const s = useStore();
  const [undone, setUndone] = useState(false);
  const [reverting, setReverting] = useState(false);
  return (
    <div className="ml-[34px] flex min-w-0 items-center gap-2 text-[12px] text-text-3">
      <span className="min-w-0 truncate" title={e.text}>
        {e.text}
      </span>
      {e.changeId && !readOnly && (
        <button
          type="button"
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
          className="h-6 shrink-0 whitespace-nowrap rounded-md px-1.5 text-[11.5px] text-text-2 hover:bg-hover hover:text-text-1 disabled:text-text-4"
        >
          {msg("撤销")}
        </button>
      )}
      <span className="flex-1" />
      <span className="shrink-0">{e.at}</span>
    </div>
  );
}

/** Long reasoning stays one line until asked for; the count says how much is behind it. */
function Thought({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="-mt-2 ml-[34px] min-w-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-6 max-w-full items-center gap-1.5 rounded px-1.5 text-[11.5px] text-text-3 hover:bg-hover hover:text-text-2"
      >
        <IconChevronRight
          size={13}
          className={cn("shrink-0 transition-transform", open && "rotate-90")}
        />
        <span className="truncate">{msg("思考 · {0} 字", text.length)}</span>
      </button>
      {open && (
        <p className="mt-1 px-1.5 text-[12px] leading-[1.6] whitespace-pre-wrap text-text-3">
          {text}
        </p>
      )}
    </div>
  );
}
