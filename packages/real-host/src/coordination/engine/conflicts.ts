import type { ConflictItem, Run } from "@align/contracts";
import { hostText } from "@align/contracts";
import { randomUUID } from "node:crypto";
import type { EngineDeps } from "./deps.js";

/** One outstanding conflict per Run; retries update it and a successful sync resolves it. */
export function recordConflict(
  deps: EngineDeps,
  run: Run,
  branch: string,
  files: string[],
  error: string,
): void {
  if (!files.length) return;
  const previous = [...deps.store.inbox.values()].find(
    (item) => item.kind === "conflict" && item.runId === run.id,
  );
  const text = hostText(deps.project().language);
  const item: ConflictItem = {
    id: previous?.id ?? randomUUID(),
    kind: "conflict",
    runId: run.id,
    taskId: run.taskId,
    agentId: run.agentId,
    createdAt: previous?.createdAt ?? new Date().toISOString(),
    title: text.events.mergeConflictTitle(branch),
    body: `${text.events.mergeConflictBody}\n${error}`,
    files,
  };
  deps.store.inbox.set(item.id, item);
  deps.store.emit("inbox", [item.id]);
}

export function resolveConflicts(deps: EngineDeps, runId: string): void {
  for (const item of deps.store.inbox.values()) {
    if (item.kind !== "conflict" || item.runId !== runId) continue;
    deps.store.inbox.delete(item.id);
    deps.store.emit("inbox", [item.id]);
  }
}
