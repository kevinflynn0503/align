import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

import type { SuggestedRepository } from "@align/contracts";

import { canonicalRoot, knownProjectRoots } from "../work/store/project-registry.js";
import { workingDirectories } from "./inheritance/cli-history.js";

/** The git checkout a directory belongs to, or null when it is gone or not inside one. */
function repositoryRoot(dir: string): string | null {
  let current = canonicalRoot(dir);
  try {
    if (!statSync(current).isDirectory()) return null;
  } catch {
    return null;
  }
  for (;;) {
    if (existsSync(join(current, ".git"))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/**
 * Repositories the person has already worked in with a local CLI, most recent first,
 * minus those this Host already lists. Read-only: it looks at transcript heads and
 * file times, and never starts a CLI.
 */
export async function suggestRepositories(
  stateDir: string,
  limit = 5,
  home: string = homedir(),
): Promise<SuggestedRepository[]> {
  const registered = new Set(await knownProjectRoots(stateDir).catch(() => [] as string[]));
  const dirs = await workingDirectories({
    claudeDir: process.env.CLAUDE_CONFIG_DIR || join(home, ".claude"),
    codexDir: process.env.CODEX_HOME || join(home, ".codex"),
  });
  const byRoot = new Map<string, { last: number; runtimes: Set<string> }>();
  for (const dir of dirs) {
    if (dir.cwd.split("/").includes(".align-worktrees")) continue;
    const root = repositoryRoot(dir.cwd);
    if (!root || registered.has(root)) continue;
    const seen = byRoot.get(root) ?? { last: 0, runtimes: new Set<string>() };
    seen.last = Math.max(seen.last, dir.lastAt);
    seen.runtimes.add(dir.tool);
    byRoot.set(root, seen);
  }
  return [...byRoot.entries()]
    .sort((a, b) => b[1].last - a[1].last)
    .slice(0, Math.max(0, limit))
    .map(([repoRoot, seen]) => ({
      repoRoot,
      name: basename(repoRoot),
      lastUsedAt: new Date(seen.last).toISOString(),
      runtimes: [...seen.runtimes].sort(),
    }));
}
