import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, readdir, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { parse } from "yaml";
import { parseSkillMetadata } from "@align/contracts";
export const MAX_FILES = 512;
export const MAX_BYTES = 32 * 1024 * 1024;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const insideSkill = (root: string, path: string) =>
  path === root || path.startsWith(root + sep);
const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
export function skillPath(path: string): string {
  if (
    !path ||
    path.includes("\\") ||
    path.startsWith("/") ||
    /^[a-zA-Z]:/.test(path) ||
    path
      .split("/")
      .some((p) => !p || p === "." || p === ".." || p === ".git" || p === ".align-managed") ||
    path.includes("\0")
  )
    throw new Error("Skill file leaves its root or has an invalid path");
  return path;
}
/** The one confinement check: `path` resolved through symlinks must stay inside the skill root. */
export async function inRoot(root: string, path: string): Promise<string> {
  const canonical = await realpath(path);
  if (!insideSkill(root, canonical)) throw new Error("Skill symlink leaves its source directory");
  return canonical;
}
/** Persisted identity uses locale-independent UTF-16 path order, never ICU collation. */
export function treeRevision(files: Map<string, Buffer>, modes: Map<string, number>): string {
  return createHash("sha256")
    .update(
      JSON.stringify(
        [...files]
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([path, bytes]) => [
            path,
            createHash("sha256").update(bytes).digest("hex"),
            Boolean((modes.get(path) ?? 0o644) & 0o111),
          ]),
      ),
    )
    .digest("hex");
}
export function contentDigest(files: Map<string, Buffer>): string {
  const hash = createHash("sha256");
  for (const name of [...files.keys()].sort())
    hash.update(name).update("\0").update(files.get(name)!).update("\0");
  return hash.digest("hex");
}

/** Reads one file whose canonical path `inRoot` has already confined to the skill. */
export async function boundedFile(canonical: string): Promise<Buffer> {
  const handle = await open(canonical, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > 8 * 1024 * 1024)
      throw new Error("Skill file is not a bounded regular file");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export function skillMetadata(source: string): {
  name: string;
  description: string;
  warnings: string[];
} {
  try {
    const parsed = parseSkillMetadata(source);
    return { ...parsed, warnings: [] };
  } catch (error) {
    const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
    if (!header) throw error;
    const value = parse(header[1]!) as Record<string, unknown> | null;
    const name = typeof value?.name === "string" ? value.name.trim() : "";
    const description = typeof value?.description === "string" ? value.description.trim() : "";
    if (!name || !description) throw error;
    const warnings = !namePattern.test(name)
      ? [`Skill name is not agentskills compliant: ${name}`]
      : [String(error)];
    return { name, description, warnings };
  }
}

export async function skillTree(sourceDir: string) {
  const root = await realpath(sourceDir);
  const skill = await boundedFile(await inRoot(root, join(root, "SKILL.md")));
  const meta = skillMetadata(skill.toString("utf8"));
  const files = new Map<string, Buffer>();
  const modes = new Map<string, number>();
  let total = 0;
  const walk = async (canonical: string, prefix: string, parents: Set<string>): Promise<void> => {
    if (parents.has(canonical)) throw new Error("Skill directory escapes or cycles");
    const ancestors = new Set([...parents, canonical]);
    for (const entry of await readdir(canonical, { withFileTypes: true })) {
      if (entry.name === ".align-managed" || entry.name === ".git") continue;
      const path = join(canonical, entry.name);
      const target = await inRoot(root, path);
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      const info = await stat(target);
      if (info.isDirectory()) await walk(target, name, ancestors);
      else {
        const content = await boundedFile(target);
        total += content.length;
        if (files.size >= MAX_FILES || total > MAX_BYTES)
          throw new Error("Skill contents exceed snapshot limit");
        files.set(name, content);
        modes.set(name, info.mode & 0o777);
      }
    }
  };
  await walk(root, "", new Set());
  if (files.get("SKILL.md")?.toString("utf8") !== skill.toString("utf8"))
    throw new Error("Skill changed during snapshot");
  const contentHash = contentDigest(files);
  return {
    revision: treeRevision(files, modes),
    root,
    name: meta.name,
    description: meta.description,
    warnings: meta.warnings,
    files,
    modes,
    contentHash,
    sha: contentHash,
  };
}

export type SkillTree = Awaited<ReturnType<typeof skillTree>>;
export function treeFromFiles(
  files: Map<string, Buffer>,
  modes = new Map<string, number>(),
): SkillTree {
  let total = 0;
  for (const [path, bytes] of files) {
    skillPath(path);
    total += bytes.length;
    if (bytes.length > MAX_FILE_BYTES || total > MAX_BYTES || files.size > MAX_FILES)
      throw new Error("Skill contents exceed snapshot limit");
  }
  const main = files.get("SKILL.md");
  if (!main) throw new Error("Skill requires SKILL.md");
  const meta = skillMetadata(main.toString("utf8"));
  const contentHash = contentDigest(files);
  return {
    ...meta,
    root: "",
    files,
    modes,
    contentHash,
    sha: contentHash,
    revision: treeRevision(files, modes),
  };
}
