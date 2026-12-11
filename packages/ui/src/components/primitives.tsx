import {
  ActionIcon,
  type ActionIconProps,
  Button as MButton,
  type ButtonProps,
  Kbd as MKbd,
  SegmentedControl,
  Tooltip,
} from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import type { ComponentProps, ReactNode } from "react";

import type { TaskStatus } from "../data/model.js";
import { STATUS } from "../data/model.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";

export { AgentAvatar, AvatarStack, Signature } from "./agent-avatar.js";
export { CliMark, ProviderMark } from "./brand.js";
export { Card, Chip, Empty, Row, Surface, Text } from "./layout.js";
export type { CardProps, ChipProps, RowProps, SurfaceProps, TextProps } from "./layout.js";

/* ── Buttons on Mantine, skinned charcoal/soft ─────────────────────── */
type Variant = "primary" | "secondary" | "ghost" | "purple" | "link" | "danger";
type Size = "xs" | "sm" | "md";
type BtnProps = Omit<ButtonProps, "variant" | "size"> &
  Omit<ComponentProps<"button">, keyof ButtonProps | "ref"> & {
    variant?: Variant;
    size?: Size;
  };

/**
 * The one control scale (32 §12.2 V3): 24 inside a dense row, 28 beside a
 * field, 32 for a screen's own action — the same 32 as `--row`, so a button in
 * a header lines up with every clickable row under it. Mantine's own `size`
 * heights are ignored; only its padding and font scale are kept.
 */
export const CONTROL_HEIGHT: Record<Size, number> = { xs: 24, sm: 28, md: 32 };
const CONTROL_PADDING: Record<Size, number> = { xs: 8, sm: 10, md: 12 };

export function Button({
  variant = "secondary",
  size = "sm",
  className,
  children,
  ...props
}: BtnProps) {
  const map: Record<Variant, ButtonProps> = {
    primary: {
      variant: "filled",
      color: "dark",
      styles: { root: { background: "var(--ink)", color: "var(--on-ink)" } },
    },
    secondary: {
      variant: "light",
      color: "gray",
      styles: { root: { background: "var(--block)", color: "var(--text-1)" } },
    },
    ghost: { variant: "subtle", color: "gray", styles: { root: { color: "var(--text-2)" } } },
    purple: { variant: "light", color: "violet" },
    link: {
      variant: "transparent",
      color: "gray",
      px: 0,
      h: "auto",
      styles: { root: { color: "var(--text-2)" }, label: { fontWeight: 500 } },
    },
    danger: {
      variant: "transparent",
      color: "red",
      px: 0,
      h: "auto",
      styles: { root: { color: "var(--red)" } },
    },
  };
  const inline = variant === "link" || variant === "danger";
  return (
    <MButton
      size={size}
      radius="md"
      fw={500}
      // a label that wraps turns one button into two rows of different height,
      // and a button that shrinks turns 合并 into 合
      className={cn(
        "shrink-0 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
      {...(inline ? {} : { h: CONTROL_HEIGHT[size], px: CONTROL_PADDING[size] })}
      {...map[variant]}
      {...props}
    >
      {children}
    </MButton>
  );
}

/** Square by construction, on the same scale as `Button` (default 28). */
export function IconButton({
  label,
  children,
  active,
  size = "sm",
  ...props
}: Omit<ActionIconProps, "size"> &
  Omit<ComponentProps<"button">, keyof ActionIconProps | "ref"> & {
    label: string;
    active?: boolean;
    size?: Size;
  }) {
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        variant={active ? "light" : "subtle"}
        color="gray"
        w={CONTROL_HEIGHT[size]}
        h={CONTROL_HEIGHT[size]}
        miw={CONTROL_HEIGHT[size]}
        mih={CONTROL_HEIGHT[size]}
        radius="md"
        {...props}
      >
        {children}
      </ActionIcon>
    </Tooltip>
  );
}

export function Segment<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: ReactNode }[];
}) {
  return (
    <SegmentedControl
      size="xs"
      radius="md"
      withItemsBorders={false}
      value={value}
      onChange={(v) => onChange(v as T)}
      data={items.map((i) => ({
        value: i.value,
        label: (
          <span className="inline-flex items-center gap-1.5 px-1 whitespace-nowrap [&_svg]:size-[14px]">
            {i.label}
          </span>
        ),
      }))}
      styles={{
        root: { background: "var(--block)", padding: 2 },
        indicator: { background: "var(--panel)" },
        label: { padding: "4px 6px", color: "var(--text-2)" },
      }}
    />
  );
}

export function FilterMenu({
  label,
  children,
  className,
  ...props
}: ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[12.5px] text-text-2 hover:bg-hover hover:text-text-1",
        className,
      )}
    >
      {children}
      {label}
      <IconChevronDown size={14} className="text-text-3" />
    </button>
  );
}
export function FilterChip({
  children,
  onClear,
}: {
  children: ReactNode;
  onClear?: (() => void) | undefined;
}) {
  return (
    <span className="inline-flex h-7 max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-block px-2 text-[12px] text-text-1">
      {children}
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          className="text-text-3 hover:text-text-1"
          aria-label={msg("清除")}
        >
          ×
        </button>
      )}
    </span>
  );
}

/* ── Status ─────────────────────────────────────────────────────────── */
const toneBg = {
  grey: "bg-text-4",
  blue: "bg-blue",
  amber: "bg-amber",
  purple: "bg-purple",
  green: "bg-green",
  red: "bg-red",
} as const;
const toneText = {
  grey: "text-text-3",
  blue: "text-blue",
  amber: "text-amber",
  purple: "text-purple",
  green: "text-green",
  red: "text-red",
} as const;
export const toneTint = {
  grey: "bg-tint-grey",
  blue: "bg-tint-blue",
  amber: "bg-tint-amber",
  purple: "bg-tint-purple",
  green: "bg-tint-green",
  red: "bg-tint-red",
} as const;

export function StatusDot({
  status,
  className,
  pulse,
}: {
  status: TaskStatus;
  className?: string;
  pulse?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        toneBg[STATUS[status].tone],
        pulse && "animate-pulse",
        className,
      )}
    />
  );
}
export function StatusText({
  status,
  label,
  className,
  colored,
}: {
  status: TaskStatus;
  className?: string;
  colored?: boolean;
  label?: string | undefined;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[12px]",
        colored ? toneText[STATUS[status].tone] : "text-text-2",
        className,
      )}
    >
      <StatusDot status={status} pulse={status === "running"} />
      <span className="min-w-0 truncate">{label ?? msg(STATUS[status].label)}</span>
    </span>
  );
}
export function StatusChip({ status, label }: { status: TaskStatus; label?: string | undefined }) {
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[5px] bg-block px-1.5 text-[11px] font-medium text-text-2">
      <StatusDot status={status} className="size-1.5" />
      {label ?? msg(STATUS[status].label)}
    </span>
  );
}

/**
 * An id in a row: one width, mono, truncated, the whole value in the title.
 * Ids run from `t-b5-e2e` to `t-b6-runtime-env-and-project-setup`, and the long
 * one is what wrapped the 工作树 rows onto two lines (33 §5.4).
 */
export function MonoId({ children, className }: { children: string; className?: string }) {
  return (
    <span
      className={cn("w-[104px] shrink-0 truncate font-mono text-[11px] text-text-3", className)}
      title={children}
    >
      {children}
    </span>
  );
}

/**
 * A timestamp in a row: one width for every value, so the column of times down
 * the right edge of a list is straight whatever the clock says.
 */
export function Timestamp({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "w-[76px] shrink-0 truncate text-right text-[11.5px] tabular-nums text-text-3",
        className,
      )}
      title={typeof children === "string" ? children : undefined}
    >
      {children}
    </span>
  );
}

/**
 * Tree-node identity: a rounded square with the first character, never a
 * folder. One neutral tint, not a hue per node — a colour nobody can read a
 * meaning out of is decoration, and decoration is what makes a screen look
 * generated (32 §12.2: state colours only for state).
 */
export function NodeMark({
  title,
  size = 16,
  className,
}: {
  title: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-[4px] bg-block font-semibold text-text-2",
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.58 }}
    >
      {title[0]}
    </span>
  );
}

/** One key cap. Mantine draws the box; the mono face and size are ours. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <MKbd size="xs" className="font-mono text-[11px]">
      {children}
    </MKbd>
  );
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2 text-[12px] font-medium text-text-3">
      {children}
      <span className="flex-1" />
      {right}
    </div>
  );
}
