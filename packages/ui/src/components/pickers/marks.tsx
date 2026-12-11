import { IconUser } from "@tabler/icons-react";

import type { Tone } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { statePhase, type WorkPhase } from "../../store/work-types.js";

/*
 * The small graphics that stand in for words: a state is a coloured dot, a
 * priority is a stack of bars, a person without an Agent is a plain face. They
 * are drawn from state colours only; nothing here is decoration.
 */

/**
 * The tone each phase of work is drawn in — the nine phases the authority
 * defines, once. This file no longer keeps a list of state WORDS: which phase a
 * word means is `@align/contracts` work-states' answer (via `store/work-types`),
 * the same one the Host reads a `.work` state with. The word table that used to
 * live here was the last one in the repository, and it was already wrong for
 * any project that declares its own words.
 */
export const TONE_OF_PHASE: { readonly [K in WorkPhase]: Tone } = {
  open: "grey",
  running: "blue",
  maintained: "green",
  paused: "amber",
  blocked: "amber",
  review: "purple",
  done: "green",
  canceled: "grey",
  archived: "grey",
};

/** The tone a phase of work is drawn in; for callers that hold the project's declared types. */
export function toneOfPhase(phase: WorkPhase): Tone {
  return TONE_OF_PHASE[phase];
}

/**
 * The colour a work state is drawn in, read off the state alone.
 *
 * A caller that has the project's declared types should prefer
 * `toneOfPhase(statePhase(types, state))`: without them `active` can only be
 * read as a maintained scope, and a state only the project's own declaration
 * names reads as not-yet-started.
 */
export function stateTone(state: string | undefined): Tone {
  return TONE_OF_PHASE[statePhase(undefined, state ?? "")];
}

const DOT: Record<Tone, string> = {
  grey: "bg-text-4",
  blue: "bg-blue",
  amber: "bg-amber",
  purple: "bg-purple",
  green: "bg-green",
  red: "bg-red",
};

export function StateDot({
  tone,
  pulse,
  className,
}: {
  tone: Tone;
  pulse?: boolean | undefined;
  className?: string | undefined;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        DOT[tone],
        pulse && "animate-pulse",
        className,
      )}
    />
  );
}

/**
 * Priority as three bars, filled from the bottom: 高 fills all three, 中 two,
 * 低 one. `level` is 1-based from the lowest; 0 means no priority set.
 */
export function PriorityMark({ level, className }: { level: number; className?: string }) {
  const filled = Math.max(0, Math.min(3, level));
  return (
    <span aria-hidden className={cn("inline-flex h-3.5 items-end gap-px", className)}>
      {[1, 2, 3].map((bar) => (
        <span
          key={bar}
          className={cn(
            "w-[3px] rounded-[1px]",
            bar <= filled ? "bg-text-1" : "bg-text-4",
            bar === 1 ? "h-1.5" : bar === 2 ? "h-2.5" : "h-3.5",
          )}
        />
      ))}
    </span>
  );
}

/**
 * Where a priority sits on its scale: the first option is the highest. Maps
 * any number of options onto the three bars.
 */
export function priorityLevel(value: string | undefined, options: readonly string[]): number {
  if (!value) return 0;
  const index = options.indexOf(value);
  if (index < 0) return 0;
  return Math.max(1, Math.ceil((3 * (options.length - index)) / options.length));
}

/** A person who is not an Agent: a plain face in a soft circle, the same size as an avatar. */
export function PersonMark({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full bg-block text-text-3",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <IconUser size={Math.round(size * 0.6)} stroke={1.75} />
    </span>
  );
}
