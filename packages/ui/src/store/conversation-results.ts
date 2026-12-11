import type { ConversationResultView } from "@align/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useHost } from "../host/context.js";
import { useStore } from "./context.js";
import { msg } from "../lib/i18n.js";

export type { ConversationResult, ConversationResultView } from "@align/contracts";
export function useConversationResults(id: string | null) {
  const host = useHost(),
    root = useStore().project?.repoRoot ?? "";
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["files", "conversation-results", root, id],
    enabled: Boolean(root && host.listConversationResults),
    queryFn: () => host.listConversationResults!(id, root),
  });
  const publish = async (runId: string): Promise<ConversationResultView> => {
    if (!id || !host.publishConversationResult || !host.listConversationResults)
      throw new Error(msg("这个 Host 暂不支持结果保存"));
    const receipt = await host.publishConversationResult({ conversationId: id, runId }, root);
    const all = await host.listConversationResults(id, root);
    const confirmed = all.find(
      (v) =>
        v.result.id === receipt.result.id &&
        v.result.generatedRevision === receipt.result.generatedRevision,
    );
    if (!confirmed) throw new Error(msg("结果保存后未能确认，请重试。"));
    await client.invalidateQueries({ queryKey: ["files"] });
    if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
    return confirmed;
  };
  return { items: query.data ?? [], publish, error: query.error ? String(query.error) : null };
}
