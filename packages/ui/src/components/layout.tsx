import { IconChevronDown } from "@tabler/icons-react";
import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "../lib/cn.js";

import { Rise } from "./transitions.js";

/*
 * The layout half of the primitive layer (docs/product/32 §12.3), re-exported
 * from `primitives.tsx` so callers keep one import.
 *
 * These six carry the visual rules of §12.2 so no screen has to remember them:
 * one row height (`--row`), one border (`--line-1` for containers, `--line-2`
 * for popovers), no shadow, no hover displacement, single-line text always
 * truncates, chips never wrap. Selection is a tinted background only — no bar,
 * ring or outline; the ring is what keyboard focus means.
 */

type Common = Omit<HTMLAttributes<HTMLElement>, "children">;

export interface RowProps extends Common {
  children?: ReactNode;
  /** Leading slot: one 16px icon, or a chevron plus an icon in the file tree. */
  icon?: ReactNode;
  /** Trailing slot: a count, a badge, or hover actions. */
  trailing?: ReactNode;
  active?: boolean;
  /** Extra leading indent in px; the file tree uses one 16px unit per level. */
  indent?: number;
}

/**
 * The one clickable row: 32px tall, one font size and weight, one gap, one
 * indent unit. Sidebar navigation and the file tree are the same component, so
 * they cannot drift apart (33 §5.4 F7). Clickable rows are real buttons.
 */
export function Row({
  children,
  icon,
  trailing,
  active,
  indent = 0,
  className,
  ...rest
}: RowProps) {
  const content = (
    <>
      {icon && (
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 [&_svg]:size-4 [&_svg]:stroke-[1.75]",
            active ? "text-text-1" : "text-text-3",
          )}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing && (
        // Inside a row with actions (Revealer), the actions take this same spot while they show.
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-normal text-text-3 transition-opacity group-data-[shown=true]/reveal:opacity-0">
          {trailing}
        </span>
      )}
    </>
  );
  const shared = {
    ...rest,
    style: { paddingLeft: 12 + indent, ...rest.style },
    className: cn(
      "relative flex h-(--row) w-full min-w-0 items-center gap-2 rounded-lg pr-3 text-left text-[13px] font-medium transition-colors",
      active ? "bg-purple-bg text-text-1" : "text-text-2 hover:bg-hover hover:text-text-1",
      className,
    ),
  };
  return rest.onClick ? (
    <button type="button" {...shared}>
      {content}
    </button>
  ) : (
    <div {...shared}>{content}</div>
  );
}

export interface CardProps extends Common {
  children?: ReactNode;
  selected?: boolean;
}

/** A container on the panel: one hairline border, no shadow; hover darkens the line. */
export function Card({ children, selected, className, ...rest }: CardProps) {
  const shared = {
    ...rest,
    className: cn(
      "relative flex flex-col rounded-xl border border-line-1 bg-panel text-left transition-colors",
      rest.onClick && "hover:border-line-2",
      selected && "bg-purple-bg",
      className,
    ),
  };
  return rest.onClick ? (
    <button type="button" {...shared}>
      {children}
    </button>
  ) : (
    <div {...shared}>{children}</div>
  );
}

export interface ChipProps extends Common {
  children?: ReactNode;
  icon?: ReactNode;
  /** Show the disclosure chevron: the chip opens a menu. */
  chevron?: boolean;
  active?: boolean;
  /** A clickable chip that is shown but cannot be pressed right now. */
  disabled?: boolean;
}

/** A label or a small control that never wraps and never shrinks (§12.2 V6). */
export function Chip({ children, icon, chevron, active, disabled, className, ...rest }: ChipProps) {
  const content = (
    <>
      {icon && <span className="inline-flex shrink-0 [&_svg]:size-[14px]">{icon}</span>}
      <span className="truncate">{children}</span>
      {chevron && <IconChevronDown size={13} className="shrink-0 text-text-3" />}
    </>
  );
  const shared = {
    ...rest,
    className: cn(
      "inline-flex h-7 max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[12px]",
      active ? "bg-purple-bg text-purple" : "bg-block text-text-2",
      rest.onClick && !active && !disabled && "hover:bg-active hover:text-text-1",
      disabled && "cursor-default opacity-50",
      className,
    ),
  };
  return rest.onClick ? (
    <button type="button" disabled={disabled} {...shared}>
      {content}
    </button>
  ) : (
    <span {...shared}>{content}</span>
  );
}

export interface TextProps extends Common {
  children?: ReactNode;
  /** 1 truncates (labels, titles, paths); 2 clamps a summary; 3 an acceptance. */
  line?: 1 | 2 | 3;
  tone?: 1 | 2 | 3 | 4;
  mono?: boolean;
  /** Digits line up column-wise: counts, sizes, durations, token totals. */
  numeric?: boolean;
}

const TONE = { 1: "text-text-1", 2: "text-text-2", 3: "text-text-3", 4: "text-text-4" } as const;
const CLAMP = { 1: "block min-w-0 truncate", 2: "line-clamp-2", 3: "line-clamp-3" } as const;

/** Text that cannot overflow its box: one line truncates, more lines clamp (§12.2 V5). */
export function Text({
  children,
  line = 1,
  tone = 1,
  mono,
  numeric,
  className,
  ...rest
}: TextProps) {
  return (
    <span
      {...rest}
      className={cn(
        CLAMP[line],
        TONE[tone],
        mono && "font-mono",
        numeric && "tabular-nums",
        className,
      )}
    >
      {children}
    </span>
  );
}

export interface SurfaceProps extends Common {
  children?: ReactNode;
}

/** Anything that floats above the page: a hairline and the panel colour, no shadow. */
export function Surface({ children, className, ...rest }: SurfaceProps) {
  return (
    <div {...rest} className={cn("rounded-lg border border-line-1 bg-panel", className)}>
      {children}
    </div>
  );
}

/** Nothing here yet: an icon, one sentence, and the single action that fixes it. */
export function Empty({
  icon,
  children,
  action,
  className,
}: {
  icon?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid h-full place-items-center px-6", className)}>
      <Rise className="flex max-w-[380px] flex-col items-center gap-3 text-center">
        {icon && (
          <span className="grid size-9 place-items-center rounded-full bg-block text-text-3 [&_svg]:size-[18px]">
            {icon}
          </span>
        )}
        <p className="text-[13px] leading-[1.6] text-text-3">{children}</p>
        {action}
      </Rise>
    </div>
  );
}
