import type { TaskStatus } from "./objects.js";

/*
 * What a work state MEANS. This is the only place that decides it.
 *
 * A project declares its own states in `.work/definition.yaml`: the set, their
 * order, their labels, and the role of the type that carries them. Everything
 * here is read off that declaration — the state set and the sequence come from
 * the project, never from this file. Two things cannot be read off it and so
 * live here, once:
 *
 *  - `WORD` — the phase the words this product ships with mean. A project that
 *    uses other words is not punished for it: `phaseOf` then falls back to the
 *    declared SEQUENCE (first = not started, last = finished, anything between
 *    = being worked on), which is why `research`'s `question / investigating /
 *    concluded` reads as todo / running / done without this file knowing them.
 *  - `STATES_FOR` — which state a status is written back as, in preference
 *    order, because "stopped" has to pick one of several open states.
 *
 * `active` is role-dependent, and getting it wrong was the original bug: on a
 * project or a module (`role: project|scope`) `active` is 持续维护 — a scope
 * someone keeps up, NOT a Run in flight. Only a `work`/`task` type that
 * declares `active` means running by it.
 */

/** The part of a declared work type that decides what its states mean. */
export interface WorkStateDeclaration {
  readonly id?: string;
  /** `project` | `scope` | `work` | `task`, as declared. */
  readonly role: string;
  /** The declared state set, in declaration order. */
  readonly states: readonly string[];
  readonly stateLabels?: Readonly<Record<string, string>>;
}

/**
 * The lifecycle a state puts its work in. Wider than `TaskStatus` on purpose:
 * `maintained` and `canceled` are distinct facts that both collapse into one
 * `TaskStatus`, and collapsing them early is what made a maintained Area look
 * like a running Run and a canceled node look unfinished.
 */
export type WorkPhase =
  | "open"
  | "running"
  | "maintained"
  | "paused"
  | "blocked"
  | "review"
  | "done"
  | "canceled"
  | "archived";

/** The phase the words this product ships with mean. `active` is decided by role instead. */
const WORD: Readonly<Record<string, WorkPhase>> = {
  draft: "open",
  ready: "open",
  todo: "open",
  backlog: "open",
  in_progress: "running",
  running: "running",
  blocked: "blocked",
  waiting: "blocked",
  review: "review",
  done: "done",
  canceled: "canceled",
  cancelled: "canceled",
  archived: "archived",
  paused: "paused",
};

const STATUS_OF_PHASE: Readonly<Record<WorkPhase, TaskStatus>> = {
  open: "todo",
  // a scope being kept up is not a Run in flight, and neither is a paused one
  maintained: "todo",
  paused: "todo",
  running: "running",
  blocked: "waiting",
  review: "review",
  done: "done",
  // closed without finishing: still closed, and the five-word ladder has no other word for it
  canceled: "done",
  archived: "done",
};

/** The states, in preference order, a status is written back as when the type declares one. */
const STATES_FOR: Readonly<Record<TaskStatus, readonly string[]>> = {
  todo: ["ready", "todo", "draft"],
  running: ["in_progress", "running", "active"],
  waiting: ["blocked", "waiting"],
  review: ["review"],
  done: ["done"],
};

const CLOSED: readonly WorkPhase[] = ["done", "canceled", "archived"];

/** What a state means for work of this declared type. */
export function workPhase(
  type: WorkStateDeclaration | undefined,
  state: string | undefined,
): WorkPhase {
  if (!state) return "open";
  if (state === "active")
    return type?.role === "work" || type?.role === "task" ? "running" : "maintained";
  const word = WORD[state];
  if (word) return word;
  const states = type?.states ?? [];
  const at = states.indexOf(state);
  if (at <= 0) return "open";
  return at === states.length - 1 ? "done" : "running";
}

/** The five-word execution status a state reads as (`Task.status`, the Run sync vocabulary). */
export function workStatus(
  type: WorkStateDeclaration | undefined,
  state: string | undefined,
): TaskStatus {
  return STATUS_OF_PHASE[workPhase(type, state)];
}

/** Whether this state ends the work: finished, canceled or archived all count. */
export function workStateClosed(
  type: WorkStateDeclaration | undefined,
  state: string | undefined,
): boolean {
  return CLOSED.includes(workPhase(type, state));
}

/** Whether this state means work is in flight right now. */
export function workStateRunning(
  type: WorkStateDeclaration | undefined,
  state: string | undefined,
): boolean {
  return workPhase(type, state) === "running";
}

/** The state's label as the project declares it; the raw state when it declares none. */
export function workStateLabel(
  type: WorkStateDeclaration | undefined,
  state: string | undefined,
): string | undefined {
  if (!state) return undefined;
  return type?.stateLabels?.[state] ?? state;
}

/**
 * The state a work of this type moves to for `status`. A state that already
 * means that status is kept (a stopped Run hands a `draft` back as `draft`,
 * not `ready`); otherwise the type's preferred word, and failing that the
 * first state it declares that means it. What comes out is always a state the
 * type declares: work carrying no state yet (`current` is `""`, as a freshly
 * created node does) reads as todo, but `""` is not a word to hand back, so it
 * is resolved like any other status.
 */
export function workStateFor(
  type: WorkStateDeclaration,
  current: string,
  status: TaskStatus,
): string {
  if (type.states.includes(current) && workStatus(type, current) === status) return current;
  const next =
    STATES_FOR[status].find(
      (state) => type.states.includes(state) && workStatus(type, state) === status,
    ) ?? type.states.find((state) => workStatus(type, state) === status);
  if (!next) throw new Error(`Work type ${type.id ?? "?"} has no state for task status ${status}`);
  return next;
}

/**
 * Whether a piece of work is over (`done`, `canceled`, `archived`, or a plain `done` status).
 * One rule for every screen and for the Host's counts, so a number never changes because a
 * different place asked.
 */
export function workIsClosed(
  types: readonly WorkStateDeclaration[] | undefined,
  work: {
    readonly workType?: string | undefined;
    readonly workState?: string | undefined;
    readonly status?: string | undefined;
  },
): boolean {
  if (work.workState) {
    const own = types?.find((type) => type.id === work.workType);
    const declaring =
      types?.find((type) => type.role === "task" && type.states.includes(work.workState!)) ??
      types?.find((type) => type.states.includes(work.workState!));
    return workStateClosed(own ?? declaring, work.workState);
  }
  return work.status === "done";
}
