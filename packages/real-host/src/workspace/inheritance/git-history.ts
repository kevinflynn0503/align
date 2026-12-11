import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { oneLine } from "./redact.js";

const run = promisify(execFile);

async function git(root: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await run("git", ["--no-pager", ...args], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      timeout: 15_000,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
    });
    return stdout;
  } catch {
    return "";
  }
}

/** Commit subjects that say the line of work was left unfinished. */
const UNFINISHED = /\b(wip|revert|temp|fixup|squash!|todo|hack)\b|^revert\b|回退|临时|未完成/i;

export interface GitDigest {
  readonly total: number;
  readonly recent: readonly string[];
  readonly unfinished: readonly string[];
  /** Directories the recent commits touched most, with how many commits each. */
  readonly hotDirs: readonly string[];
  /** Branches not merged into HEAD, newest first, with their last subject. */
  readonly branches: readonly string[];
}

/** The last `limit` commits, reduced to leads: recent subjects, unfinished lines, active directories and open branches. */
export async function gitDigest(root: string, limit: number): Promise<GitDigest | null> {
  const log = await git(root, [
    "log",
    `-n${limit}`,
    "--no-merges",
    "--date=short",
    "--format=%h%x09%ad%x09%s",
  ]);
  const rows = log.split("\n").filter(Boolean);
  if (!rows.length) return null;
  const line = (row: string) => {
    const [hash, date, ...subject] = row.split("\t");
    return `${hash} ${date} ${oneLine(subject.join(" "), 100)}`;
  };
  const touched = await git(root, [
    "log",
    `-n${Math.min(limit, 100)}`,
    "--no-merges",
    "--name-only",
    "--format=",
  ]);
  const dirs = new Map<string, number>();
  for (const file of touched.split("\n").filter(Boolean)) {
    const parts = file.split("/");
    const dir =
      parts.length > 2 ? parts.slice(0, 2).join("/") : parts.length > 1 ? parts[0]! : "(root)";
    dirs.set(dir, (dirs.get(dir) ?? 0) + 1);
  }
  const branches = await git(root, [
    "for-each-ref",
    "--sort=-committerdate",
    "--no-merged=HEAD",
    "--count=15",
    "--format=%(refname:short)\t%(committerdate:short)\t%(subject)",
    "refs/heads",
    "refs/remotes",
  ]);
  return {
    total: Number((await git(root, ["rev-list", "--count", "HEAD"])).trim()) || rows.length,
    recent: rows.slice(0, 40).map(line),
    unfinished: rows
      .filter((row) => UNFINISHED.test(row.split("\t").slice(2).join(" ")))
      .slice(0, 12)
      .map(line),
    hotDirs: [...dirs]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([dir, count]) => `${dir} (${count})`),
    branches: branches
      .split("\n")
      .filter((row) => row && !row.startsWith("origin/HEAD"))
      .map((row) => {
        const [name, date, ...subject] = row.split("\t");
        return `${name} ${date} ${oneLine(subject.join(" "), 80)}`;
      }),
  };
}

export interface TodoHit {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

const NOISE = [
  ":!*.lock",
  ":!*lock.json",
  ":!*.min.*",
  ":!third_party",
  ":!vendor",
  ":!node_modules",
  ":!.work",
  ":!*.md",
];

/** TODO / FIXME markers in tracked source files, newest-touched files last in git's own order. */
export async function todoMarkers(root: string, max = 60): Promise<TodoHit[]> {
  const out = await git(root, [
    "grep",
    "-nIw",
    "-e",
    "TODO",
    "-e",
    "FIXME",
    "-e",
    "XXX",
    "-e",
    "HACK",
    "--",
    ".",
    ...NOISE,
  ]);
  const hits: TodoHit[] = [];
  for (const row of out.split("\n").filter(Boolean)) {
    const match = /^(.*?):(\d+):(.*)$/.exec(row);
    if (!match) continue;
    const text = oneLine(match[3]!, 140);
    if (text) hits.push({ path: match[1]!, line: Number(match[2]), text });
    if (hits.length >= max) break;
  }
  return hits;
}
