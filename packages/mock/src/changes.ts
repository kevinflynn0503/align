import type { AssignItem, TimelineEvent, Task, TaskInput, TreeProposal } from "@align/contracts";
import { goalWithSource, hostText } from "@align/contracts";

import { type Bus, type MockChange, type MockState, nextId, now } from "./state.js";
import { MODULE_TYPE, stateOf, TASK_TYPE } from "./work-types.js";

/*
 * What the mock does when a coordinator writes (32 §8.2): the write happens,
 * a `system` message says so on the coordinator's Run, and a change record
 * remembers the file as it was — which is what the 撤销 button plays back.
 * Below that, the `assign` item a wake with no owner turns into (§8.1 rule 1).
 */

const NODES_YAML = ".work/nodes.yaml";
const text = (state: MockState) => hostText(state.project?.language);

/** Nodes and tasks as the real Host keeps them in `.work/nodes.yaml`, so the file and the objects agree. */
export function mirrorTasks(state: MockState): void {
  const quote = (v: string) => JSON.stringify(v);
  const lines = ["nodes:"];
  for (const a of state.areas.values()) {
    lines.push(
      `  - id: ${a.id}`,
      `    type: ${a.workType ?? MODULE_TYPE}`,
      `    title: ${quote(a.title)}`,
    );
    if (a.parentId) lines.push(`    parent: ${a.parentId}`);
    if (a.workState) lines.push(`    state: ${a.workState}`);
    if (a.owner) lines.push(`    assignment: ${JSON.stringify(a.owner)}`);
    if (a.ownerLabel) lines.push(`    owner: ${quote(a.ownerLabel)}`);
    if (a.summary) lines.push(`    goal: ${quote(a.summary)}`);
  }
  for (const t of state.tasks.values()) {
    lines.push(
      `  - id: ${t.id}`,
      `    type: ${t.workType ?? TASK_TYPE}`,
      `    title: ${quote(t.title)}`,
      `    parent: ${t.parentId ?? t.areaId}`,
      `    state: ${t.workState ?? stateOf(t.status)}`,
    );
    if (t.ownerLabel) lines.push(`    owner: ${quote(t.ownerLabel)}`);
    if (t.assignee) lines.push(`    assignment: ${JSON.stringify(t.assignee)}`);
    if (t.goal !== undefined) lines.push(`    goal: ${quote(t.goal)}`);
    if (t.acceptance) lines.push(`    acceptance: ${quote(t.acceptance)}`);
    lines.push(`    created_at: ${t.createdAt}`, `    updated_at: ${t.updatedAt}`);
  }
  state.files.set(NODES_YAML, `${lines.join("\n")}\n`);
}

function push(state: MockState, bus: Bus, runId: string, event: TimelineEvent): void {
  const list = state.events.get(runId) ?? [];
  list.push(event);
  state.events.set(runId, list);
  bus.emitEvent(runId, event);
  bus.emit("runs", [runId]);
}

/**
 * Records one coordinator write. `undo` is how the mock puts the objects back;
 * the recorded file contents are what a person is shown it would restore.
 */
export function recordChange<T>(
  state: MockState,
  bus: Bus,
  input: { runId: string; kind: MockChange["kind"]; undo: () => void },
  work: () => T,
  note: (result: T) => string,
): T {
  const before = state.files.get(NODES_YAML) ?? null;
  const result = work();
  mirrorTasks(state);
  const change: MockChange = {
    id: nextId("chg"),
    at: now(),
    runId: input.runId,
    kind: input.kind,
    files: [{ path: NODES_YAML, before, after: state.files.get(NODES_YAML) ?? null }],
    undo: input.undo,
  };
  state.changes.set(change.id, change);
  push(state, bus, input.runId, {
    kind: "message",
    at: now(),
    role: "system",
    text: note(result),
    changeId: change.id,
  });
  return result;
}

export function revertChange(state: MockState, bus: Bus, changeId: string): void {
  const change = state.changes.get(changeId);
  if (!change) throw new Error(text(state).errors.unknownChange(changeId));
  change.undo();
  state.changes.delete(changeId);
  mirrorTasks(state);
  bus.emit("tasks");
  if (state.runs.has(change.runId))
    push(state, bus, change.runId, {
      kind: "message",
      at: now(),
      role: "system",
      text: text(state).events.changeReverted,
    });
}

/**
 * The coordinator's own turn on its screen: it breaks the request into a task
 * under the first node and says so, the way a real coordinator does through
 * `align task create`. Nothing happens before there is a node to hang it on —
 * that is still the proposal flow.
 */
export function coordinatorWrite(
  state: MockState,
  bus: Bus,
  runId: string,
  request: string,
  create: (input: TaskInput) => Task,
): Task | null {
  const areaId = [...state.areas.values()][0]?.id;
  const title = request
    .split(/[。\n]/)[0]!
    .trim()
    .slice(0, 40);
  if (!areaId || !title) return null;
  let made: Task | null = null;
  return recordChange(
    state,
    bus,
    {
      runId,
      kind: "task.create",
      undo: () => {
        if (made) state.tasks.delete(made.id);
      },
    },
    () => (made = create({ title, areaId, acceptance: request })),
    (task) => text(state).events.taskCreated(task.id, task.title),
  );
}

/**
 * Accepted work keeps one canonical record. Registered documents remain references;
 * accepting a plan never manufactures a second module body or a legacy directory.
 */
export function acceptProposal(
  state: MockState,
  bus: Bus,
  inboxItemId: string,
  proposal: TreeProposal,
): void {
  for (const a of proposal.areas) {
    state.areas.set(a.id, {
      ...a,
      dir: "",
      workType: a.workType ?? MODULE_TYPE,
      workState: a.workState ?? "active",
      ownerLabel:
        a.ownerLabel ?? state.agents.get(a.owner?.kind === "agent" ? a.owner.id : "")?.name ?? "",
    });
  }
  const language = state.project?.language ?? "zh";
  const placed = new Set(proposal.tasks.map((t) => t.id));
  for (const { source, dependsOn, goal, ...t } of proposal.tasks)
    state.tasks.set(t.id, {
      ...t,
      ...(source || goal ? { goal: goalWithSource(goal ?? "", source, language) } : {}),
      // A prerequisite the person left out of the accepted plan is not a prerequisite any more.
      ...(dependsOn?.length
        ? { dependsOn: dependsOn.filter((id) => placed.has(id) || state.tasks.has(id)) }
        : {}),
      status: "todo",
      assignee: t.assignee ?? null,
      workType: TASK_TYPE,
      workState: "ready",
      ownerLabel: "",
      createdAt: now(),
      updatedAt: now(),
    });
  state.inbox.delete(inboxItemId);
  mirrorTasks(state);
  bus.emit("areas");
  bus.emit("tasks");
  bus.emit("inbox", [inboxItemId]);
}

/** Nobody owns the task that was woken: a person picks who takes it (32 §8.1 rule 1). */
export function askAssign(state: MockState, bus: Bus, task: Task): string {
  const existing = [...state.inbox.values()].find(
    (i) => i.kind === "assign" && i.taskId === task.id,
  );
  if (existing) return existing.id;
  const item: AssignItem = {
    id: nextId("inbox"),
    kind: "assign",
    runId: null,
    taskId: task.id,
    agentId: null,
    createdAt: now(),
    title: text(state).events.assignTitle(task.title),
    body: text(state).events.assignBody,
    candidates: [...state.agents.values()].filter((a) => !a.archived).map((a) => a.id),
  };
  state.inbox.set(item.id, item);
  bus.emit("inbox", [item.id]);
  return item.id;
}
