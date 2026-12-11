import type { FileDiff } from "./objects.js";

/** A real local or remote-tracking ref; symbolic remote HEAD refs are omitted. */
export interface GitBranch {
  readonly name: string;
  readonly ref: string;
  readonly hash: string;
  readonly current: boolean;
  readonly remote: boolean;
}

/** Newest first in topological order, with every parent retained for merge edges. */
export interface GitCommit {
  readonly hash: string;
  readonly parents: readonly string[];
  readonly subject: string;
  readonly author: string;
  readonly at: string;
}

/** The commit against its first parent, or the empty tree for a root commit. */
export interface GitCommitChange extends FileDiff {
  readonly status: "added" | "modified" | "deleted" | "renamed" | "copied" | "type";
  readonly previousPath?: string;
  readonly binary: boolean;
}
