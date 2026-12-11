import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { join, resolve } from "node:path";

// Path arithmetic only, no storage imports: light enough for the `align` CLI to load.

/** The one project identity: realpath, or the resolved path once the directory is gone. */
export function canonicalRoot(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync.native(absolute);
  } catch {
    return absolute;
  }
}

/** `<stateDir>/projects/<repo-hash>/`, the directory everything one repository owns lives in. */
export function projectStateDir(stateDir: string, repoRoot: string): string {
  const hash = createHash("sha1").update(canonicalRoot(repoRoot)).digest("hex").slice(0, 12);
  return join(stateDir, "projects", hash);
}
