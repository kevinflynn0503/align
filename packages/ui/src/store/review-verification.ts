import { useHost } from "../host/context.js";
import { useRuns, useWorkspaces } from "../host/queries.js";
import { useQueryClient } from "@tanstack/react-query";
import { useStore } from "./context.js";
import { msg } from "../lib/i18n.js";

export function useReviewVerification(runId: string) {
  const host = useHost(),
    client = useQueryClient();
  const root = useStore().project?.repoRoot ?? "";
  const run = useRuns().find((run) => run.id === runId);
  const workspace = useWorkspaces().find((ws) => ws.id === run?.workspaceId);
  return {
    workspace,
    available: Boolean(host.recheckReview),
    recheck: async () => {
      if (!host.recheckReview) throw new Error(msg("这个 Host 暂不支持重新检查"));
      const result = await host.recheckReview(runId, root);
      await client.invalidateQueries();
      return result;
    },
  };
}
