import type { WorkAssignee } from "@align/contracts";
import {
  IconArrowRight,
  IconCheck,
  IconFileText,
  IconGitMerge,
  IconUser,
} from "@tabler/icons-react";
import { type ReactNode, useMemo, useState } from "react";

import { AgentAvatar } from "../primitives.js";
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
import { timeline } from "./timeline.js";

const KIND_BADGE: Record<BoardEntryKind, string> = {
  progress: "bg-tint-blue text-blue",
  decision: "bg-tint-purple text-purple",
  blocker: "bg-tint-red text-red",
  handoff: "bg-tint-blue text-blue",
  completed: "bg-tint-green text-green",
  digest: "bg-panel-2 text-text-2",
};

export function boardKindLabel(kind: BoardEntryKind): string {
  switch (kind) {
    case "decision":
      return msg("决定");
    case "blocker":
      return msg("阻塞");
    case "handoff":
      return msg("交接");
    case "completed":
      return msg("已完成");
    case "digest":
      return msg("汇合");
    default:
      return kind;
  }
}

const tones = ["text-purple", "text-green", "text-amber", "text-blue"];
const x = (lane: number) => 16 + lane * 42;
type Row = ReturnType<typeof timeline>["rows"][number];

function Tracks({
  row,
  index,
  lanes,
  reverse,
  focus,
}: {
  row: Row;
  index: number;
  lanes: number;
  reverse: boolean;
  focus: string | null;
}) {
  const width = x(lanes) + 16;
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} 100`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      fill="none"
      strokeWidth={1.5}
      stroke="currentColor"
    >
      <g transform={reverse ? "translate(0 100) scale(1 -1)" : undefined}>
        <path
          d={index === 0 && !row.lane ? "M16 50V100" : "M16 0V100"}
          className="text-purple opacity-45"
          vectorEffect="non-scaling-stroke"
        />
        {row.lines.map((line) => {
          const cx = x(line.lane);
          const start = line.start === index;
          const last = line.end === index;
          const head = start ? `M16 0 C16 23 ${cx} 8 ${cx} 35 V50` : `M${cx} 0V50`;
          const tail = last ? (line.completed ? `C${cx} 88 16 72 16 100` : "") : "V100";
          return (
            <g
              key={line.taskId}
              className={cn(
                tones[line.lane],
                focus === line.taskId ? "opacity-100" : focus ? "opacity-30" : "opacity-70",
              )}
            >
              <path d={head + tail} vectorEffect="non-scaling-stroke" />
              {last && !line.completed && (
                <path d={`M${cx} 50V90`} strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
              )}
              {!last && <path d={`M${cx - 3} 92 l3 4 3 -4`} vectorEffect="non-scaling-stroke" />}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

export function BoardTimeline({
  entries,
  reverse = false,
  compact = false,
  filtered = false,
}: {
  entries: readonly BoardEntry[];
  reverse?: boolean;
  compact?: boolean;
  filtered?: boolean;
}) {
  const { rows, lanes } = useMemo(
    () => timeline(entries, compact || filtered),
    [entries, compact, filtered],
  );
  const [focus, setFocus] = useState<string | null>(null);
  return (
    <div
      className="flex min-w-0 flex-col"
      onMouseLeave={() => setFocus(null)}
      onBlur={() => setFocus(null)}
    >
      {(reverse ? rows.toReversed() : rows).map((row, i) => (
        <article
          key={row.entry.id}
          onMouseEnter={() => setFocus(row.entry.taskId ?? null)}
          onFocus={() => setFocus(row.entry.taskId ?? null)}
          className={cn(
            "flex min-w-0 gap-3 rounded-lg px-1.5",
            focus && row.entry.taskId === focus && "bg-hover",
          )}
        >
          <RecordBody row={row} compact={compact} lanes={lanes} expanded={filtered || compact}>
            <Tracks
              row={row}
              index={reverse ? rows.length - i - 1 : i}
              lanes={lanes}
              reverse={reverse}
              focus={focus}
            />
          </RecordBody>
        </article>
      ))}
    </div>
  );
}

function RecordBody({
  row,
  compact,
  lanes,
  expanded,
  children,
}: {
  children: ReactNode;
  row: Row;
  compact: boolean;
  lanes: number;
  expanded: boolean;
}) {
  const { entry, lane } = row;
  const s = useStore();
  const openRef = useOpenRef();
  const id = entry.taskId ?? (entry.scopeType === "task" ? entry.scopeId : null);
  const task = id ? s.helpers.taskById(id) : undefined;
  const refs = entry.refs.filter((ref) => !task || ref !== task.id);
  const owner = entry.transition?.to;
  const author = s.helpers.agentById(owner ?? entry.authorAgentId);
  const name = (who: WorkAssignee) =>
    who.kind === "person"
      ? (s.people.find((p) => p.id === who.id)?.name ?? who.id)
      : (s.helpers.agentById(who)?.name ?? who.id);
  const from = entry.kind === "handoff" && entry.transition?.from;
  const first = entry.kind === "handoff" && owner && !from;
  const digest = entry.kind === "digest";
  const label = owner ? name(owner) : (author?.name ?? entry.authorAgentId ?? msg("成员"));
  const summary = task?.title === entry.summary ? "" : entry.summary;
  return (
    <>
      <div className="relative shrink-0" style={{ width: x(lanes) + 16 }}>
        {children}
        <span
          aria-hidden="true"
          className="absolute top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full bg-panel"
          style={{ left: x(lane) - 14 }}
        >
          {digest ? (
            <IconGitMerge className="text-purple" size={17} />
          ) : author ? (
            <AgentAvatar agent={author} size={26} badge={false} />
          ) : (
            <span className="grid size-6 place-items-center rounded-full bg-panel-2 text-text-3">
              <IconUser size={15} />
            </span>
          )}
          {entry.kind === "completed" && (
            <span className="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full bg-green text-panel">
              <IconCheck size={11} stroke={3} />
            </span>
          )}
        </span>
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col justify-center gap-1 pr-1",
          compact ? "py-3" : "py-2",
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {from && owner && (
            <>
              <span
                className="min-w-0 truncate text-[13px] font-medium text-text-1"
                title={name(from)}
              >
                {name(from)}
              </span>
              <IconArrowRight
                aria-label={msg("交接给")}
                size={14}
                className="shrink-0 text-text-3"
              />
            </>
          )}
          <span className="min-w-0 truncate text-[13px] font-medium text-text-1" title={label}>
            {label}
          </span>
          <span
            className={cn(
              "inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium",
              KIND_BADGE[entry.kind],
            )}
          >
            {first ? msg("指派") : boardKindLabel(entry.kind)}
          </span>
          <time
            dateTime={entry.createdAt}
            className="ml-auto shrink-0 whitespace-nowrap font-mono text-[11px] text-text-3"
            title={new Date(entry.createdAt).toLocaleString()}
          >
            {new Date(entry.createdAt).toDateString() === new Date().toDateString()
              ? formatClockTime(entry.createdAt)
              : formatRelativeTime(entry.createdAt)}
          </time>
        </div>
        {((!compact && task) || summary) && (
          <div
            className={cn(
              "min-w-0 text-[12.5px] leading-5 text-text-2",
              digest && !expanded ? "truncate" : "whitespace-pre-wrap break-words",
            )}
            title={digest ? summary : undefined}
          >
            {!compact && task && (
              <button
                type="button"
                className="max-w-full min-w-0 cursor-pointer truncate align-bottom font-medium text-text-1 hover:text-purple hover:underline"
                onClick={() => s.open({ kind: "task", id: task.id, tab: "detail" })}
              >
                {task.title}
              </button>
            )}
            {!compact && task && summary && <span className="px-1.5 text-text-3">·</span>}
            {summary && <span>{summary}</span>}
          </div>
        )}
        {refs.length > 0 && (
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {refs.map((ref) => (
              <button
                key={ref}
                type="button"
                onClick={() => openRef(ref)}
                title={ref}
                className="inline-flex h-(--row) max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-md bg-panel-2 px-2 font-mono text-[11px] text-text-2 hover:bg-hover"
              >
                <IconFileText size={12} className="shrink-0" />
                <span className="min-w-0 truncate">{ref}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
