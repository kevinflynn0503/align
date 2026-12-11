import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { checkoutReview, WORKTREES_DIR } from "./git.js";

/**
 * A delivered branch `agent/<slug>` at HEAD, checked out for review the way
 * the Engine does after the daemon reports it. Fails if the branch exists.
 */
export async function reviewCheckout(
  root: string,
  slug: string,
): Promise<{ path: string; branch: string; base: string }> {
  const branch = `agent/${slug}`;
  const base = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  execFileSync("git", ["branch", branch, base], { cwd: root, stdio: "pipe" });
  const path = join(root, WORKTREES_DIR, slug);
  await checkoutReview(root, path, branch);
  return { path, branch, base };
}
