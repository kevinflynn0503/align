import type { Agent } from "../../data/model.js";

/**
 * The project's lead (architecture.md §1.2): the Agent the project names as coordinator, or
 * failing that the one Agent in that role in this project's own roster. Never the front desk,
 * which is not in any project's roster.
 */
export function coordinatorOf(s: {
  project: { coordinatorId: string | null } | null;
  agents: readonly Agent[];
  helpers: { agentById(id: string | null | undefined): Agent | undefined };
}): Agent | undefined {
  const named = s.helpers.agentById(s.project?.coordinatorId);
  return (
    (named?.archived ? undefined : named) ??
    s.agents.find((a) => !a.archived && a.role === "coordinator")
  );
}
