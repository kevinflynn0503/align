import type { Change, HostText, Project } from "@align/contracts";

import type { RunStore } from "./run-store.js";
import type { WorkflowFiles } from "./workflow.js";

/** What every part of the Host core needs: the project's `.work/` files, the store, and a voice. */
export interface CoreDeps {
  readonly files: WorkflowFiles;
  readonly store: RunStore;
  readonly project: () => Project;
  /** The Host's own sentences in the open project's language. */
  readonly text: () => HostText;
  readonly emit: (change: Change) => void;
}

export const now = (): string => new Date().toISOString();
