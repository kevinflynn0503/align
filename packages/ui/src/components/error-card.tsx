import { IconAlertCircle, IconChevronRight } from "@tabler/icons-react";
import { useState } from "react";

import { cn } from "../lib/cn.js";
import { splitErrorSummary } from "../lib/error-summary.js";
import { msg } from "../lib/i18n.js";

/** A run's failure in a conversation: one crisp line, the raw text one click away. */
export function ErrorCard({
  text,
  error,
  at,
  onRetry,
  className,
}: {
  text: string;
  /** The raw failure, when `text` is already the friendly line. */
  error?: string | undefined;
  at?: string | undefined;
  /** Offers the one way out of a failed send: do it again. */
  onRetry?: (() => void) | undefined;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const { headline, detail } = splitErrorSummary(text, error);
  return (
    <div
      role="alert"
      className={cn(
        "flex min-w-0 flex-col gap-2 overflow-hidden rounded-xl border border-line-1 bg-tint-red px-3.5 py-2.5 text-[12px]",
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <IconAlertCircle size={14} className="mt-0.5 shrink-0 text-red" />
        <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] font-medium leading-relaxed text-text-1">
          {headline}
        </span>
        {at && <span className="mt-0.5 shrink-0 font-mono text-[11px] text-text-3">{at}</span>}
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-6 w-fit cursor-pointer items-center rounded px-1.5 text-[11.5px] text-text-2 hover:bg-hover hover:text-text-1"
        >
          {msg("重试发送")}
        </button>
      )}
      {detail && (
        <div className="min-w-0">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1 text-[11px] text-text-2 hover:bg-hover hover:text-text-1"
          >
            <IconChevronRight
              size={12}
              className={cn("shrink-0 transition-transform", open && "rotate-90")}
            />
            <span>{msg("查看错误详情")}</span>
          </button>
          {open && (
            <pre className="mt-1 max-h-56 overflow-auto rounded-lg border border-line-1 bg-panel px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-text-2">
              {detail}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
