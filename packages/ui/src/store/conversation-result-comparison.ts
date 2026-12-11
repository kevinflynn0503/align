import type { ConversationResultView } from "@align/contracts";
import { useQuery } from "@tanstack/react-query";
import { useHost } from "../host/context.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "./context.js";
import { useConversations } from "./conversations.js";

/** Read provenance from the published result and immutable input, never today's question draft. */
export function useConversationResultComparison(value: ConversationResultView | undefined) {
  const host = useHost();
  const root = useStore().project?.repoRoot ?? "";
  const conversations = useConversations();
  const result = value?.result;
  const query = useQuery({
    queryKey: ["files", "result-comparison", root, result?.id, result?.inputSnapshotId],
    enabled: Boolean(root && result),
    queryFn: async () => {
      if (!result || !host.conversationTurnInput) throw new Error(msg("固定输入不可用"));
      if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
      const [input, runs] = await Promise.all([
        host.conversationTurnInput(result.runId, root),
        host.runs(),
      ]);
      if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
      if (
        input.id !== result.inputSnapshotId ||
        input.conversationId !== result.conversationId ||
        input.agentId !== result.agentId
      )
        throw new Error(msg("固定输入不可用"));
      const turns = runs
        .filter((run) => run.conversationId === result.conversationId)
        .toSorted((a, b) => a.startedAt.localeCompare(b.startedAt));
      const index = turns.findIndex((run) => run.id === result.runId);
      return { input, round: index < 0 ? null : index + 1 };
    },
  });
  return {
    input: query.isError ? undefined : query.data?.input,
    round: query.isError ? null : query.data?.round,
    title: conversations.items.find((item) => item.conversation.id === result?.conversationId)
      ?.conversation.title,
    loading: query.isPending,
    error: query.error ? msg("固定输入不可用") : null,
  };
}
