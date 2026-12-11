import { Tooltip } from "@mantine/core";
import {
  IconChevronRight,
  IconEye,
  IconFilePlus,
  IconPencil,
  IconSearch,
  IconTerminal2,
  IconTool,
  IconWorld,
} from "@tabler/icons-react";
import { useState } from "react";

import type { ToolCall, ToolKind, ToolRow } from "../../../data/model.js";
import { duration, formatToolName } from "../../../host/vm-tools.js";
import { cn } from "../../../lib/cn.js";
import { msg } from "../../../lib/i18n.js";
import { useStore } from "../../../store.js";
import { TOOL_LABEL } from "../status.js";

/*
 * One card per tool call (32 §12.5 `tool`): folded it is the tool's name, one
 * line of what it did, how long it took and a status dot; opened it is what
 * the provider was given and what came back. Consecutive calls stand together
 * inside one bordered activity block.
 */

const ICON: { [K in ToolKind]: typeof IconTool } = {
  bash: IconTerminal2,
  read: IconEye,
  edit: IconPencil,
  write: IconFilePlus,
  search: IconSearch,
  web: IconWorld,
  other: IconTool,
};

/** How many lines of a call's output show before "复制全部" is the way to read the rest. */
const OUTPUT_LINES = 40;

export function ToolGroup({
  items,
  rows,
  className,
}: {
  items: ToolCall[];
  /** The block as the transcript folded it; without it every call is its own row. */
  rows?: ToolRow[] | undefined;
  className?: string;
}) {
  const shown = rows ?? items.map((call): ToolRow => ({ kind: "call", call }));
  return (
    <ul
      className={cn(
        "-mt-1 ml-[34px] flex min-w-0 flex-col divide-y divide-line-1 overflow-hidden rounded-xl border border-line-1 bg-panel-2",
        className,
      )}
    >
      {shown.map((row) =>
        row.kind === "call" ? (
          <ToolLine key={row.call.id} call={row.call} />
        ) : (
          <FoldedCalls key={row.calls[0]!.id} row={row} />
        ),
      )}
    </ul>
  );
}

/** The worst state among folded calls: one still going or failing is what the row says. */
function groupStatus(calls: ToolCall[]): ToolCall["status"] {
  for (const status of ["running", "error", "stopped"] as const)
    if (calls.some((call) => call.status === status)) return status;
  return "ok";
}

/** Consecutive calls of one tool, read as one act until opened. */
function FoldedCalls({ row }: { row: Extract<ToolRow, { kind: "group" }> }) {
  const [open, setOpen] = useState(false);
  const Icon = ICON[row.tool];
  const status = groupStatus(row.calls);
  return (
    <li className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-8 min-w-0 cursor-pointer items-center gap-2 px-2.5 py-1 text-left text-[12px] text-text-3 hover:text-text-1"
      >
        <span className="grid size-5 shrink-0 place-items-center">
          <IconChevronRight size={13} className={cn("transition-transform", open && "rotate-90")} />
        </span>
        <Icon size={13} className="shrink-0 text-text-3" />
        <span className="shrink-0 whitespace-nowrap font-medium text-text-2">
          {formatToolName(row.name)}
        </span>
        <span className="min-w-0 flex-1 truncate">{msg("{0} 次调用", row.calls.length)}</span>
        <StatusDot status={status} />
        <span className="shrink-0 font-mono text-[10.5px] text-text-4">{row.calls[0]!.at}</span>
      </button>
      {open && (
        <ul className="flex min-w-0 flex-col divide-y divide-line-1 border-t border-line-1 pl-5">
          {row.calls.map((call) => (
            <ToolLine key={call.id} call={call} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Pulse() {
  return (
    <span
      role="img"
      aria-label={msg("进行中")}
      className="inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-blue"
    />
  );
}

function StatusDot({ status }: { status: ToolCall["status"] }) {
  if (status === "running") return <Pulse />;
  if (status === "stopped")
    return (
      <span
        role="img"
        aria-label={msg("未完成")}
        className="inline-block size-1.5 shrink-0 rounded-full bg-text-4"
      />
    );
  return (
    <span
      role="img"
      aria-label={status === "ok" ? msg("成功") : msg("失败")}
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-full",
        status === "ok" ? "bg-green" : "bg-red",
      )}
    />
  );
}

function ToolLine({ call }: { call: ToolCall }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const Icon = ICON[call.tool];
  const isPath = call.tool !== "bash" && call.tool !== "other";
  const summaryLine = call.summary.split("\n")[0]?.trim() ?? "";
  const file = isPath && summaryLine && s.filePaths.includes(summaryLine) ? summaryLine : null;
  const displayName = formatToolName(call.name);
  const body = [call.input, call.output].filter(Boolean).join("\n\n");
  const lines = (call.output ?? call.input).split("\n");
  const more = Math.max(0, lines.length - OUTPUT_LINES);

  return (
    <li className="flex min-w-0 flex-col">
      <div className="flex min-h-8 min-w-0 items-center gap-2 px-2.5 py-1 text-[12px] text-text-3">
        <Tooltip label={msg(TOOL_LABEL[call.tool])}>
          <button
            type="button"
            aria-expanded={open}
            aria-label={msg("{0}的详情", msg(TOOL_LABEL[call.tool]))}
            onClick={() => setOpen((v) => !v)}
            className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-text-3 hover:bg-hover hover:text-text-1"
          >
            <IconChevronRight
              size={13}
              className={cn("transition-transform", open && "rotate-90")}
            />
          </button>
        </Tooltip>
        <Icon
          size={13}
          className={cn(
            "shrink-0",
            call.status === "error"
              ? "text-red"
              : call.status === "running"
                ? "text-blue"
                : "text-text-3",
          )}
        />
        <span className="shrink-0 whitespace-nowrap font-medium text-text-2">{displayName}</span>
        {summaryLine ? (
          <button
            type="button"
            onClick={() => (file ? s.openFile(file) : setOpen((v) => !v))}
            className={cn(
              "min-w-0 flex-1 cursor-pointer truncate text-left text-text-2 hover:text-text-1",
              (call.tool === "bash" || isPath) && "font-mono text-[11.5px]",
              file && "underline decoration-line-2 underline-offset-2 hover:decoration-text-3",
            )}
          >
            {summaryLine}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label={displayName}
            className="min-w-0 flex-1 cursor-pointer truncate text-left text-[11.5px] text-text-3 hover:text-text-2"
          />
        )}
        {call.status === "running" && (
          <span className="shrink-0 whitespace-nowrap rounded bg-tint-blue px-1.5 py-0.5 text-[10.5px] text-blue">
            {msg("执行中")}
          </span>
        )}
        {call.status === "error" && (
          <span className="shrink-0 whitespace-nowrap rounded bg-tint-red px-1.5 py-0.5 text-[10.5px] text-red">
            {msg("失败")}
          </span>
        )}
        {call.durationMs !== undefined && (
          <span className="shrink-0 whitespace-nowrap font-mono text-[10.5px] text-text-4">
            {duration(call.durationMs)}
          </span>
        )}
        <StatusDot status={call.status} />
        <span className="shrink-0 font-mono text-[10.5px] text-text-4">{call.at}</span>
      </div>
      {open && (
        <div className="min-w-0 border-t border-line-1 bg-panel">
          {call.input ? (
            <div className="min-w-0">
              <div className="px-3 pt-2 text-[10.5px] font-medium text-text-3">{msg("输入")}</div>
              <pre className="max-h-[360px] overflow-auto px-3 pb-2 pt-1 font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap break-all text-text-2">
                {call.input}
              </pre>
            </div>
          ) : null}
          {call.output ? (
            <div
              className={cn(
                "min-w-0",
                call.input && "border-t border-line-1",
                call.status === "error" && "bg-tint-red",
              )}
            >
              <div
                className={cn(
                  "px-3 pt-2 text-[10.5px] font-medium",
                  call.status === "error" ? "text-red" : "text-text-3",
                )}
              >
                {call.status === "error" ? msg("错误输出") : msg("输出")}
              </div>
              <pre
                className={cn(
                  "max-h-[360px] overflow-auto px-3 pb-2 pt-1 font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap break-all",
                  call.status === "error" ? "text-text-1" : "text-text-3",
                )}
              >
                {call.output.split("\n").slice(0, OUTPUT_LINES).join("\n")}
              </pre>
            </div>
          ) : !call.input ? (
            <p className="px-3 py-2 text-[11.5px] text-text-3">
              {call.status === "running" ? msg("等待工具返回…") : msg("无参数与输出")}
            </p>
          ) : null}
          {call.output && call.outputTruncated && (
            <p className="border-t border-line-1 px-3 py-1.5 text-[11px] text-text-3">
              {msg("输出已截断，只显示开头部分")}
            </p>
          )}
          {body && (
            <div className="flex h-7 items-center gap-2 border-t border-line-1 px-3 text-[11px] text-text-3">
              {more > 0 && <span className="min-w-0 truncate">{msg("还有 {0} 行", more)}</span>}
              <span className="flex-1" />
              <button
                type="button"
                onClick={() => s.copy(body)}
                className="shrink-0 cursor-pointer whitespace-nowrap rounded px-1.5 hover:bg-hover hover:text-text-1"
              >
                {msg("复制全部")}
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
