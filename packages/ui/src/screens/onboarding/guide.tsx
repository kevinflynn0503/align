import { IconCheck, IconPlus, IconX } from "@tabler/icons-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";

import { IconButton } from "../../components/primitives.js";

import type { Runtime } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";

/*
 * The guide is a conversation: the coordinator says one line, a card under it
 * takes the answer, and once confirmed the card folds into a result that stays
 * in the conversation. These are the pieces every step is built from.
 */

const EASE = [0.2, 0.7, 0.2, 1] as const;
/** Enter from just below, leave upward, and slide into place when something above changes size. */
const rise = {
  layout: "position",
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4, transition: { duration: 0.14 } },
  transition: { duration: 0.28, ease: EASE, layout: { duration: 0.3, ease: EASE } },
} as const;

/** One line from the coordinator. */
export function Say({ children }: { children: ReactNode }) {
  return (
    <motion.p {...rise} className="text-[13.5px] leading-relaxed text-text-1">
      {children}
    </motion.p>
  );
}

/** A step's big title and at most one line under it. */
export function Title({ title, line }: { title: string; line?: string | undefined }) {
  return (
    <motion.header {...rise} className="flex flex-col gap-1.5">
      <h1 className="text-[22px] font-medium leading-snug text-text-1">{title}</h1>
      {line && <p className="text-[13px] leading-relaxed text-text-3">{line}</p>}
    </motion.header>
  );
}

/** The segments of a step that has parts; the current one is marked, finished ones stay filled. */
export function StepBar({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <ol aria-label={msg("步骤")} className="flex gap-1.5">
      {steps.map((label, i) => (
        <li
          key={label}
          aria-current={i === current ? "step" : undefined}
          className="flex min-w-0 flex-1 flex-col gap-1.5"
        >
          <span
            aria-hidden
            className={cn(
              "h-1 rounded-full transition-colors",
              i <= current ? "bg-purple" : "bg-block",
            )}
          />
          <span
            className={cn("truncate text-[12px]", i === current ? "text-text-1" : "text-text-3")}
          >
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What the person answered or asked. */
export function Mine({ children }: { children: ReactNode }) {
  return (
    <motion.div
      {...rise}
      className="max-w-[85%] self-end rounded-2xl bg-panel px-3.5 py-2 text-[13.5px] leading-relaxed text-text-1"
    >
      {children}
    </motion.div>
  );
}

/** A finished step: what it was about and what was chosen. */
export function Result({
  title,
  children,
  onEdit,
}: {
  title: string;
  children: ReactNode;
  onEdit?: (() => void) | undefined;
}) {
  return (
    <motion.div {...rise} className="group flex flex-col gap-2 rounded-xl bg-panel px-4 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-text-2">{title}</span>
        {onEdit && (
          <button
            type="button"
            aria-label={msg("修改{0}", title)}
            onClick={onEdit}
            className="-my-1 -mr-1.5 shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[12px] text-text-3 transition-colors hover:bg-hover hover:text-text-1"
          >
            {msg("修改")}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </motion.div>
  );
}

export function Value({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-block px-2 text-[12px] text-text-1">
      {children}
    </span>
  );
}

/** The card that takes the answer to the current step. */
export function Card({
  title,
  aside,
  children,
  actions,
  label,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  label?: string;
}) {
  return (
    <motion.section {...rise} aria-label={label} className="rounded-xl bg-panel">
      {title && (
        <div className="flex items-start gap-3 px-4 pt-3.5">
          <div className="min-w-0 flex-1 text-[13.5px] font-medium leading-snug text-text-1">
            {title}
          </div>
          {aside && <span className="shrink-0 text-[12px] text-text-3">{aside}</span>}
        </div>
      )}
      <div className="flex flex-col gap-0.5 p-2">{children}</div>
      {actions && (
        <div className="flex items-center justify-end gap-1.5 px-3 pb-3 pt-1">{actions}</div>
      )}
    </motion.section>
  );
}

/** One choosable row inside a card. */
export function Option({
  on,
  onClick,
  lead,
  children,
  trailing,
  disabled,
  label,
  role,
}: {
  on: boolean;
  onClick?: (() => void) | undefined;
  lead?: ReactNode;
  children: ReactNode;
  trailing?: ReactNode;
  disabled?: boolean | undefined;
  label?: string | undefined;
  role?: "radio" | "checkbox" | undefined;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      role={role}
      aria-checked={role ? on : undefined}
      aria-pressed={role ? undefined : on}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex min-h-9 w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors",
        on ? cn("text-text-1", role !== "checkbox" && "bg-block") : "text-text-2",
        "hover:bg-hover",
        disabled && "cursor-default opacity-45 hover:bg-transparent",
      )}
    >
      {lead}
      <span className="flex min-w-0 flex-1 items-center gap-2 truncate">{children}</span>
      {trailing && (
        <span className="shrink-0 whitespace-nowrap text-[12px] text-text-3">{trailing}</span>
      )}
    </button>
  );
}

export function Check({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-[5px] border",
        on ? "border-purple bg-purple text-white" : "border-line-2",
      )}
    >
      {on && <IconCheck size={11} stroke={3} />}
    </span>
  );
}

export function Radio({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-full border",
        on ? "border-purple" : "border-line-2",
      )}
    >
      {on && <span className="size-2 rounded-full bg-purple" />}
    </span>
  );
}

const TAG =
  "inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[12px]";

/** A chosen item that can be taken out. */
export function Tag({ children, onRemove }: { children: ReactNode; onRemove?: () => void }) {
  return (
    <span className={cn(TAG, "bg-block text-text-2")}>
      {children}
      {onRemove && (
        <IconButton
          label={msg("移除")}
          size="xs"
          onClick={onRemove}
          className="-mr-1 !size-4 !min-h-0 !min-w-0"
        >
          <IconX size={11} />
        </IconButton>
      )}
    </span>
  );
}

/** A suggested item that can be put back. */
export function AddTag({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(TAG, "text-text-3 hover:bg-hover hover:text-text-1")}
    >
      <IconPlus size={11} />
      {children}
    </button>
  );
}

/** A finished step's spinner-free progress line. */
export function Progress({ items, current }: { items: readonly string[]; current: number }) {
  return (
    <motion.ul {...rise} className="flex flex-col">
      {items.map((item, i) => (
        <li key={`${i}-${item}`} className="flex h-7 items-center gap-2.5 pl-1 text-[12.5px]">
          <span
            aria-hidden
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              i < current ? "bg-text-3" : "animate-pulse bg-text-1",
            )}
          />
          <span className={cn("min-w-0 truncate", i < current ? "text-text-3" : "text-text-1")}>
            {item}
          </span>
        </li>
      ))}
    </motion.ul>
  );
}

export interface AgentSetup {
  runtime: string;
  model: string;
  effort: string;
}

/** The runtime's own defaults: first model, medium effort. */
export function setupDefaults(runtime: Runtime | undefined): Omit<AgentSetup, "runtime"> {
  return {
    model: runtime?.models[0] ?? "",
    effort: runtime?.efforts.includes("medium") ? "medium" : (runtime?.efforts[0] ?? ""),
  };
}
