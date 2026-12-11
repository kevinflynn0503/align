import type { Agent, Task, TreeNode } from "../../data/model.js";
import { coordinatorOf } from "../coordinator/who.js";

/**
 * Who a `# 频道`'s conversation is with (architecture.md §1.2): the channel's lead, its owner.
 * A channel that has none yet (made before leads were set on creation) goes to the project's
 * lead. Nobody else is picked on the channel's behalf.
 */
export function resolveChannelAgent(
  s: {
    project: { coordinatorId: string | null } | null;
    agents: readonly Agent[];
    nodes: readonly TreeNode[];
    tasks: readonly Task[];
    helpers: {
      agentById(id: string | TreeNode["owner"] | null | undefined): Agent | undefined;
    };
  },
  channel: TreeNode | undefined,
): Agent | undefined {
  if (!channel) return undefined;
  const lead = s.helpers.agentById(channel.owner);
  if (lead && !lead.archived) return lead;
  return coordinatorOf(s);
}
