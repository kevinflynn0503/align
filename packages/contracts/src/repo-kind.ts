/** Whether a repository already holds work (`existing`) or is empty / freshly initialised (`new`). */
export type RepoKind = "existing" | "new";

/** Files that say nothing about whether a repository already holds work. */
const BOILERPLATE = /^(readme|license|licence|changelog|code_of_conduct|contributing)(\.|$)/i;
/** Real files a repository needs before it counts as existing. */
export const EXISTING_REPO_FILES = 3;

/**
 * Classifies repository-relative file paths (never context entries): hidden
 * paths, dependency folders and boilerplate documents do not count. The real
 * Host and the mock feed it their own file lists so both decide alike.
 */
export function classifyRepoFiles(paths: Iterable<string>): RepoKind {
  let count = 0;
  for (const path of paths) {
    const parts = path.split("/").filter(Boolean);
    const name = parts.at(-1);
    if (!name || parts.some((part) => part.startsWith(".") || part === "node_modules")) continue;
    if (BOILERPLATE.test(name)) continue;
    if (++count >= EXISTING_REPO_FILES) return "existing";
  }
  return "new";
}
