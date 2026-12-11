import type { Run, TurnOptions } from "@align/contracts";
import { randomUUID } from "node:crypto";

import { turnSettings } from "./deps.js";

/**
 * Run records the Engine creates. Every new Run — a dispatch, a chat, the
 * re-run after a review rejection, the continuation of an `interrupted` Run
 * (32 §11.4) — starts from the same shape; what differs is where it points
 * (task, Agent, workspace) and which settings it inherits.
 */

const now = () => new Date().toISOString();

export function freshRun(
  target: {
    readonly taskId: string;
    readonly agentId: string;
    readonly workspaceId: string;
    readonly channelId?: string | null | undefined;
  },
  settings: { readonly model: string; readonly effort: string },
  options?: TurnOptions,
): Run {
  return {
    id: randomUUID(),
    taskId: target.taskId,
    ...(target.channelId ? { channelId: target.channelId } : {}),
    agentId: target.agentId,
    workspaceId: target.workspaceId,
    ...turnSettings(settings, options),
    outcome: "running",
    startedAt: now(),
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: now(),
  };
}

/**
 * Whether a Run may be continued with `resumeRun` (architecture.md §1.2): one that did not
 * finish — cut short by a Host restart, stopped by the person, or failed. Continuing it is a new
 * Run on the same task, Agent, workspace and session.
 */
export function isResumable(run: Run): boolean {
  return run.outcome === "interrupted" || run.outcome === "stopped" || run.outcome === "failed";
}
