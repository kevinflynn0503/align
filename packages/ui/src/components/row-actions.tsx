import { Menu, Tooltip } from "@mantine/core";
import { IconDots } from "@tabler/icons-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type ReactNode,
} from "react";

import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";

/*
 * Trailing actions of a row or a section header (flow-audit §4). One rule, in
 * one place, so no list hand-writes it: the actions are quiet until the person
 * points at the row, moves keyboard focus into it, or has one of its menus
 * open; a touch screen has no hover and always shows them. `always` is for the
 * one action that must stay in view. The slot's width is reserved by the row
 * (see `actionGutter`), so showing the actions never moves the label.
 */

interface Reveal {
  shown: boolean;
  /** A menu of this row is open: keep the actions while the pointer is elsewhere. */
  holdOpen(open: boolean): void;
}
const RevealContext = createContext<Reveal>({ shown: true, holdOpen: () => {} });

/** Width the row keeps free at its end for `count` icon actions. */
export const actionGutter = (count: number) => 12 + count * 24;

export interface RevealerProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  /** Show the actions all the time. Use sparingly. */
  always?: boolean;
  children?: ReactNode;
}

/** The element whose hover and focus decide whether its actions show. */
export function Revealer({ always, className, children, ...rest }: RevealerProps) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [held, setHeld] = useState(false);
  const shown = Boolean(always) || hover || focus || held;
  const holdOpen = useCallback((open: boolean) => setHeld(open), []);
  const value = useMemo(() => ({ shown, holdOpen }), [shown, holdOpen]);
  const leaveFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocus(false);
  };
  return (
    <RevealContext.Provider value={value}>
      <div
        {...rest}
        data-shown={shown}
        className={cn("group/reveal", className)}
        onMouseEnter={(event) => {
          setHover(true);
          rest.onMouseEnter?.(event);
        }}
        onMouseLeave={(event) => {
          setHover(false);
          rest.onMouseLeave?.(event);
        }}
        onFocus={(event) => {
          setFocus(true);
          rest.onFocus?.(event);
        }}
        onBlur={(event) => {
          leaveFocus(event);
          rest.onBlur?.(event);
        }}
      >
        {children}
      </div>
    </RevealContext.Provider>
  );
}

/** The actions slot. Hidden means transparent, never removed: keyboard focus can still reach it. */
export function RowActions({
  label,
  placement = "overlay",
  className,
  children,
}: {
  label: string;
  /** `overlay` sits over the row's reserved end; `inline` flows (section headers); `free` is placed by `className`. */
  placement?: "overlay" | "inline" | "free";
  className?: string;
  children: ReactNode;
}) {
  const { shown } = useContext(RevealContext);
  return (
    <span
      role="group"
      aria-label={label}
      data-visible={shown}
      className={cn(
        "no-drag nodrag nopan flex shrink-0 items-center gap-0.5 transition-opacity",
        shown ? "opacity-100" : "opacity-0 [@media(hover:none)]:opacity-100",
        placement === "overlay" && "absolute right-1.5 top-1/2 z-10 -translate-y-1/2",
        placement === "free" && "absolute z-10",
        className,
      )}
    >
      {children}
    </span>
  );
}

const actionButton =
  "grid size-5 shrink-0 cursor-pointer place-items-center rounded text-text-3 transition-colors hover:bg-hover hover:text-text-1";

/** One icon action. */
export function RowAction({
  label,
  icon,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-label={label}
        className={actionButton}
        onClick={(event) => {
          event.stopPropagation();
          onClick();
        }}
      >
        {icon}
      </button>
    </Tooltip>
  );
}

/** An action that opens a menu; the actions stay in view while the menu is open. */
export function RowMenu({
  label,
  icon = <IconDots size={13} />,
  width = 200,
  opened,
  onOpenedChange,
  children,
}: {
  label: string;
  icon?: ReactNode;
  width?: number;
  /** Control the menu from outside (a right-click opens it too). */
  opened?: boolean;
  onOpenedChange?: (opened: boolean) => void;
  children: ReactNode;
}) {
  const { holdOpen } = useContext(RevealContext);
  const [own, setOwn] = useState(false);
  const open = opened ?? own;
  useEffect(() => {
    holdOpen(open);
    return () => holdOpen(false);
  }, [open, holdOpen]);
  const change = (next: boolean) => {
    setOwn(next);
    onOpenedChange?.(next);
  };
  return (
    <Menu opened={open} onChange={change} position="bottom-end" width={width} offset={6}>
      <Tooltip label={label} disabled={open}>
        <Menu.Target>
          <button
            type="button"
            aria-label={label}
            className={actionButton}
            onClick={(event) => event.stopPropagation()}
          >
            {icon}
          </button>
        </Menu.Target>
      </Tooltip>
      <Menu.Dropdown>{children}</Menu.Dropdown>
    </Menu>
  );
}

/** A small muted label for a group of rows, with room above and actions at its end. */
export function SectionHeader({
  title,
  actions,
  actionsLabel,
  always,
  flush,
}: {
  title: string;
  actions?: ReactNode;
  actionsLabel?: string;
  always?: boolean;
  /** The header opens its region (no space above it). */
  flush?: boolean;
}) {
  return (
    <Revealer
      {...(always ? { always } : {})}
      className={cn(
        "flex h-6 items-center justify-between gap-1 pl-3 pr-1.5",
        flush ? "mt-0" : "mt-5",
      )}
    >
      <span className="min-w-0 truncate text-[11px] font-medium tracking-wide text-text-4">
        {title}
      </span>
      {actions && (
        <RowActions label={actionsLabel ?? msg("{0} 的操作", title)} placement="inline">
          {actions}
        </RowActions>
      )}
    </Revealer>
  );
}
