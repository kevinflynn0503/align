import { Tooltip } from "@mantine/core";
import { IconChevronRight } from "@tabler/icons-react";
import type { ReactNode } from "react";

import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";

import { Row, type RowProps } from "./layout.js";
import { actionGutter, Revealer, RowActions } from "./row-actions.js";

export interface NavRowProps extends Omit<RowProps, "trailing"> {
  /** A count or badge shown at the end of the row. */
  trailing?: ReactNode;
  /** Icon actions (`RowAction`, `RowMenu`); they show on hover, focus or an open menu. */
  actions?: ReactNode;
  /** How many icon actions `actions` holds; the row keeps room for them. */
  actionCount?: number;
  actionsLabel?: string;
  /** The row's own weight: a project outranks the channels under it. */
  tone?: "normal" | "strong";
  /** A chevron that expands or collapses what sits under the row; its own button, not the row's. */
  toggle?: { expanded: boolean; onToggle: () => void; label: string };
}

/**
 * A sidebar row: the shared `Row` plus its action slot. The actions are a
 * sibling of the row's button (a button cannot hold buttons) and are revealed
 * by `Revealer`, so no list writes its own hover rule.
 */
export function NavRow({
  actions,
  actionCount = 1,
  actionsLabel = msg("操作"),
  tone = "normal",
  toggle,
  className,
  ...row
}: NavRowProps) {
  const main = (
    <Row
      {...row}
      {...(toggle ? { icon: <span aria-hidden className="inline-block size-4" /> } : {})}
      className={cn(
        tone === "strong" && "font-semibold text-text-1",
        actions && "pr-(--gutter)",
        className,
      )}
      style={{
        ...row.style,
        ...(actions ? ({ "--gutter": `${actionGutter(actionCount)}px` } as object) : {}),
      }}
    />
  );
  const chevron = toggle && (
    <Tooltip label={toggle.label}>
      <button
        type="button"
        aria-label={toggle.label}
        aria-expanded={toggle.expanded}
        onClick={toggle.onToggle}
        className="no-drag absolute left-2 top-1/2 z-10 grid size-5 -translate-y-1/2 cursor-pointer place-items-center rounded text-text-3 transition-colors hover:bg-hover hover:text-text-1"
      >
        <IconChevronRight
          size={14}
          className={cn("transition-transform", toggle.expanded && "rotate-90")}
        />
      </button>
    </Tooltip>
  );
  if (!actions && !chevron) return main;
  return (
    <Revealer className="relative">
      {main}
      {chevron}
      {actions && <RowActions label={actionsLabel}>{actions}</RowActions>}
    </Revealer>
  );
}
