import { resolve, sep } from "node:path";

import type { CoreDeps } from "./deps.js";

/** A path from the UI or an Agent, resolved inside the repository or refused. */
export function safePath(deps: CoreDeps, path: string): string {
  const root = deps.project().repoRoot;
  const full = resolve(root, path);
  if (!full.startsWith(root + sep) && full !== root)
    throw new Error(deps.text().errors.pathEscapes);
  return full;
}
