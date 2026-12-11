import { classifyRepoFiles, EXISTING_REPO_FILES, type RepoKind } from "@align/contracts";
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
/** Never descend into these while looking for enough files to call a repository existing. */
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "target", "vendor"]);

/** Tracked and untracked-but-not-ignored files; git honours the repository's own ignore rules. */
async function gitFiles(root: string): Promise<string[] | null> {
  try {
    const { stdout } = await run(
      "git",
      ["--no-pager", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        timeout: 15_000,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
      },
    );
    return stdout.split("\0").filter(Boolean);
  } catch {
    return null;
  }
}

/** Breadth-first walk that stops as soon as enough files are seen; the fallback for a folder without git. */
async function walkFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  const queue = [""];
  for (let dir = queue.shift(); dir !== undefined; dir = queue.shift()) {
    const entries = await readdir(join(root, dir), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) queue.push(path);
      } else if (entry.isFile()) {
        found.push(path);
        if (found.length >= EXISTING_REPO_FILES * 20) return found;
      }
    }
    if (classifyRepoFiles(found) === "existing") break;
  }
  return found;
}

/** The repository's files for a picker: git's view, or a bounded walk when there is no git. */
export async function listRepoFiles(root: string, limit = 5000): Promise<string[]> {
  return ((await gitFiles(root)) ?? (await walkFiles(root))).slice(0, limit);
}

/** Looks at the repository's own files, so a codebase without registered context is still "existing". */
export async function probeRepoKind(root: string): Promise<RepoKind> {
  return classifyRepoFiles((await gitFiles(root)) ?? (await walkFiles(root)));
}
