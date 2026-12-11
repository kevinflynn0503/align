import { IconFileText, IconUser } from "@tabler/icons-react";

import { AgentAvatar, StatusDot } from "../primitives.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import {
  type BoardEntry,
  type BoardEntryKind,
  formatClockTime,
  formatRelativeTime,
  useStore,
} from "../../store.js";
import { useOpenRef } from "../../shell/open-ref.js";

const KIND_BADGE: Record<BoardEntryKind, string> = {
  progress: "bg-tint-blue text-blue",
  decision: "bg-tint-purple text-purple",
  blocker: "bg-tint-red text-red",
  handoff: "bg-tint-amber text-amber",
  digest: "bg-tint-green text-green",
};

export function boardKindLabel(kind: BoardEntryKind): string {
  switch (kind) {
    case "decision":
      return msg("决定");
    case "blocker":
      return msg("阻塞");
    case "handoff":
      return msg("交接");
    case "digest":
      return msg("汇合");
    default:
      return kind;
  }
}

/** One coordination record: who, what kind, which task, when — then the summary and its refs. */
export function BoardEntryCard({ entry }: { entry: BoardEntry }) {
  const s = useStore();
  const author = entry.authorAgentId ? s.helpers.agentById(entry.authorAgentId) : undefined;
  const linkedTask = entry.taskId ? s.helpers.taskById(entry.taskId) : undefined;

  const openRef = useOpenRef();

  return (
    <article className="flex min-w-0 flex-col gap-2 rounded-lg border border-line-1 bg-panel px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        {author ? (
          <AgentAvatar agent={author} size={18} badge={false} />
        ) : (
          <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-panel-2 text-text-3">
            <IconUser size={11} />
          </span>
        )}
        <span className="min-w-0 shrink truncate text-[12.5px] font-medium text-text-1">
          {author?.name ?? msg("成员")}
        </span>
        <span
          className={cn(
            "inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium",
            KIND_BADGE[entry.kind],
          )}
        >
          {boardKindLabel(entry.kind)}
        </span>
        {linkedTask && (
          <button
            type="button"
            onClick={() => s.open({ kind: "task", id: linkedTask.id, tab: "detail" })}
            className="inline-flex h-5 min-w-0 cursor-pointer items-center gap-1 rounded-md bg-panel-2 px-1.5 text-[11px] text-text-2 hover:bg-hover hover:text-text-1"
          >
            <StatusDot status={linkedTask.status} />
            <span className="min-w-0 truncate">{linkedTask.title}</span>
          </button>
        )}
        <span className="flex-1" />
        <span
          className="shrink-0 whitespace-nowrap font-mono text-[11px] text-text-3"
          title={formatClockTime(entry.createdAt)}
        >
          {formatRelativeTime(entry.createdAt)}
        </span>
      </div>

      <p className="whitespace-pre-wrap break-words text-[13px] leading-[1.6] text-text-1">
        {entry.summary}
      </p>

      {entry.refs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {entry.refs.map((ref) => (
            <button
              key={ref}
              type="button"
              onClick={() => openRef(ref)}
              title={ref}
              className="inline-flex h-6 max-w-full shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md bg-panel-2 px-2 font-mono text-[11px] text-text-2 hover:bg-hover hover:text-text-1"
            >
              <IconFileText size={11.5} className="shrink-0 text-text-3" />
              <span className="min-w-0 max-w-[280px] truncate">{ref}</span>
            </button>
          ))}
        </div>
      )}
    </article>
  );
}
