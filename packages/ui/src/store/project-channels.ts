import type { ProjectChannel } from "@align/contracts";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useHost } from "../host/context.js";
import { useStore } from "./context.js";

const NONE: readonly ProjectChannel[] = [];

/**
 * A listed project's channels with their unfinished-task counts — the open project's as much as
 * any other's — so every expanded project in the sidebar is drawn from the same data and nothing
 * shifts when the open project changes. The open project's list follows its changes.
 */
export function useProjectChannels(root: string, enabled: boolean): readonly ProjectChannel[] {
  const host = useHost();
  const client = useQueryClient();
  const current = useStore().project?.repoRoot;
  useEffect(() => {
    if (!enabled || root !== current) return;
    return host.subscribe((change) => {
      if (change.collection === "areas" || change.collection === "tasks")
        void client.invalidateQueries({ queryKey: ["project-channels", root] });
    });
  }, [client, current, enabled, host, root]);
  return (
    useQuery({
      queryKey: ["project-channels", root],
      enabled: enabled && Boolean(root && host.projectChannels),
      staleTime: 10_000,
      placeholderData: keepPreviousData,
      queryFn: () => host.projectChannels!(root),
    }).data ?? NONE
  );
}
