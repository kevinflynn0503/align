import {
  useGitBranchHistoryQuery,
  useGitCommitChangesQuery,
  useGitHistoryQuery,
  useWorkspaces,
} from "../host/queries.js";

export type {
  GitBranch as CodeBranch,
  GitCommit as CodeCommit,
  GitCommitChange as CodeChange,
} from "@align/contracts";

export function useGitHistory() {
  const query = useGitHistoryQuery();
  const workspaces = useWorkspaces();
  return {
    branches: query.data?.branches ?? [],
    taskBranches: workspaces.flatMap((workspace) =>
      workspace.taskId && workspace.branch
        ? [{ taskId: workspace.taskId, branch: workspace.branch }]
        : [],
    ),
    commits: query.data?.commits ?? [],
    supported: query.data?.supported ?? true,
    loading: query.isPending,
    refreshing: query.isFetching,
    error: query.error instanceof Error ? query.error.message : null,
    refresh: () => {
      void query.refetch();
    },
  };
}

export function useGitCommitChanges(hash: string | null) {
  const query = useGitCommitChangesQuery(hash);
  return {
    files: query.data ?? [],
    loading: query.isPending && hash !== null,
    error: query.error instanceof Error ? query.error.message : null,
    refresh: () => {
      if (hash) void query.refetch();
    },
  };
}

export function useGitBranchHistory(head: string | null) {
  const query = useGitBranchHistoryQuery(head);
  return {
    commits: query.data ?? [],
    loading: query.isPending && head !== null,
    error: query.error instanceof Error ? query.error.message : null,
    refresh: () => {
      if (head) void query.refetch();
    },
  };
}
