import { useEffect, useState } from "react";

import type { Event, Task, Tone } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useRuns, useStore } from "../../store.js";

import { deriveRunStatus, elapsed, latestUsage, type RunStatus, statusText } from "./status.js";

const TONE: { [K in RunStatus["kind"]]: Tone } = {
  thinking: "blue",
  tool: "blue",
  waiting: "amber",
  review: "purple",
  stopped: "grey",
  failed: "red",
  interrupted: "red",
};
const DOT: { [K in Tone]: string } = {
  grey: "bg-text-4",
  blue: "bg-blue",
  amber: "bg-amber",
  purple: "bg-purple",
  green: "bg-green",
  red: "bg-red",
};
const TEXT: { [K in Tone]: string } = {
  grey: "text-text-3",
  blue: "text-blue",
  amber: "text-amber",
  purple: "text-purple",
  green: "text-green",
  red: "text-red",
};

/** Token counts read better rounded: `24.2k` rather than six digits. */
function tokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

/** Re-renders every second while `on`, so the clock keeps moving. */
function useTicking(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

/**
 * The driving state of the session (32 §12.5 `turn`): what the run is doing,
 * why it is waiting, how long it has been at it, and what it actually ran with —
 * the model and effort of the last turn belong here, not on the composer.
 */
export function SessionStatus({ t, events }: { t: Task; events: Event[] }) {
  const s = useStore();
  const run = useRuns().find((r) => r.id === t.runId);
  const live = run?.outcome === "running" || run?.outcome === "waiting_human";
  const now = useTicking(Boolean(live));
  if (!run) return null;
  const status = deriveRunStatus(events, run);
  const tone = TONE[status.kind];
  const mono = status.kind === "tool" && status.tool === "bash";
  const usage = latestUsage(events);
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-2 border-t border-line-1 px-4 py-1.5 text-[11.5px] text-text-3"
    >
      <span
        className={cn(
          "inline-block size-2 shrink-0 rounded-full",
          DOT[tone],
          live && status.kind !== "waiting" && "animate-pulse",
        )}
      />
      <span className={cn("min-w-0 truncate", TEXT[tone], mono && "font-mono")}>
        {statusText(status)}
      </span>
      {/* 32 §12.5: an interrupted turn is the one status that offers a way on */}
      {status.kind === "interrupted" && t.interrupted && (
        <button
          type="button"
          onClick={() => s.resumeRun(t.id)}
          className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-md bg-block px-2 text-[11.5px] text-text-1 transition-colors hover:bg-active"
        >
          {msg("续跑")}
        </button>
      )}
      {live && (
        <span className="shrink-0 font-mono text-text-4" title={msg("自本次执行开始")}>
          {elapsed(run.startedAt, now)}
        </span>
      )}
      <span className="flex-1" />
      {usage && (
        <span
          className="shrink-0 truncate font-mono text-[11px] text-text-4"
          title={msg("本次执行的输入 / 输出 token")}
        >
          {msg("{0}↑ {1}↓", tokens(usage.inputTokens), tokens(usage.outputTokens))}
          {usage.costUsd === undefined ? "" : ` · $${usage.costUsd.toFixed(3)}`}
        </span>
      )}
      {t.runModel && (
        // `gpt-6-astra-preview-2026-08-31 · xhigh` is a real model string: it
        // gives way here rather than push the row past the drawer's edge
        <span
          className="min-w-0 max-w-[52%] shrink truncate font-mono text-[11px] text-text-4"
          title={`${t.runModel}${t.runEffort ? ` · ${t.runEffort}` : ""} — ${msg("上一轮实际使用的模型与强度")}`}
        >
          {t.runModel}
          {t.runEffort ? ` · ${t.runEffort}` : ""}
        </span>
      )}
    </div>
  );
}
