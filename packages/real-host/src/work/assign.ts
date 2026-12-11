import type { AssignItem, Task } from "@align/contracts";
import { randomUUID } from "node:crypto";

import { type CoreDeps, now } from "./deps.js";

/**
 * A task was woken and nobody owns it (32 §8.1 rule 1): rather than losing the
 * wake, the Host asks a person who should take it. Answering the item (see
 * `RealHost.resolveInbox`) writes the Agent onto the Task and dispatches it.
 */
export async function askAssign(deps: CoreDeps, taskId: string): Promise<string> {
  const task = (await deps.files.readTasks()).find((t) => t.id === taskId);
  if (!task) throw new Error(deps.text().errors.unknownTask(taskId));
  const existing = [...deps.store.inbox.values()].find(
    (i) => i.kind === "assign" && i.taskId === taskId,
  );
  if (existing) return existing.id;
  const item = await assignItem(deps, task);
  deps.store.inbox.set(item.id, item);
  deps.store.emit("inbox", [item.id]);
  return item.id;
}

/**
 * Answering a pending item (32 §8.1): an `assign` item is answered with the
 * Agent that takes the task and only leaves the Inbox once its Run has really
 * started; every other kind is recorded on the Run and handed to the bridge.
 */
export async function resolveInbox(
  deps: CoreDeps,
  itemId: string,
  answer: string,
  hooks: {
    dispatch(taskId: string, agentId: string): Promise<unknown>;
    answered(itemId: string, answer: string): boolean;
  },
): Promise<void> {
  const item = deps.store.inbox.get(itemId);
  if (!item) throw new Error(deps.text().errors.unknownInboxItem(itemId));
  if (item.kind === "assign") {
    if (answer) await hooks.dispatch(item.taskId, answer);
    deps.store.inbox.delete(itemId);
    deps.store.emit("inbox", [itemId]);
    return;
  }
  const delivered = hooks.answered(itemId, answer);
  const waiting = item.runId && deps.store.runs.get(item.runId)?.outcome === "waiting_human";
  if (!delivered && waiting) throw new Error(deps.text().errors.unknownInboxItem(itemId));
  deps.store.inbox.delete(itemId);
  deps.store.emit("inbox", [itemId]);
  if (item.runId)
    deps.store.push(item.runId, { kind: "inbox_resolved", at: now(), itemId, answer });
}

async function assignItem(deps: CoreDeps, task: Task): Promise<AssignItem> {
  const candidates = (await deps.files.readAgents()).filter((a) => !a.archived).map((a) => a.id);
  const text = deps.text();
  return {
    id: randomUUID(),
    kind: "assign",
    runId: null,
    taskId: task.id,
    agentId: null,
    createdAt: now(),
    title: text.events.assignTitle(task.title),
    body: text.events.assignBody,
    candidates,
  };
}
