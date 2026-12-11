// Derived from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7,
// packages/views/onboarding/components/step-shell.tsx (attribution: third_party/multica).
// Align's own arrangement: grouped rows with inset dividers and no outline.
import type { ReactNode } from "react";

import { cn } from "../../lib/cn.js";

/** A filled group of rows with inset dividers and no outline. */
export function Group({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("overflow-hidden rounded-xl bg-panel", className)}>{children}</div>;
}

/**
 * One row in a group: tile, text, and whatever sits on the right. The divider
 * starts after the tile, so consecutive rows read as one list.
 */
export function GroupRow({
  tile,
  title,
  note,
  trailing,
  onClick,
  disabled,
  selected,
  label,
  expanded,
}: {
  tile?: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  trailing?: ReactNode;
  onClick?: (() => void) | undefined;
  disabled?: boolean | undefined;
  selected?: boolean | undefined;
  label?: string | undefined;
  expanded?: boolean | undefined;
}) {
  const body = (
    <>
      {tile && (
        <span className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-block text-text-2">
          {tile}
        </span>
      )}
      <span className="flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 group-[:not(:first-child)]/row:border-t group-[:not(:first-child)]/row:border-line-1">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="min-w-0 truncate text-[13px] text-text-1">{title}</span>
          {note && <span className="min-w-0 truncate text-[11.5px] text-text-3">{note}</span>}
        </span>
        {trailing && <span className="flex shrink-0 items-center gap-2">{trailing}</span>}
      </span>
    </>
  );
  const cls = cn(
    "group/row flex w-full min-w-0 items-center gap-3 pl-3.5 pr-3.5 text-left",
    selected && "bg-purple-bg",
  );
  return onClick ? (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={cn(cls, "transition-colors hover:bg-hover disabled:cursor-default")}
    >
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}
