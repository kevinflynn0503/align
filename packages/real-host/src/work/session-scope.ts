import type { Run } from "@align/contracts";

/**
 * 3-tier hierarchical provider session scope:
 * - Task Runs: `task:<taskId>` (strict 1 Task = 1 clean session; retries/follow-ups reuse it)
 * - Channel Lead Runs: `channel:<channelId>` (persistent lazy-loaded channel lead session)
 * - Explicit Conversations: `conversation:<conversationId>\u0001<workspaceId>`
 * - Project-level Runs: `project:<workspaceId || "root">`
 */
export function sessionScopeOf(
  run: Pick<Run, "workspaceId" | "conversationId" | "taskId" | "channelId">,
): string {
  if (run.taskId) return `task:${run.taskId}`;
  if (run.channelId) return `channel:${run.channelId}`;
  if (run.conversationId) return `conversation:${run.conversationId}\u0001${run.workspaceId}`;
  return `project:${run.workspaceId || "root"}`;
}
