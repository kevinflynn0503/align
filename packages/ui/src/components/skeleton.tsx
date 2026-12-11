import { IconAlertTriangle, IconRefresh } from "@tabler/icons-react";

import { cn } from "../lib/cn.js";

import { Button } from "./primitives.js";
import { msg } from "../lib/i18n.js";

/*
 * Waiting and failing are states with a shape, not blank space. The skeletons
 * copy the geometry of what is coming (row height, card padding, column
 * count) so nothing jumps when the data lands.
 */

function Bar({ w, className }: { w: string; className?: string }) {
  return (
    <span className={cn("block h-2.5 rounded-full bg-block", className)} style={{ width: w }} />
  );
}

/** Placeholder for the list and table views: one bar per row. */
export function SkeletonRows({ rows = 7, className }: { rows?: number; className?: string }) {
  const widths = ["62%", "48%", "70%", "40%", "56%", "66%", "44%", "52%"];
  return (
    <div
      role="status"
      aria-label={msg("加载中")}
      className={cn("animate-pulse px-6 pt-3", className)}
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-11 items-center gap-3">
          <span className="size-4 shrink-0 rounded-[4px] bg-block" />
          <Bar w={widths[i % widths.length]!} />
          <span className="flex-1" />
          <span className="size-[18px] shrink-0 rounded-full bg-block" />
          <Bar w="48px" className="h-2" />
        </div>
      ))}
    </div>
  );
}

/** Placeholder for the board: the same five columns, each with a few cards. */
export function SkeletonCards({ columns = 5, cards = 3 }: { columns?: number; cards?: number }) {
  return (
    <div
      role="status"
      aria-label={msg("加载中")}
      className="grid h-full animate-pulse auto-cols-[minmax(196px,1fr)] grid-flow-col gap-2.5 overflow-hidden px-4 pb-4 pt-1"
    >
      {Array.from({ length: columns }, (_, c) => (
        <section key={c} className="flex min-h-0 flex-col gap-2 rounded-2xl bg-tint-grey p-2">
          <div className="flex h-8 items-center gap-2 px-2">
            <span className="size-2 shrink-0 rounded-full bg-block" />
            <Bar w="56px" className="h-2" />
          </div>
          {Array.from({ length: Math.max(1, cards - (c % 2)) }, (_, i) => (
            <div
              key={i}
              className="flex flex-col gap-2 rounded-xl border border-line-1 bg-panel p-3.5"
            >
              <Bar w="82%" />
              <Bar w="60%" className="h-2" />
              <div className="mt-1 flex items-center gap-2">
                <span className="size-[18px] rounded-full bg-block" />
                <Bar w="44px" className="h-2" />
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

/** A screen whose data never arrived: say what broke, offer the one useful button. */
export function ScreenError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="grid h-full place-items-center px-6">
      <div className="flex max-w-[420px] flex-col items-center text-center">
        <span className="grid size-9 place-items-center rounded-full bg-tint-red text-red">
          <IconAlertTriangle size={18} />
        </span>
        <p className="mt-3 text-[13.5px] font-medium">{msg("没能读到数据")}</p>
        <p className="mt-1 break-words text-[12.5px] leading-[1.6] text-text-3">{message}</p>
        <Button
          variant="secondary"
          size="sm"
          className="mt-4"
          leftSection={<IconRefresh size={14} />}
          onClick={onRetry}
        >
          {msg("重试")}
        </Button>
      </div>
    </div>
  );
}
