import { updateTask } from "./tree.js";
import type { ExecutionAssignee } from "@align/contracts";
import { MockPeople } from "./people.js";
import type {
  Agent,
  HostText,
  InboxItem,
  RejectDelivery,
  Review,
  Run,
  TimelineEvent,
  Task,
  TurnOptions,
  Workspace,
} from "@align/contracts";
import {
  areaChain,
  effectiveAssignment,
  sameAssignee,
  hostText,
  staleExecutionMessage,
} from "@align/contracts";
import { executableTask, executionBasis } from "./dependencies.js";

import { releaseBoardClaim } from "./board.js";
import { askAssign } from "./changes.js";
import type { FakeAgentRuntime } from "./fake-agent.js";
import { type Bus, type MockState, nextId, now } from "./state.js";
import { withStatus } from "./work-types.js";

/**
 * Starting, steering and ending Runs in the mock: the same rules the real
 * Engine enforces (per-Profile `maxConcurrent` queueing, one live Run per Task,
 * an archived Agent owns nothing, an ownerless task asks a person) driving the
 * scripted agent.
 */

export interface Exec {
  readonly state: MockState;
  readonly bus: Bus;
  readonly agents: FakeAgentRuntime;
}

interface QueuedRun {
  readonly runId: string;
  readonly taskId: string;
  readonly notes: string[];
}

const agentQueues = new WeakMap<MockState, Map<string, QueuedRun[]>>();

function queuesOf(state: MockState): Map<string, QueuedRun[]> {
  let map = agentQueues.get(state);
  if (!map) {
    map = new Map();
    agentQueues.set(state, map);
  }
  return map;
}

function queueFor(state: MockState, agentId: string): QueuedRun[] {
  const map = queuesOf(state);
  let list = map.get(agentId);
  if (!list) {
    list = [];
    map.set(agentId, list);
  }
  return list;
}

function removeFromQueues(state: MockState, runId: string): boolean {
  const map = agentQueues.get(state);
  if (!map) return false;
  let removed = false;
  for (const [agentId, list] of map) {
    const next = list.filter((entry) => entry.runId !== runId);
    if (next.length !== list.length) {
      removed = true;
      if (next.length) map.set(agentId, next);
      else map.delete(agentId);
    }
  }
  return removed;
}

const text = (e: Exec): HostText => hostText(e.state.project?.language);

export function isTerminal(run: Run): boolean {
  return run.outcome === "done" || run.outcome === "failed" || run.outcome === "stopped";
}

export function isLive(run: Run): boolean {
  return run.outcome === "running" || run.outcome === "waiting_human";
}

function maxConcurrencyFor(agent: Agent): number {
  const raw = agent.maxConcurrent;
  return typeof raw === "number" && Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1;
}

function activeRunCount(state: MockState, agentId: string): number {
  let count = 0;
  for (const run of state.runs.values()) {
    if (run.agentId === agentId && Boolean(run.taskId) && isLive(run) && !run.queued) count += 1;
  }
  return count;
}

function resolveChannelId(state: MockState, areaId: string): string | undefined {
  let current = state.areas.get(areaId);
  if (!current) return areaId || undefined;
  const seen = new Set<string>();
  while (current.parentId && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = state.areas.get(current.parentId);
    if (!parent || parent.parentId === null) break;
    current = parent;
  }
  return current.id;
}

/** Per-turn override when given, else the Agent's (or the Run's previous) setting. */
export function turnSettings(
  base: { readonly model: string; readonly effort: string; readonly serviceTier?: string },
  options?: TurnOptions,
): { model: string; effort: string; serviceTier?: string } {
  const serviceTier = options?.serviceTier ?? base.serviceTier;
  return {
    model: options?.model ?? base.model,
    effort: options?.effort ?? base.effort,
    ...(serviceTier !== undefined ? { serviceTier } : {}),
  };
}

function freshRun(
  over: Pick<Run, "taskId" | "agentId" | "workspaceId"> & Pick<Run, "channelId" | "queued">,
  base: { readonly model: string; readonly effort: string; readonly serviceTier?: string },
  options?: TurnOptions,
): Run {
  return {
    id: nextId("run"),
    ...over,
    ...turnSettings(base, options),
    outcome: "running",
    startedAt: now(),
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: now(),
  };
}

export function openChatRun(
  e: Exec,
  agent: Agent,
  taskId: string,
  options?: TurnOptions,
  chosenRunId?: string,
): Run {
  const run = {
    ...freshRun({ taskId, agentId: agent.id, workspaceId: "" }, agent, options),
    ...(chosenRunId ? { id: chosenRunId } : {}),
  };
  e.state.runs.set(run.id, run);
  e.state.events.set(run.id, []);
  e.bus.emit("runs", [run.id]);
  return run;
}
export function openConversationRun(
  e: Exec,
  input: import("@align/contracts").ConversationTurnInput,
  options?: TurnOptions,
): Run {
  const agent = e.state.agents.get(input.agentId);
  if (!agent || agent.archived) throw new Error("Agent is unavailable");
  if (
    [...e.state.runs.values()].some(
      (r) =>
        (r.outcome === "running" || r.outcome === "waiting_human") &&
        (r.agentId === agent.id || r.conversationId === input.conversationId),
    )
  )
    throw new Error(text(e).errors.agentBusy(agent.name));
  const run: Run = {
    ...freshRun({ taskId: "", agentId: agent.id, workspaceId: "" }, agent, options),
    conversationId: input.conversationId,
    contextSnapshotId: input.id,
    purpose: "chat",
  };
  e.state.runs.set(run.id, run);
  e.state.events.set(run.id, []);
  e.bus.emit("runs", [run.id]);
  e.agents.chat(run.id, input.text);
  return run;
}

function provision(e: Exec, task: Task, agent: Agent): Workspace {
  const existing = [...e.state.workspaces.values()].find((w) => w.taskId === task.id);
  if (existing) return existing;
  const slug = task.id.replace(/^t-/, "");
  const chain = areaChain([...e.state.areas.values()], task.areaId);
  const channelWorktree = [...chain]
    .reverse()
    .find((area) => area.policy?.worktreeIsolation !== undefined)?.policy?.worktreeIsolation;
  const effectiveIsolation =
    channelWorktree === true ? "worktree" : channelWorktree === false ? "shared" : agent.isolation;
  const ws: Workspace = {
    id: nextId("ws"),
    kind: effectiveIsolation,
    path:
      effectiveIsolation === "worktree"
        ? `.align-worktrees/${slug}`
        : (e.state.project?.repoRoot ?? "."),
    branch: effectiveIsolation === "worktree" ? `agent/${slug}` : null,
    baseCommit: "a1b2c3d",
    dirty: false,
    taskId: task.id,
  };
  e.state.workspaces.set(ws.id, ws);
  e.bus.emit("workspaces", [ws.id]);
  return ws;
}

function admitTaskRun(
  e: Exec,
  agent: Agent,
  task: Task,
  run: Run,
  assignee: ExecutionAssignee | null,
): Run {
  const limit = maxConcurrencyFor(agent);
  const active = activeRunCount(e.state, agent.id);
  if (active < limit) {
    e.state.runs.set(run.id, run);
    e.state.events.set(run.id, []);
    e.state.tasks.set(task.id, {
      ...withStatus(task, "running"),
      assignee: assignee ?? task.assignee,
      ownerLabel: task.ownerLabel || agent.name,
      updatedAt: now(),
    });
    e.bus.emit("runs", [run.id]);
    e.bus.emit("tasks", [task.id]);
    e.agents.script(run, task);
    return run;
  }

  const queue = queueFor(e.state, agent.id);
  const ahead = active + queue.length;
  const queuedRun: Run = { ...run, queued: true };
  const queuedEvent: TimelineEvent = {
    kind: "progress",
    at: now(),
    text: text(e).events.queued(ahead),
  };
  e.state.runs.set(queuedRun.id, queuedRun);
  e.state.events.set(queuedRun.id, [queuedEvent]);
  e.state.tasks.set(task.id, {
    ...task,
    assignee: assignee ?? task.assignee,
    ownerLabel: task.ownerLabel || agent.name,
    updatedAt: now(),
  });
  queue.push({ runId: queuedRun.id, taskId: task.id, notes: [] });
  e.bus.emit("runs", [queuedRun.id]);
  e.bus.emit("tasks", [task.id]);
  return queuedRun;
}

export function drainAgentQueue(e: Exec, agentId: string): void {
  const agent = e.state.agents.get(agentId);
  if (!agent || agent.archived) return;
  const limit = maxConcurrencyFor(agent);
  const queue = queueFor(e.state, agentId);
  while (activeRunCount(e.state, agentId) < limit && queue.length > 0) {
    const next = queue.shift()!;
    const run = e.state.runs.get(next.runId);
    const task = e.state.tasks.get(next.taskId);
    if (!run || !isLive(run) || !task) continue;
    const started: Run = { ...run, queued: false, lastActivity: now() };
    const updatedTask: Task = { ...withStatus(task, "running"), updatedAt: now() };
    e.state.runs.set(started.id, started);
    e.state.tasks.set(updatedTask.id, updatedTask);
    e.bus.emit("runs", [started.id]);
    e.bus.emit("tasks", [updatedTask.id]);
    e.agents.script(started, updatedTask);
    for (const note of next.notes) e.agents.reply(started.id, note);
  }
}

export function onRunEnded(e: Exec, run: Run): void {
  removeFromQueues(e.state, run.id);
  releaseBoardClaim(e.state, e.bus, run.id);
  drainAgentQueue(e, run.agentId);
}

export function stopRun(e: Exec, runId: string): void {
  const run = e.state.runs.get(runId);
  if (!run) throw new Error(text(e).errors.unknownRun(runId));
  const wasQueued = removeFromQueues(e.state, runId);
  if (run.queued || wasQueued) e.state.runs.set(runId, { ...run, queued: false });
  e.agents.stop(runId);
}

export async function dispatch(
  e: Exec,
  taskId: string,
  target?: ExecutionAssignee,
  options?: TurnOptions,
): Promise<Run> {
  const t = text(e);
  let task = executableTask(e.state, taskId);
  const roster = [...e.state.agents.values()];
  const assignment = target ?? effectiveAssignment(task, [...e.state.areas.values()], roster);
  // Nobody to run it: a person is asked who should (32 §8.1 rule 1), and the
  // caller is still told no Run started.
  if (!assignment) {
    askAssign(e.state, e.bus, task);
    throw new Error(t.errors.noOwner);
  }
  if (assignment.kind === "person") throw new Error("ASSIGNEE_NOT_EXECUTABLE");
  new MockPeople(e.state, e.bus).assertAssignment(assignment);
  const resolved = assignment.id;
  const agent = e.state.agents.get(resolved);
  if (!agent) throw new Error(t.errors.unknownAgent(resolved));
  if (agent.archived) throw new Error(t.errors.archived(agent.name));
  for (const r of e.state.runs.values()) {
    if (r.taskId === taskId && isLive(r)) throw new Error(t.errors.taskAlreadyRunning);
  }
  if (target && !sameAssignee(task.assignee, target))
    task = updateTask(e.state, e.bus, t, taskId, { assignee: target });
  const workspace = provision(e, task, agent);
  const channelId = resolveChannelId(e.state, task.areaId);
  const run = freshRun(
    { taskId, agentId: agent.id, workspaceId: workspace.id, ...(channelId ? { channelId } : {}) },
    agent,
    options,
  );
  e.state.executionInputs.set(run.id, executionBasis(e.state, task));
  return admitTaskRun(e, agent, task, run, target ?? null);
}

/**
 * Continue an `interrupted` Run (32 §11.4): a new Run on the same task, Agent
 * and workspace; the old Run keeps saying what happened to it.
 */
export async function resumeRun(e: Exec, runId: string): Promise<Run> {
  const t = text(e);
  const run = e.state.runs.get(runId);
  if (!run) throw new Error(t.errors.unknownRun(runId));
  // like the real Host: a Run that did not finish (cut short, stopped or failed) carries on
  if (run.outcome !== "interrupted" && run.outcome !== "stopped" && run.outcome !== "failed")
    throw new Error(t.events.notResumable);
  const task = executableTask(e.state, run.taskId);
  const agent = e.state.agents.get(run.agentId);
  if (!agent) throw new Error(t.errors.unknownAgent(run.agentId));
  for (const r of e.state.runs.values()) {
    if (r.taskId === task.id && isLive(r)) throw new Error(t.errors.taskAlreadyRunning);
  }
  const channelId = run.channelId ?? resolveChannelId(e.state, task.areaId);
  const next = freshRun(
    {
      taskId: task.id,
      agentId: agent.id,
      workspaceId: run.workspaceId,
      ...(channelId ? { channelId } : {}),
    },
    agent,
  );
  e.state.executionInputs.set(next.id, executionBasis(e.state, task));
  return admitTaskRun(e, agent, task, next, null);
}

/** What a Host restart leaves a live Run as (32 §4.5): `interrupted`, and resumable. */
export function interruptRun(e: Exec, runId: string): void {
  const run = e.state.runs.get(runId);
  if (!run || !isLive(run)) return;
  const interrupted: Run = {
    ...run,
    outcome: "interrupted",
    ...(run.queued ? { queued: false } : {}),
    endedAt: now(),
  };
  e.state.runs.set(runId, interrupted);
  const event: TimelineEvent = { kind: "status", at: now(), outcome: "interrupted" };
  e.state.events.set(runId, [...(e.state.events.get(runId) ?? []), event]);
  e.bus.emitEvent(runId, event);
  e.bus.emit("runs", [runId]);
  onRunEnded(e, interrupted);
}

/**
 * `onTurn` runs once the human's sentence is on the Run and before the agent
 * answers: that is where the Host's own writes for this turn belong (32 §8.2),
 * so they reach a reader of the Run's stream before it closes.
 */
export async function say(
  e: Exec,
  target: { runId: string } | { agentId: string; taskId?: string },
  message: string,
  options?: TurnOptions,
  onTurn?: (run: Run) => void,
): Promise<Run> {
  const t = text(e);
  if ("runId" in target) {
    const run = e.state.runs.get(target.runId);
    if (!run) throw new Error(t.errors.unknownRun(target.runId));
    if (run.taskId) executableTask(e.state, run.taskId);
    if (options) e.state.runs.set(run.id, { ...run, ...turnSettings(run, options) });
    const turn = () => onTurn?.(run);
    // A live Run just hears the message; a finished one is reopened for another exchange.
    if (isTerminal(run)) e.agents.chat(run.id, message, turn);
    else e.agents.reply(run.id, message, turn);
    return e.state.runs.get(run.id) ?? run;
  }
  if (target.taskId) executableTask(e.state, target.taskId);
  const runs = [...e.state.runs.values()].filter((r) => r.agentId === target.agentId && isLive(r));
  const live =
    (target.taskId ? runs.find((r) => r.taskId === target.taskId) : undefined) ??
    runs.find((r) => !r.queued) ??
    runs[0];
  if (live?.conversationId) throw new Error(t.errors.agentBusy(target.agentId));
  if (live) return say(e, { runId: live.id }, message, options, onTurn);
  const agent = e.state.agents.get(target.agentId);
  if (!agent) throw new Error(t.errors.unknownAgent(target.agentId));
  // Idle agent: open a chat Run, by default not bound to a task.
  const run = openChatRun(e, agent, target.taskId ?? "", options);
  e.agents.chat(run.id, message, () => onTurn?.(run));
  return run;
}

export async function merge(e: Exec, runId: string): Promise<Review> {
  const review = e.state.reviews.get(runId);
  const run = e.state.runs.get(runId);
  if (!review || !run) throw new Error(text(e).errors.noReview);
  const currentTask = executableTask(e.state, run.taskId);
  if (review.decision !== "pending" || run.outcome !== "done")
    throw new Error(text(e).errors.noReview);
  const basis = e.state.executionInputs.get(runId);
  // Seeded fixtures predate a run receipt; newly executed runs always have one.
  if (basis !== undefined && basis !== executionBasis(e.state, currentTask))
    throw new Error(staleExecutionMessage(e.state.project?.language));
  if (review.checks.some((check) => check.exitCode !== 0)) throw new Error("Checks failed");
  const decided: Review = { ...review, decision: "merged", decidedAt: now() };
  e.state.reviews.set(runId, decided);
  const task = e.state.tasks.get(run.taskId);
  if (task) {
    e.state.tasks.set(task.id, { ...withStatus(task, "done"), updatedAt: now() });
    e.bus.emit("tasks", [task.id]);
  }
  e.state.workspaces.delete(run.workspaceId);
  e.bus.emit("workspaces", [run.workspaceId]);
  e.bus.emit("reviews", [runId]);
  e.agents.decided(runId, "merged");
  return decided;
}

/**
 * What a merge that hit a conflict leaves behind (32 §9): a `conflict` item in
 * the Inbox, with the Review still pending so the change can be looked at
 * again. The mock has no git, so this is how a caller asks for that state.
 */
export function conflictOnRun(e: Exec, runId: string, files: readonly string[]): string {
  const run = e.state.runs.get(runId);
  const t = text(e);
  if (!run) throw new Error(t.errors.unknownRun(runId));
  const branch = e.state.workspaces.get(run.workspaceId)?.branch ?? run.workspaceId;
  const item: InboxItem = {
    id: nextId("inbox"),
    kind: "conflict",
    runId,
    taskId: run.taskId,
    agentId: run.agentId,
    createdAt: now(),
    title: t.events.mergeConflictTitle(branch),
    body: t.events.mergeConflictBody,
    files: [...files],
  };
  e.state.inbox.set(item.id, item);
  e.bus.emit("inbox", [item.id]);
  return item.id;
}

export async function reject(e: Exec, runId: string, reason: string): Promise<Review> {
  const t = text(e);
  const review = e.state.reviews.get(runId);
  const run = e.state.runs.get(runId);
  if (!review || !run) throw new Error(t.errors.noReview);
  let delivery: RejectDelivery = "waiting";
  const task = e.state.tasks.get(run.taskId);
  if (task) {
    e.state.tasks.set(task.id, { ...withStatus(task, "todo"), updatedAt: now() });
    e.bus.emit("tasks", [task.id]);
    try {
      const next = await dispatch(e, task.id, { kind: "agent", id: run.agentId });
      const rejectionNote = t.events.rejected(reason);
      delivery = next.queued ? "queued" : "started";
      if (next.queued) {
        queueFor(e.state, run.agentId)
          .find((entry) => entry.runId === next.id)
          ?.notes.push(rejectionNote);
      } else {
        e.agents.reply(next.id, rejectionNote);
      }
    } catch {
      // Agent unavailable: the Task waits in todo with the reason recorded.
    }
  }
  const decided: Review = {
    ...review,
    decision: "rejected",
    rejectReason: reason,
    rejectDelivery: delivery,
    decidedAt: now(),
  };
  e.state.reviews.set(runId, decided);
  e.bus.emit("reviews", [runId]);
  // The reason lands on the rejected Run's timeline so it is part of the Task
  // history whether or not the Agent can pick the work up again right now.
  e.agents.decided(runId, "rejected", reason, delivery);
  return decided;
}
