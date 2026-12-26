import { MockPeople } from "./people.js";
import type { WorkAssignee } from "@align/contracts";
import type {
  Agent,
  AgentInput,
  Area,
  AreaInput,
  HostText,
  Task,
  TaskInput,
  TaskPatch,
  WorkTypeDefinition,
} from "@align/contracts";
import {
  boardTaskChanges,
  sameAssignee,
  workStateFor,
  workStatus,
  normalizeAgentConfiguration,
} from "@align/contracts";

import { postBoardEntry } from "./board.js";
import { mirrorTasks } from "./changes.js";
import { recordOf, removeRecord } from "./records.js";
import { type Bus, type MockState, nextId, now } from "./state.js";
import { statusOf, TASK_TYPE, workType } from "./work-types.js";

/*
 * Writes to the work tree the real Host keeps under `.work/`: tasks, nodes and
 * agents. Every one of them mirrors `nodes.yaml` afterwards, so what a person
 * browses agrees with the objects; a node that is also a record (需求 / 缺陷)
 * keeps its table row in step.
 */

export function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

function recordChange(state: MockState, bus: Bus, task: Task, previous?: Task) {
  for (const change of boardTaskChanges(previous, task, [...state.areas.values()], state.project))
    postBoardEntry(state, bus, change.post, change.transition);
}

export function createTask(state: MockState, bus: Bus, input: TaskInput): Task {
  assertAssignment(state, bus, input.assignee);
  const type = workType(input.workType ?? TASK_TYPE);
  const workState = input.workState ?? type?.states[0] ?? "";
  const task: Task = {
    id: nextId("t"),
    title: input.title,
    ...(input.goal !== undefined ? { goal: input.goal } : {}),
    areaId: input.areaId,
    parentId: input.parentId ?? null,
    status: statusOf(workState),
    assignee: input.assignee ?? null,
    acceptance: input.acceptance ?? "",
    dependsOn: input.dependsOn ?? [],
    workType: type?.id ?? TASK_TYPE,
    workState,
    ownerLabel:
      input.ownerLabel ??
      state.agents.get(input.assignee?.kind === "agent" ? input.assignee.id : "")?.name ??
      "",
    createdAt: now(),
    updatedAt: now(),
  };
  state.tasks.set(task.id, task);
  recordChange(state, bus, task);
  mirrorTasks(state);
  bus.emit("tasks", [task.id]);
  return task;
}

/**
 * The declared type this work carries, preferring the project's own declaration
 * over the demo's: a project whose task states are `question / investigating /
 * concluded` is read in its own words, not in this file's.
 */
function declaredType(state: MockState, task: Task): WorkTypeDefinition | undefined {
  const id = task.workType ?? TASK_TYPE;
  return state.project?.workTypes?.find((type) => type.id === id) ?? workType(id);
}

export function updateTask(
  state: MockState,
  bus: Bus,
  text: HostText,
  id: string,
  patch: TaskPatch,
): Task {
  assertAssignment(state, bus, patch.assignee);
  const current = state.tasks.get(id);
  if (!current) throw new Error(text.errors.unknownTask(id));
  const { status, ...fields } = patch;
  const type = declaredType(state, current);
  // `status` is a request, not a field: the Host holds the declaration, so it is
  // the Host that resolves which declared state means that status — the real one
  // does it in `workflow-nodes.ts`, through the same authority. A `workState`
  // already names a state and wins; a status the type declares no state for
  // throws out of `workStateFor` instead of being written as something near it.
  const workState =
    fields.workState ??
    (status !== undefined && type
      ? workStateFor(type, current.workState ?? "", status)
      : undefined);
  const merged: Task = {
    ...current,
    ...stripUndefined(fields),
    updatedAt: now(),
  };
  // the `.work` state is the truth the real Host derives the status from; an
  // Agent named as assignee also becomes the owner label unless one was given
  const next: Task = {
    ...merged,
    ...(workState !== undefined
      ? { workState, status: workStatus(type, workState) }
      : status !== undefined
        ? { status }
        : {}),
    ...(patch.assignee && patch.ownerLabel === undefined && !current.ownerLabel
      ? {
          ownerLabel:
            state.agents.get(patch.assignee.kind === "agent" ? patch.assignee.id : "")?.name ?? "",
        }
      : {}),
  };
  state.tasks.set(id, next);
  recordChange(state, bus, next, current);
  mirrorTasks(state);
  bus.emit("tasks", [id]);
  return next;
}

/** Children are kept; they lose their parent, as they do on disk. */
export function deleteTask(
  state: MockState,
  bus: Bus,
  id: string,
  options?: { readonly withContents?: boolean },
): void {
  if (options?.withContents) {
    const doomed = new Set([id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const t of state.tasks.values())
        if (t.parentId && doomed.has(t.parentId) && !doomed.has(t.id)) {
          doomed.add(t.id);
          grew = true;
        }
    }
    for (const run of state.runs.values())
      if (doomed.has(run.taskId) && (run.outcome === "running" || run.outcome === "waiting_human"))
        throw new Error("A Run is still active inside; stop it first");
    for (const t of [...state.tasks.values()]) {
      if (doomed.has(t.id)) state.tasks.delete(t.id);
      else if (t.dependsOn?.some((d) => doomed.has(d)))
        state.tasks.set(t.id, { ...t, dependsOn: t.dependsOn.filter((d) => !doomed.has(d)) });
    }
    mirrorTasks(state);
    bus.emit("tasks", [...doomed]);
    return;
  }
  for (const t of state.tasks.values())
    if (t.parentId === id) state.tasks.set(t.id, { ...t, parentId: null });
  state.tasks.delete(id);
  mirrorTasks(state);
  bus.emit("tasks", [id]);
}

export function deleteArea(
  state: MockState,
  bus: Bus,
  text: HostText,
  id: string,
  options?: { readonly withContents?: boolean },
): void {
  if (!state.areas.get(id)) return;
  if (!options?.withContents) {
    if ([...state.areas.values()].some((a) => a.parentId === id))
      throw new Error(text.errors.deleteChildrenFirst);
    if ([...state.tasks.values()].some((t) => t.areaId === id))
      throw new Error(text.errors.moveTasksFirst);
    state.areas.delete(id);
    removeRecord(state, bus, id);
    mirrorTasks(state);
    bus.emit("areas", [id]);
    return;
  }
  const doomed = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const a of state.areas.values())
      if (a.parentId && doomed.has(a.parentId) && !doomed.has(a.id)) {
        doomed.add(a.id);
        grew = true;
      }
  }
  const tasks = [...state.tasks.values()].filter((t) => doomed.has(t.areaId));
  const taskIds = new Set(tasks.map((t) => t.id));
  for (const run of state.runs.values())
    if (taskIds.has(run.taskId) && (run.outcome === "running" || run.outcome === "waiting_human"))
      throw new Error("A Run is still active inside; stop it first");
  for (const t of tasks) state.tasks.delete(t.id);
  for (const areaId of doomed) {
    state.areas.delete(areaId);
    removeRecord(state, bus, areaId);
  }
  mirrorTasks(state);
  if (tasks.length) bus.emit("tasks", [...taskIds]);
  bus.emit("areas", [...doomed]);
}

/** A `.work` node has no implicit context directory. */
export function saveArea(state: MockState, bus: Bus, input: AreaInput): Area {
  assertAssignment(state, bus, input.owner);
  const { replaceOwner: _replaceOwner, ...values } = input;
  const before = state.areas.get(input.id);
  const area: Area = {
    ...values,
    dir: "",
    ...(values.policy === undefined && before?.policy ? { policy: before.policy } : {}),
  };
  state.areas.set(area.id, area);
  recordOf(state, area);
  mirrorTasks(state);
  bus.emit("areas", [area.id]);
  return area;
}

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const rounded = Math.floor(value);
  return rounded > 0 ? rounded : undefined;
}

export function saveAgent(state: MockState, bus: Bus, input: AgentInput): Agent {
  const maxConcurrent = positiveInt(input.maxConcurrent);
  const { maxConcurrent: _ignoredMaxConcurrent, ...restInput } = input;
  const agent: Agent = {
    ...restInput,
    ...normalizeAgentConfiguration(input),
    effort: input.effort ?? "",
    archived: input.archived ?? false,
    ...(maxConcurrent !== undefined ? { maxConcurrent } : {}),
  };
  state.agents.set(agent.id, agent);
  bus.emit("agents", [agent.id]);
  return agent;
}

function assertAssignment(
  state: MockState,
  bus: Bus,
  value: WorkAssignee | null | undefined,
): void {
  new MockPeople(state, bus).assertAssignment(value);
}
