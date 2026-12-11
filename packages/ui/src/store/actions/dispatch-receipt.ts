import type { Run, WorkAssignee } from "@align/contracts";

import { msg } from "../../lib/i18n.js";

/**
 * A dispatch call is asynchronous from the user's point of view, but it still
 * has a synchronous Host receipt.  Keep the renderer from showing a success
 * state when a bridge/mock returned an incomplete or misrouted Run.
 */
export function assertDispatchReceipt(
  receipt: Run | undefined,
  taskId: string,
  agentId: string,
): Run {
  if (
    !receipt ||
    !receipt.id ||
    receipt.taskId !== taskId ||
    receipt.agentId !== agentId ||
    (receipt.outcome !== "running" && receipt.outcome !== "waiting_human")
  ) {
    throw new Error(msg("派发结果未能确认，请重试。"));
  }
  return receipt;
}

/** Only an Agent can execute; verify the exact target instead of accepting a plausible Run. */
export function assertAssignmentReceipt(
  receipt: Run | undefined,
  taskId: string,
  assignment: WorkAssignee,
): Run {
  if (assignment.kind !== "agent") throw new Error(msg("派发结果未能确认，请重试。"));
  return assertDispatchReceipt(receipt, taskId, assignment.id);
}
