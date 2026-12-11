import type { FileHistoryEntry } from "@align/contracts";
import { execFile } from "node:child_process";

import { fileHistory as gitFileHistory } from "./git.js";
import type { CoreDeps } from "../work/deps.js";
import { safePath } from "../work/paths.js";

export { safePath };

/**
 * The repository around the project's `.work/` files: what git remembers of
 * a path, and a terminal in a Run's workspace. Reading and writing documents
 * is `WorkflowFiles`' job, since only registered context may be touched.
 */

export function fileHistory(deps: CoreDeps, path: string): Promise<readonly FileHistoryEntry[]> {
  safePath(deps, path);
  return gitFileHistory(deps.project().repoRoot, path);
}

export async function openInTerminal(deps: CoreDeps, runId: string): Promise<void> {
  const run = deps.store.runs.get(runId);
  const ws = run ? deps.store.workspaces.get(run.workspaceId) : undefined;
  const cwd = ws?.path ?? deps.project().repoRoot;
  if (process.platform === "darwin") execFile("open", ["-a", "Terminal", cwd]);
}
