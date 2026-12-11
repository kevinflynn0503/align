import { IconArrowDown, IconCheck, IconCopy } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";

/** Puts `text` on the clipboard; false when the platform refuses. */
async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A quiet copy button: the icon turns into a check for a moment once the text is on the clipboard. */
export function CopyButton({
  text,
  label = msg("复制"),
  className,
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const shown = state === "copied" ? msg("已复制") : state === "failed" ? msg("复制失败") : label;
  return (
    <button
      type="button"
      aria-label={shown}
      title={shown}
      onClick={() => {
        void writeClipboard(text).then((ok) => {
          setState(ok ? "copied" : "failed");
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setState("idle"), 1400);
        });
      }}
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-text-3 hover:bg-hover hover:text-text-1",
        className,
      )}
    >
      {state === "copied" ? <IconCheck size={13} className="text-green" /> : <IconCopy size={13} />}
    </button>
  );
}

/**
 * What sits under a message and shows when the pointer or focus is on it: when
 * it was written and the copy button. It takes no height of its own until
 * shown, so a conversation does not grow a row of buttons under every line.
 * The parent carries the `group/msg` class.
 */
export function MessageActions({
  text,
  at,
  className,
}: {
  text: string;
  at?: string | undefined;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-6 items-center gap-1 text-[11.5px] text-text-3 opacity-0 transition-opacity",
        "focus-within:opacity-100 group-hover/msg:opacity-100",
        className,
      )}
    >
      {at && <span className="shrink-0 whitespace-nowrap">{at}</span>}
      {text.trim() && <CopyButton text={text} />}
    </div>
  );
}

/** Under a reply, out of the flow: it shows over the gap below once the pointer or focus is on the reply. */
export function ReplyActions({ text, at }: { text: string; at?: string | undefined }) {
  return (
    <MessageActions
      text={text}
      at={at}
      className="pointer-events-none -mb-6 mt-0.5 focus-within:pointer-events-auto group-hover/msg:pointer-events-auto"
    />
  );
}

/** Floats over the foot of a list that has been scrolled away from its end. */
export function JumpToLatest({ show, onJump }: { show: boolean; onJump: () => void }) {
  if (!show) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
      <button
        type="button"
        onClick={onJump}
        className="pointer-events-auto inline-flex h-7 items-center gap-1.5 rounded-full border border-line-2 bg-panel px-3 text-[12px] text-text-2 hover:bg-hover hover:text-text-1"
      >
        <IconArrowDown size={13} aria-hidden />
        {msg("回到最新")}
      </button>
    </div>
  );
}
