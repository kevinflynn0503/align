import type { FileDiff, FileHistoryEntry, MergeStrategy, Workspace } from "@align/contracts";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import {
  appendFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", args, { cwd, maxBuffer: 32 * 1024 * 1024 });
  return stdout.trimEnd();
}

/** Like `git`, but the bytes as they are: file contents must keep their trailing newline. */
async function gitRaw(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", args, { cwd, maxBuffer: 32 * 1024 * 1024 });
  return stdout;
}

export const WORKTREES_DIR = ".align-worktrees";

export async function isRepo(root: string): Promise<boolean> {
  return git(root, ["rev-parse", "--is-inside-work-tree"]).then(
    (v) => v === "true",
    () => false,
  );
}

export async function head(cwd: string): Promise<string> {
  return git(cwd, ["rev-parse", "HEAD"]);
}

export async function isDirty(cwd: string): Promise<boolean> {
  return (await git(cwd, ["status", "--porcelain"])).length > 0;
}

/**
 * Checks `branch` out at `path` (`<root>/.align-worktrees/<slug>`): the
 * checkout Align reviews, previews and verifies a delivered branch in. The
 * agent never works here — Multica's daemon runs it in a worktree of its own
 * and hands back the branch. Creates the checkout the first time, moves an
 * existing (released, clean) one to the branch's current tip afterwards.
 * Answers whether the checkout was created.
 */
export async function checkoutReview(root: string, path: string, branch: string): Promise<boolean> {
  const target = await managedCheckout(root, path);
  const existing = await lstat(target).then(
    () => true,
    () => false,
  );
  if (existing) {
    if (await trackedChanges(target))
      throw new Error("The review checkout has uncommitted changes");
    await git(target, ["checkout", "-q", branch]);
    return false;
  }
  await excludeCheckouts(root);
  await mkdir(dirname(target), { recursive: true });
  await git(root, ["worktree", "add", "-q", target, branch]);
  return true;
}

/**
 * Lets go of the branch so the daemon can continue it in its own worktree:
 * the checkout stays where it is, detached at the same commit.
 */
export async function releaseReview(path: string, branch: string | null): Promise<void> {
  const present = await lstat(path).then(
    () => true,
    () => false,
  );
  if (!present) return;
  const current = await currentBranch(path);
  if (!current) return;
  if (current !== branch)
    throw new Error("The review checkout switched branches; return it to the task branch first");
  if (await trackedChanges(path)) throw new Error("The review checkout has uncommitted changes");
  await git(path, ["checkout", "-q", "--detach"]);
}

/**
 * Edits to tracked files would be lost or carried along by a branch switch;
 * untracked files (setup output) stay put and are harmless.
 */
async function trackedChanges(path: string): Promise<boolean> {
  return (await git(path, ["status", "--porcelain", "--untracked-files=no"])).length > 0;
}

/** Review checkouts live inside the repository; keep them out of its status and snapshots. */
const excludeCheckouts = (root: string) => excludeFromStatus(root, WORKTREES_DIR);

/** The runtime's per-task marker directory, written into a repository an Agent works in place. */
export const RUNTIME_MARKER_DIR = ".align-runtime";

/**
 * Keeps a top-level directory the Host or the runtime writes into a repository out of its
 * status and snapshots, through the repository's own `info/exclude` (no tracked file changes).
 */
export async function excludeFromStatus(root: string, entry: string): Promise<void> {
  const file = resolve(root, await git(root, ["rev-parse", "--git-path", "info/exclude"]));
  const current = await readFile(file, "utf8").catch(() => "");
  if (current.split("\n").some((line) => line === `/${entry}/` || line === `${entry}/`)) return;
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, `${current && !current.endsWith("\n") ? "\n" : ""}/${entry}/\n`);
}

export interface CheckoutInspection {
  readonly path: string;
  readonly exists: boolean;
  readonly registered: boolean;
  readonly commit: string | null;
  readonly branch: string | null;
  readonly dirty: boolean;
  readonly locked: boolean;
  readonly recoverable: boolean;
  readonly error?: string;
}

async function linkedWorktrees(root: string) {
  const rows: { path: string; branch: string | null; locked: boolean }[] = [];
  for (const field of (await git(root, ["worktree", "list", "--porcelain", "-z"])).split("\0")) {
    if (field.startsWith("worktree "))
      rows.push({ path: field.slice(9), branch: null, locked: false });
    else if (field.startsWith("branch refs/heads/") && rows.length)
      rows.at(-1)!.branch = field.slice(18);
    else if (/^locked(?: |$)/.test(field) && rows.length) rows.at(-1)!.locked = true;
  }
  return rows;
}

async function managedCheckout(root: string, path: string): Promise<string> {
  const actualRoot = await realpath(root);
  const base = join(actualRoot, WORKTREES_DIR);
  const target = resolve(path);
  if (![resolve(root, WORKTREES_DIR), base].includes(dirname(target)))
    throw new Error("This path is not a managed execution worktree");
  const container = await lstat(base).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (container && (!container.isDirectory() || container.isSymbolicLink()))
    throw new Error("The worktree container was replaced; its contents were preserved");
  return join(base, basename(target));
}

/** A missing checkout can still own staged content in its Git administrative index. */
async function assertRecoverableIndex(root: string, path: string): Promise<void> {
  const directory = await git(root, [
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "worktrees",
  ]);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const admin = join(directory, entry.name);
    const location = await readFile(join(admin, "gitdir"), "utf8").catch(() => "");
    if (resolve(dirname(location.trim())) !== path) continue;
    for (const file of [
      "MERGE_HEAD",
      "CHERRY_PICK_HEAD",
      "REVERT_HEAD",
      "index.lock",
      "rebase-merge",
      "rebase-apply",
      "sequencer",
    ])
      if (
        await lstat(join(admin, file)).then(
          () => true,
          (error) => {
            if (error.code === "ENOENT") return false;
            throw error;
          },
        )
      )
        throw new Error(
          "The missing worktree has an unfinished Git operation; its metadata was preserved",
        );
    const index = await lstat(join(admin, "index"));
    if (!index.isFile() || index.isSymbolicLink())
      throw new Error("Cannot verify the original index");
    await git(root, [
      "--git-dir",
      admin,
      "--work-tree",
      path,
      "diff",
      "--cached",
      "--quiet",
      "HEAD",
    ]).catch(() => {
      throw new Error(
        "The missing worktree still has staged content; its original index was preserved",
      );
    });
    return;
  }
  throw new Error("Cannot locate the original worktree metadata; no replacement was created");
}

export async function inspectCheckout(
  root: string,
  path: string,
  expectedBranch: string | null,
): Promise<CheckoutInspection> {
  const actual = await managedCheckout(root, path);
  const entries = await linkedWorktrees(root);
  const registered = entries.find((entry) => resolve(entry.path) === actual);
  const info = await lstat(actual).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const base = {
    path,
    exists: Boolean(info),
    registered: Boolean(registered),
    locked: registered?.locked ?? false,
  };
  if (info) {
    if (!info.isDirectory() || info.isSymbolicLink() || !registered)
      return {
        ...base,
        branch: null,
        commit: null,
        dirty: true,
        recoverable: false,
        error: "The original checkout was replaced or is no longer registered",
      };
    const top = await git(actual, ["rev-parse", "--show-toplevel"]);
    if (resolve(top) !== actual) throw new Error("The execution directory is not a worktree root");
    const common = async (cwd: string) =>
      realpath(await git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]));
    if ((await common(root)) !== (await common(actual)))
      throw new Error("The execution checkout now belongs to another repository");
    const branch = await currentBranch(actual);
    return {
      ...base,
      branch,
      commit: await head(actual),
      dirty: await isDirty(actual),
      recoverable: false,
      ...(expectedBranch && branch !== expectedBranch
        ? { error: "The worktree is on another branch" }
        : {}),
    };
  }
  let commit: string | null = null;
  let error: string | undefined;
  try {
    if (!expectedBranch) throw new Error("The original execution branch is unknown");
    if (base.locked) throw new Error("The original worktree is locked");
    if (registered && registered.branch !== expectedBranch)
      throw new Error("The worktree registration now belongs to another branch");
    if (entries.some((entry) => entry.branch === expectedBranch && resolve(entry.path) !== actual))
      throw new Error("The execution branch is already checked out at another location");
    commit = await revision(root, `refs/heads/${expectedBranch}`);
    if (registered) await assertRecoverableIndex(root, actual);
  } catch (failure) {
    error = failure instanceof Error ? failure.message : String(failure);
  }
  return {
    ...base,
    branch: expectedBranch,
    commit,
    dirty: false,
    recoverable: !error && Boolean(commit),
    ...(error ? { error } : {}),
  };
}

/** Restore only an absent, unlocked, unstaged checkout; never prune other worktree registrations. */
export async function restoreWorktree(
  root: string,
  workspace: Workspace,
  expectedCommit: string,
): Promise<void> {
  const before = await inspectCheckout(root, workspace.path, workspace.branch);
  if (before.exists || !before.recoverable || !workspace.branch)
    throw new Error(before.error ?? "The worktree is not eligible for recovery");
  if (before.commit !== expectedCommit)
    throw new Error("The source branch changed; inspect it before recovering");
  const target = await managedCheckout(root, workspace.path);
  await excludeCheckouts(root);
  await mkdir(dirname(target), { recursive: true });
  // `--force` only overrides Git's record of the missing checkout at this
  // exact path; the branch must still be checked out nowhere else.
  await git(root, [
    "worktree",
    "add",
    "-q",
    ...(before.registered ? ["--force"] : []),
    target,
    workspace.branch,
  ]);
  const after = await inspectCheckout(root, workspace.path, workspace.branch);
  if (!after.exists || after.error || after.commit !== expectedCommit || after.dirty)
    throw new Error(
      "Recovery could not be confirmed; the checkout and branch were preserved for inspection",
    );
}

/** Work in the repository itself resumes only there, on the branch it started on. */
export async function assertSharedWorkspace(root: string, workspace: Workspace): Promise<void> {
  if (resolve(workspace.path) !== resolve(root))
    throw new Error("The shared workspace belongs to another project");
  if (workspace.origin && (await currentBranch(root)) !== workspace.origin.ref)
    throw new Error(
      "The repository changed branches; return to the original branch before continuing",
    );
  await assertNoGitOperation(workspace.path);
}

export async function removeWorktree(
  root: string,
  workspace: Pick<Workspace, "id" | "path" | "branch">,
  acceptedCommit?: string,
  integration?: { ref: string; commit: string },
): Promise<void> {
  const { path, branch } = workspace;
  if (await isDirty(path)) throw new Error("Worktree has uncommitted changes; it was preserved");
  const candidate = await head(path);
  if (acceptedCommit && candidate !== acceptedCommit)
    throw new Error("Worktree advanced after acceptance; it was preserved");
  if (!acceptedCommit && !(await isAncestor(root, candidate, "HEAD")))
    throw new Error("Worktree has unmerged commits; it was preserved");
  if (branch && (await revision(root, `refs/heads/${branch}`)) !== candidate)
    throw new Error("Execution branch changed; it was preserved");
  if (branch && (await currentBranch(path)) !== branch)
    throw new Error("Worktree branch changed; it was preserved");
  if (
    branch &&
    (await git(root, ["worktree", "list", "--porcelain"]))
      .split("\n")
      .filter((line) => line === `branch refs/heads/${branch}`).length > 1
  )
    throw new Error("Branch is checked out elsewhere; it was preserved");
  let proof = integration;
  if (branch && !proof) {
    const target = await currentBranch(root);
    if (!target) throw new Error("Select an integration branch before removing a checkout");
    const commit = await revision(root, `refs/heads/${target}`);
    if (
      acceptedCommit &&
      !(await isAncestor(root, candidate, commit)) &&
      (await treeRevision(root, commit)) !== (await treeRevision(root, candidate))
    )
      throw new Error("The accepted files are no longer present on the target branch");
    proof = { ref: `refs/heads/${target}`, commit };
  }
  if (proof) {
    await git(root, ["check-ref-format", proof.ref]);
    if (branch && proof.ref === `refs/heads/${branch}`)
      throw new Error("The integration branch must be another local branch");
    if ((await revision(root, proof.ref)) !== proof.commit)
      throw new Error("The integration branch moved; the checkout was preserved");
  }
  await git(root, ["worktree", "remove", await managedCheckout(root, path)]);
  let branchRemoved = !branch;
  if (branch && proof) {
    // One ref transaction: if the target or the candidate moved meanwhile,
    // the branch stays.
    branchRemoved = await gitInput(
      root,
      ["update-ref", "--stdin"],
      `start\noption no-deref\nverify ${proof.ref} ${proof.commit}\noption no-deref\ndelete refs/heads/${branch} ${candidate}\nprepare\ncommit\n`,
    ).then(
      () => true,
      () => false,
    );
  }
  const after = await inspectCheckout(root, path, branch);
  if (after.exists || after.registered)
    throw new Error("Worktree removal could not be confirmed; its record was preserved");
  if (!branchRemoved || after.commit)
    throw new Error("The checkout was removed, but its branch is still present");
}

/** `git` with `input` on stdin. */
function gitInput(
  cwd: string,
  args: string[],
  input: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const child = execFile("git", args, { cwd, env }, (error, stdout) =>
      error ? reject(error) : resolvePromise(stdout.trimEnd()),
    );
    child.stdin?.end(input);
  });
}

/**
 * The tree of `commit` with `paths` as they are in `source` (absent there:
 * absent) — the candidate as it lands in the main project, whose project
 * records stay its own. Built in a private index; nothing else is touched.
 */
export async function treeWithPathsFrom(
  cwd: string,
  commit: string,
  source: string,
  paths: readonly string[],
): Promise<string> {
  if (!paths.length) return treeRevision(cwd, commit);
  const dir = await mkdtemp(join(tmpdir(), "align-index-"));
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, "index") };
  const options = { cwd, env, maxBuffer: 32 * 1024 * 1024 };
  try {
    await run("git", ["read-tree", `${commit}^{tree}`], options);
    await run(
      "git",
      ["rm", "-r", "-q", "-f", "--cached", "--ignore-unmatch", "--", ...literal(paths)],
      options,
    );
    const { stdout } = await run("git", ["ls-tree", "-r", "-z", source, "--", ...paths], options);
    if (stdout) await gitInput(cwd, ["update-index", "-z", "--index-info"], stdout, env);
    return (await run("git", ["write-tree"], options)).stdout.trim();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** `commit` itself when `paths` already match `source`, else one commit on top that makes them match. */
export async function commitWithPathsFrom(
  cwd: string,
  commit: string,
  source: string,
  paths: readonly string[],
): Promise<string> {
  const tree = await treeWithPathsFrom(cwd, commit, source, paths);
  if (tree === (await treeRevision(cwd, commit))) return commit;
  return git(cwd, [
    ...AUTHOR,
    "commit-tree",
    tree,
    "-p",
    commit,
    "-m",
    "Keep project records in the main project",
  ]);
}

const literal = (paths: readonly string[]) => paths.map((path) => `:(literal)${path}`);

/** Commit everything the agent left in the worktree so the candidate has a stable ref. */
export async function commitAll(
  cwd: string,
  message: string,
  excluded: readonly string[] = [],
): Promise<boolean> {
  const paths = await changedPaths(cwd, excluded);
  if (!paths.length) return false;
  await git(cwd, ["add", "-A", "--", ".", ...excludeSpecs(excluded)]);
  const staged = (
    await git(cwd, [
      "diff",
      "--cached",
      "--no-renames",
      "--name-only",
      "-z",
      "--",
      ".",
      ...excludeSpecs(excluded),
    ])
  )
    .split("\0")
    .filter(Boolean);
  if (!staged.length) return false;
  await git(cwd, [
    ...AUTHOR,
    "commit",
    "-q",
    "--only",
    "-m",
    message,
    "--no-verify",
    "--",
    ...staged,
  ]);
  if ((await changedPaths(cwd, excluded)).length)
    throw new Error("Candidate changed while it was being committed");
  return true;
}

const excludeSpecs = (paths: readonly string[]) => paths.map((path) => `:(exclude,literal)${path}`);
export async function currentBranch(cwd: string): Promise<string | null> {
  return (await git(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch(() => "")) || null;
}
export async function revision(cwd: string, ref: string): Promise<string> {
  return git(cwd, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]);
}
export async function treeRevision(cwd: string, commit = "HEAD"): Promise<string> {
  return git(cwd, ["rev-parse", "--verify", "--end-of-options", `${commit}^{tree}`]);
}
export async function isAncestor(
  cwd: string,
  ancestor: string,
  descendant: string,
): Promise<boolean> {
  return git(cwd, ["merge-base", "--is-ancestor", ancestor, descendant]).then(
    () => true,
    (error) => {
      if (error.code === 1) return false;
      throw error;
    },
  );
}
export async function mergeBase(cwd: string, left: string, right: string): Promise<string> {
  return git(cwd, ["merge-base", left, right]);
}
export async function changedPaths(
  cwd: string,
  excluded: readonly string[] = [],
): Promise<string[]> {
  const args = ["--", ".", ...excludeSpecs(excluded)];
  const [tracked, added] = await Promise.all([
    git(cwd, ["diff", "HEAD", "--no-renames", "--name-only", "-z", ...args]),
    git(cwd, ["ls-files", "--others", "--exclude-standard", "-z", ...args]),
  ]);
  return [...new Set([...tracked.split("\0"), ...added.split("\0")].filter(Boolean))].sort();
}
export async function workspaceState(
  cwd: string,
  excluded: readonly string[] = [],
): Promise<string> {
  const paths = ["--", ".", ...excludeSpecs(excluded)];
  const hash = createHash("sha256");
  for (const args of [
    ["diff", "--binary", ...paths],
    ["diff", "--cached", "--binary", ...paths],
  ])
    hash.update(await gitRaw(cwd, args)).update("\0");
  const untracked = (await git(cwd, ["ls-files", "--others", "--exclude-standard", "-z", ...paths]))
    .split("\0")
    .filter(Boolean)
    .sort();
  for (const path of untracked) {
    const file = join(cwd, path),
      info = await lstat(file);
    if (!info.isFile() && !info.isSymbolicLink())
      throw new Error("Unsupported untracked candidate entry: " + path);
    hash.update(path).update("\0").update(String(info.mode)).update("\0");
    hash.update(info.isSymbolicLink() ? await readlink(file) : await readFile(file)).update("\0");
  }
  return hash.digest("hex");
}

export async function diffAgainst(
  cwd: string,
  base: string,
  candidate = "HEAD",
): Promise<FileDiff[]> {
  const numstat = await git(cwd, ["diff", "--no-renames", "--numstat", "-z", base, candidate]);
  const files: FileDiff[] = [];
  for (const record of numstat.split("\0").filter(Boolean)) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(record);
    if (!match) throw new Error("Invalid Git file statistics");
    const [, add, del, path] = match;
    if (!path) continue;
    const patch = await git(cwd, ["diff", "--no-renames", base, candidate, "--", path]);
    files.push({ path, additions: Number(add) || 0, deletions: Number(del) || 0, patch });
  }
  return files;
}

/** Commits that touched `path` (repo-relative), newest first, across renames. Untracked paths have none. */
export async function fileHistory(
  cwd: string,
  path: string,
  limit = 200,
): Promise<FileHistoryEntry[]> {
  const SEP = "\u001f";
  const out = await git(cwd, [
    "log",
    "--follow",
    `--max-count=${limit}`,
    `--format=%H${SEP}%aI${SEP}%an${SEP}%s`,
    "--",
    path,
  ]).catch(() => "");
  return out
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      const [hash, at, author, subject] = line.split(SEP);
      return hash && at ? [{ hash, at, author: author ?? "", subject: subject ?? "" }] : [];
    });
}

/**
 * `path` (repo-relative) as `ref` holds it. A ref that does not carry the file
 * — it was added after that commit, or is untracked — answers empty rather
 * than throwing, so the file screen can show "this did not exist yet".
 */
export async function showFile(cwd: string, ref: string, path: string): Promise<string> {
  return gitRaw(cwd, ["show", `${ref}:${path}`]).catch(() => "");
}

export type MergeResult =
  { ok: true; commit: string } | { ok: false; conflicts: string[]; error: string };
const AUTHOR = ["-c", "user.name=Align", "-c", "user.email=agent@align.local"];
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function abortOwnMerge(cwd: string, before: string, error: unknown): Promise<MergeResult> {
  const conflicts = (await git(cwd, ["diff", "--name-only", "-z", "--diff-filter=U"]))
    .split("\0")
    .filter(Boolean);
  const merging = await git(cwd, ["rev-parse", "--verify", "MERGE_HEAD"]).then(
    () => true,
    () => false,
  );
  if (merging) await git(cwd, ["merge", "--abort"]);
  else if (conflicts.length) await git(cwd, ["reset", "--merge", before]);
  if ((await head(cwd)) !== before || (await git(cwd, ["diff", "--name-only", "--diff-filter=U"])))
    throw new Error("Git could not restore the pre-merge state; both versions were preserved");
  return { ok: false, conflicts, error: errorText(error) };
}

/**
 * A candidate is checked with the current target already incorporated, in its
 * own execution worktree. Where both sides changed one of `keep` (project
 * records), the branch keeps its own version: the main project's are the ones
 * that land at merge anyway, and the daemon continues the branch from what it
 * delivered.
 */
export async function synchronizeTarget(
  cwd: string,
  target: string,
  keep: readonly string[] = [],
): Promise<MergeResult> {
  await assertNoGitOperation(cwd);
  const before = await head(cwd);
  if (await isAncestor(cwd, target, before)) return { ok: true, commit: before };
  if (await isDirty(cwd))
    throw new Error("Candidate has uncommitted changes; cannot synchronize the target");
  const dir = keep.length ? await mkdtemp(join(tmpdir(), "align-attributes-")) : null;
  // Given through the environment, so the command (and any error quoting it) stays the same.
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (dir) {
    const file = join(dir, "attributes");
    await appendFile(
      file,
      keep.map((path) => `/${path} merge=align-keep\n/${path}/** merge=align-keep\n`).join(""),
    );
    Object.assign(env, {
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "core.attributesFile",
      GIT_CONFIG_VALUE_0: file,
      GIT_CONFIG_KEY_1: "merge.align-keep.driver",
      GIT_CONFIG_VALUE_1: "true",
    });
  }
  try {
    await run(
      "git",
      [
        ...AUTHOR,
        "merge",
        "--no-ff",
        "--no-edit",
        "-m",
        "Integrate target before verification",
        target,
      ],
      { cwd, env, maxBuffer: 32 * 1024 * 1024 },
    );
    return { ok: true, commit: await head(cwd) };
  } catch (error) {
    return abortOwnMerge(cwd, before, error);
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

/** No fallback after a failed checkout, fast-forward, commit or abort. Success includes the actual resulting commit. */
export async function mergeBranch(
  root: string,
  branch: string,
  strategy: MergeStrategy = "merge",
  options: {
    baseBranch?: string;
    title?: string;
    expected?: { candidateCommit: string; targetCommit: string; candidateTree: string };
    /** Project records: the target's own versions land, whatever the branch carries. */
    keep?: readonly string[];
  } = {},
): Promise<MergeResult> {
  await assertNoGitOperation(root);
  await git(root, ["diff", "--cached", "--quiet"]).catch(() => {
    throw new Error(
      "Staged changes in the target were preserved; commit or unstage them before merging",
    );
  });
  const source = await revision(root, `refs/heads/${branch}`);
  if (options.expected && source !== options.expected.candidateCommit)
    throw new Error("Candidate changed after verification");
  if (options.baseBranch && (await currentBranch(root)) !== options.baseBranch)
    await git(root, ["checkout", options.baseBranch]);
  const before = await head(root);
  if (options.expected && before !== options.expected.targetCommit)
    throw new Error("Target changed after verification");
  if (
    await git(root, ["rev-parse", "--verify", "MERGE_HEAD"]).then(
      () => true,
      () => false,
    )
  )
    throw new Error("An existing merge must be resolved first");
  // The branch is left as the daemon delivered it (its next turn continues
  // from there); what merges is the branch with the target's project records.
  const landed = options.keep?.length
    ? await commitWithPathsFrom(root, source, before, options.keep)
    : source;
  if (strategy === "ff") {
    try {
      await git(root, ["merge", "--ff-only", landed]);
    } catch (error) {
      return abortOwnMerge(root, before, error);
    }
  } else if (strategy === "squash") {
    try {
      await git(root, ["merge", "--squash", landed]);
    } catch (error) {
      return abortOwnMerge(root, before, error);
    }
    const changed = await git(root, ["diff", "--cached", "--quiet"]).then(
      () => false,
      (error) => {
        if (error.code === 1) return true;
        throw error;
      },
    );
    if (changed)
      await git(root, [
        ...AUTHOR,
        "commit",
        "-q",
        "-m",
        options.title ? `${options.title} (${branch})` : `Squash merge ${branch}`,
        "--no-verify",
      ]);
  } else {
    try {
      await git(root, [...AUTHOR, "merge", "--no-ff", "-m", `Merge branch '${branch}'`, landed]);
    } catch (error) {
      return abortOwnMerge(root, before, error);
    }
  }
  const commit = await head(root);
  if (options.expected && (await treeRevision(root, commit)) !== options.expected.candidateTree)
    throw new Error(
      "Merged files differ from the checked candidate; the merge requires inspection",
    );
  return { ok: true, commit };
}

export async function assertNoGitOperation(cwd: string): Promise<void> {
  for (const name of [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-apply",
    "rebase-merge",
  ]) {
    const path = await git(cwd, ["rev-parse", "--git-path", name]);
    const exists = await lstat(isAbsolute(path) ? path : join(cwd, path)).then(
      () => true,
      (error) => {
        if (error.code === "ENOENT") return false;
        throw error;
      },
    );
    if (exists) throw new Error("An existing Git operation must be resolved first");
  }
}

/** `git init -b main` plus an empty first commit, so the directory has a HEAD to branch from. */
export async function initRepo(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true }).catch(() => undefined);
  await git(dir, ["init", "-b", "main"]);
  if (
    !(await head(dir)
      .then(() => true)
      .catch(() => false))
  )
    await git(dir, [...AUTHOR, "commit", "-q", "--allow-empty", "-m", "Initial commit"]);
}

/** Clones `url` under `into` and answers with the repository root that appeared. */
export async function cloneRepo(url: string, into: string): Promise<string> {
  await mkdir(into, { recursive: true }).catch(() => undefined);
  const name = (url.replace(/\/+$/, "").split(/[/:]/).pop() ?? "repo").replace(/\.git$/, "");
  const target = join(into, name);
  await git(into, ["clone", url, target]);
  return target;
}

/** The `origin` URL, or `null` when the repository has no origin remote. */
export async function remoteUrl(root: string): Promise<string | null> {
  const url = await git(root, ["remote", "get-url", "origin"]).catch(() => "");
  return url || null;
}

/** Bytes under `path`, following no symlinks; a missing path costs nothing. */
export async function treeBytes(path: string): Promise<number> {
  const info = await lstat(path).catch(() => null);
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  const children = await readdir(path).catch(() => [] as string[]);
  const sizes = await Promise.all(children.map((name) => treeBytes(join(path, name))));
  return sizes.reduce((sum, n) => sum + n, 0);
}

/** Every checkout under `<root>/.align-worktrees`, with its size and whether it is dirty. */
export async function worktreeUsage(
  root: string,
): Promise<{ path: string; bytes: number; dirty: boolean }[]> {
  const base = join(root, WORKTREES_DIR);
  const entries = await readdir(base, { withFileTypes: true }).catch(() => []);
  return Promise.all(
    entries
      .filter((e) => e.isDirectory())
      .map(async (e) => {
        const path = join(base, e.name);
        return {
          path,
          bytes: await treeBytes(path),
          dirty: await isDirty(path).catch(() => false),
        };
      }),
  );
}
