import { workIsClosed as sharedWorkIsClosed } from "@align/contracts";
import { workPhase, workStateRunning, type WorkPhase } from "@align/contracts";

import type { TaskStatus, WorkFields, WorkType } from "../data/model.js";

/*
 * The UI's way in to the one place that decides what a work state means
 * (`@align/contracts` work-states, the same function the real Host reads a
 * `.work` state with). Nothing here has a word list of its own: the state set,
 * the labels and the order all come from the project's declaration, and the
 * meaning comes from the authority.
 */

export type { WorkPhase };

export function workType(types: readonly WorkType[] | undefined, id: string | undefined) {
  return types?.find((type) => type.id === id);
}

export function workStateChoices(
  types: readonly WorkType[] | undefined,
  works: readonly WorkFields[],
) {
  const choices = new Map<string, string>();
  for (const type of types ?? [])
    if (type.role === "task")
      for (const state of type.states) choices.set(state, type.stateLabels[state] ?? state);
  for (const work of works)
    if (work.workState && !choices.has(work.workState)) choices.set(work.workState, work.workState);
  return [...choices].map(([value, label]) => ({ value, label }));
}

/** The work's state as its type names it; `undefined` for work that carries no `.work` state. */
export function workStateLabel(
  types: readonly WorkType[] | undefined,
  work: WorkFields,
): string | undefined {
  if (!work.workState) return undefined;
  return workType(types, work.workType)?.stateLabels[work.workState] ?? work.workState;
}

export function canContain(
  types: readonly WorkType[] | undefined,
  parentType: string | undefined,
  childType: string | undefined,
) {
  return Boolean(childType && workType(types, parentType)?.children.includes(childType));
}

/**
 * The type that declares this state, preferring a task type: a board column is
 * a task state, and a state a project declares on several types means the same
 * on all of them.
 */
function declaring(types: readonly WorkType[] | undefined, state: string) {
  return (
    types?.find((type) => type.role === "task" && type.states.includes(state)) ??
    types?.find((type) => type.states.includes(state))
  );
}

/** What a declared state means, on its own — a board column has no task of its own to ask. */
export function statePhase(types: readonly WorkType[] | undefined, state: string): WorkPhase {
  return workPhase(declaring(types, state), state);
}

/**
 * Whether this work is over. `done`, `canceled` and `archived` all end it, and
 * they end it in every screen: the sidebar, the work rows and the detail ask
 * this one question instead of three different ones.
 */
export function workIsClosed(
  types: readonly WorkType[] | undefined,
  work: WorkFields & { status?: TaskStatus },
): boolean {
  return sharedWorkIsClosed(types, work);
}

/**
 * Whether the work's own state says it is in flight (an `active` module is maintained, not running).
 *
 * The other direction — which state one of the five execution statuses means —
 * is deliberately absent here: the Host holds the declaration and translates a
 * `status` in a `TaskPatch` itself, so the UI has no second translation to keep
 * in step with it.
 */
export function workIsRunning(types: readonly WorkType[] | undefined, work: WorkFields): boolean {
  if (!work.workState) return false;
  return workStateRunning(
    workType(types, work.workType) ?? declaring(types, work.workState),
    work.workState,
  );
}
