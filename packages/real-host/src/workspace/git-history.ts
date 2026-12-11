import type { GitBranch, GitCommit, GitCommitChange } from "@align/contracts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const HASH = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

/** No shell, external diff driver or text converter runs while reading history. */
async function git(root: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["--no-pager", "--literal-pathspecs", ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: 15_000,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}

export async function gitBranches(root: string): Promise<GitBranch[]> {
  const output = await git(root, [
    "for-each-ref",
    "--sort=refname",
    "--format=%(refname)%00%(objectname)%00%(HEAD)%00%(symref)",
    "refs/heads/",
    "refs/remotes/",
  ]);
  return output
    .split("\n")
    .flatMap((line) => {
      const [ref, hash, current, symbolic] = line.split("\0");
      if (!ref || !hash || symbolic || !HASH.test(hash)) return [];
      const remote = ref.startsWith("refs/remotes/");
      return [
        {
          ref,
          name: ref.replace(/^refs\/(heads|remotes)\//, ""),
          hash,
          current: current === "*",
          remote,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        Number(a.remote) - Number(b.remote) ||
        a.name.localeCompare(b.name),
    );
}

export async function gitCommits(root: string, limit = 200, head?: string): Promise<GitCommit[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 300)
    throw new Error("History limit must be an integer from 1 to 300");
  if (head !== undefined && (typeof head !== "string" || !HASH.test(head)))
    throw new Error("A full commit hash is required");
  // --all also works in an unborn repository. Include a detached HEAD only
  // when it resolves; real repository/config errors still surface from log.
  const hasHead =
    !head &&
    (await git(root, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]).then(
      () => true,
      () => false,
    ));
  const output = await git(root, [
    "log",
    "--no-show-signature",
    "--single-worktree",
    ...(head ? [head] : ["--all", ...(hasHead ? ["HEAD"] : [])]),
    "--topo-order",
    `--max-count=${limit}`,
    "--format=%H%x00%P%x00%aI%x00%an%x00%s%x00",
    "-z",
    "--",
  ]);
  const fields = output.split("\0");
  const commits: GitCommit[] = [];
  for (let i = 0; i + 4 < fields.length; i += 6) {
    const [hash, parents, at, author, subject] = fields.slice(i, i + 5);
    if (hash && HASH.test(hash))
      commits.push({
        hash,
        parents: parents ? parents.split(" ") : [],
        at: at ?? "",
        author: author ?? "",
        subject: subject ?? "",
      });
  }
  return commits;
}

type ChangeStatus = GitCommitChange["status"];
const statusNames: Record<string, ChangeStatus> = {
  A: "added",
  D: "deleted",
  R: "renamed",
  C: "copied",
  T: "type",
};

export async function gitCommitChanges(root: string, hash: string): Promise<GitCommitChange[]> {
  if (typeof hash !== "string" || !HASH.test(hash))
    throw new Error("A full commit hash is required");
  // Resolve an actual commit, then compare with its first parent. A merge
  // therefore has a useful diff too; no 'show' default can silently omit it.
  const line = (await git(root, ["rev-list", "--parents", "--max-count=1", hash, "--"])).trim();
  const [commit, parent] = line.split(" ");
  if (commit !== hash) throw new Error("Commit was not found");
  const refs = parent ? [parent, hash] : [hash];
  const args = [
    "diff-tree",
    "--root",
    "-r",
    "--no-commit-id",
    "--no-ext-diff",
    "--no-textconv",
    "--find-renames",
    ...refs,
  ];
  const names = (await git(root, [...args, "--name-status", "-z", "--"])).split("\0");
  const stats = (await git(root, [...args, "--numstat", "-z", "--"])).split("\0");
  const counts = new Map<string, { additions: number; deletions: number; binary: boolean }>();
  for (let i = 0; i < stats.length; i++) {
    const record = stats[i]!;
    if (!record) continue;
    const first = record.indexOf("\t");
    const second = record.indexOf("\t", first + 1);
    const add = record.slice(0, first);
    const del = record.slice(first + 1, second);
    let path = record.slice(second + 1);
    if (!path) {
      i++;
      path = stats[++i] ?? "";
    }
    counts.set(path, {
      additions: Number(add) || 0,
      deletions: Number(del) || 0,
      binary: add === "-" || del === "-",
    });
  }
  const changes: GitCommitChange[] = [];
  for (let i = 0; i < names.length && names[i];) {
    const code = names[i++]![0]!;
    const firstPath = names[i++]!;
    const previousPath = code === "R" || code === "C" ? firstPath : undefined;
    const path = previousPath === undefined ? firstPath : names[i++]!;
    const patch = await git(root, [
      ...args,
      "--patch",
      "--no-color",
      "--",
      ...(previousPath === undefined ? [] : [previousPath]),
      path,
    ]);
    changes.push({
      path,
      status: statusNames[code] ?? "modified",
      ...(previousPath === undefined ? {} : { previousPath }),
      ...(counts.get(path) ?? { additions: 0, deletions: 0, binary: false }),
      patch,
    });
  }
  return changes;
}
