import { useCallback, useMemo } from "react";

import { type BoardScopeType, type LiveRunEntry, useLiveExecution, useStore } from "../../store.js";

export interface BoardScope {
  /** The channel and every node under it; empty set means "not channel-scoped". */
  readonly subtreeIds: ReadonlySet<string>;
  readonly channelScoped: boolean;
  /** Whether a task belongs to this board. Outside a channel every task does. */
  inScope(taskId: string | null | undefined): boolean;
  /** Live and queued runs that belong to this board. */
  readonly liveRuns: readonly LiveRunEntry[];
  /** Every live run in the project, for cross-scope path collisions. */
  readonly allLiveRuns: readonly LiveRunEntry[];
}

/** What a blackboard covers: a channel's subtree, or everything for a project/task board. */
export function useBoardScope(scopeType: BoardScopeType, scopeId: string): BoardScope {
  const s = useStore();
  const live = useLiveExecution();
  const channelScoped = scopeType === "channel";

  const subtreeIds = useMemo(() => {
    const set = new Set<string>([scopeId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of s.nodes) {
        if (n.parent && set.has(n.parent) && !set.has(n.id)) {
          set.add(n.id);
          grew = true;
        }
      }
    }
    return set;
  }, [s.nodes, scopeId]);

  const { taskById } = s.helpers;
  const inScope = useCallback(
    (taskId: string | null | undefined) => {
      if (!channelScoped) return true;
      const task = taskId ? taskById(taskId) : undefined;
      return task !== undefined && subtreeIds.has(task.node);
    },
    [channelScoped, subtreeIds, taskById],
  );

  const liveRuns = useMemo(() => {
    if (!channelScoped) return live.liveRuns;
    return live.liveRuns.filter(
      (entry) =>
        entry.channelId === scopeId || (entry.nodeId !== undefined && subtreeIds.has(entry.nodeId)),
    );
  }, [channelScoped, live.liveRuns, scopeId, subtreeIds]);

  return { subtreeIds, channelScoped, inScope, liveRuns, allLiveRuns: live.liveRuns };
}
