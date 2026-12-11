import type { FileEntry, FileHistoryEntry } from "@align/contracts";
import { demoCommitChanges, demoCommits } from "./git-history.js";

/** Folders first, then files, both alphabetical. */
export function buildTree(paths: string[]): FileEntry[] {
  type Node = { children: Map<string, Node>; file: boolean };
  const root: Node = { children: new Map(), file: false };
  for (const p of paths.sort()) {
    let node = root;
    const parts = p.split("/");
    parts.forEach((part, i) => {
      let child = node.children.get(part);
      if (!child) {
        child = { children: new Map(), file: i === parts.length - 1 };
        node.children.set(part, child);
      }
      node = child;
    });
  }
  const toEntries = (node: Node, prefix: string): FileEntry[] =>
    [...node.children.entries()]
      .sort(([a, na], [b, nb]) => Number(na.file) - Number(nb.file) || a.localeCompare(b))
      .map(([name, child]) => {
        const path = prefix ? `${prefix}/${name}` : name;
        return child.file
          ? { path, kind: "file" }
          : { path, kind: "dir", children: toEntries(child, path) };
      });
  return toEntries(root, "");
}

const HOUR = 3_600_000;

/**
 * The commits that touched `path`: the demo repository's own history where it
 * has one for that file, otherwise a short, stable one derived from the path.
 */
export function fakeHistory(path: string, lang: "zh" | "en" = "zh"): FileHistoryEntry[] {
  const own = demoCommits
    .filter(
      (commit) =>
        commit.parents.length < 2 &&
        demoCommitChanges(commit.hash).some((change) => change.path === path),
    )
    .map((commit) => ({
      hash: commit.hash,
      at: commit.at,
      author: commit.author,
      subject: commit.subject,
    }));
  if (own.length) return own;
  const name = path.split("/").at(-1) ?? path;
  const text = /\.(md|txt)$/.test(name);
  const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
  const subjects =
    lang === "en"
      ? text
        ? [`docs: update ${name}`, `docs: reorganise ${name}`, `docs: add ${name}`]
        : [`fix: tighten ${name}`, `refactor: tidy ${name}`, `feat: add ${name}`]
      : text
        ? [`docs: 更新 ${name}`, `docs: 整理 ${name} 结构`, `docs: 新增 ${name}`]
        : [`fix: 收紧 ${name} 的边界处理`, `refactor: 整理 ${name}`, `feat: 新增 ${name}`];
  // Fewer commits for some files, so the list does not look the same everywhere.
  const count = 1 + (fakeHash(path, 0).charCodeAt(0) % 3);
  return subjects.slice(0, count).map((subject, index) => ({
    hash: fakeHash(path, index + 1),
    at: ago([3, 50, 300][index]!),
    author: ["Ada", "Bob", "Cy"][(fakeHash(path, index + 7).charCodeAt(1) + index) % 3]!,
    subject,
  }));
}

function fakeHash(path: string, salt: number): string {
  let h = (salt + 1) * 2654435761;
  for (const ch of path) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h.toString(16).padStart(8, "0").slice(0, 7);
}
