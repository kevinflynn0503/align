// Import workflows reference Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7
// server/internal/handler/{skill,skill_import_archive}.go. Independent bounded Node implementation.
import { editSkillTree } from "./edits.js";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { Unzip, UnzipInflate } from "fflate";
import type { SkillFileEdit } from "@align/contracts";
import {
  MAX_BYTES,
  MAX_FILES,
  MAX_FILE_BYTES,
  skillMetadata,
  skillPath,
  skillTree,
  treeFromFiles,
  type SkillTree,
} from "./skill-tree.js";

export interface SkillLibrarySource {
  readonly type: "local" | "git" | "manual" | "archive" | "url" | "runtime";
  readonly path?: string;
  readonly url?: string;
  readonly ref?: string;
  readonly subdir?: string;
  readonly files?: readonly SkillFileEdit[];
  readonly runtimeId?: string;
  readonly sourcePath?: string;
  readonly scopeId?: string;
  readonly inventoryId?: string;
  readonly itemId?: string;
  readonly expectedRepoRoot?: string;
  readonly name?: string;
}
export type CapturedSkill = SkillTree & { sourceCommit?: string; sourceVersion?: string };
const exec = promisify(execFile);
const MAX_ARCHIVE = 16 * 1024 * 1024;

/** All imports end in this tree representation; no import executes Skill scripts. */
export async function captureSkillSource(
  source: SkillLibrarySource,
  runtime?: (source: SkillLibrarySource) => Promise<CapturedSkill>,
): Promise<CapturedSkill> {
  if (source.type === "manual") {
    if (!source.files) throw new Error("Manual Skills are updated through file edits");
    return editSkillTree(undefined, source.files);
  }
  if (source.type === "local") {
    if (!source.path || !isAbsolute(source.path))
      throw new Error("Local Skill source requires an absolute path");
    return skillTree(source.path);
  }
  if (source.type === "archive") {
    if (!source.path || !isAbsolute(source.path))
      throw new Error("Archive source requires an absolute path");
    const file = await import("node:fs/promises").then((fs) => fs.open(source.path!, "r"));
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > MAX_ARCHIVE)
        throw new Error("Skill archive exceeds size limit");
      return readSkillArchive(await file.readFile());
    } finally {
      await file.close();
    }
  }
  if (source.type === "runtime") {
    if (!runtime) throw new Error("Native Skill inventory must be refreshed before copying");
    return runtime(source);
  }
  if (source.type === "url") return captureURL(source);
  if (!source.url) throw new Error("Git Skill source requires a URL");
  return captureGit(source);
}

export function readSkillArchive(data: Uint8Array): SkillTree {
  if (data.length > MAX_ARCHIVE) throw new Error("Skill archive exceeds size limit");
  const entries = new Map<string, Buffer>();
  const modes = new Map<string, number>();
  // Central directory supplies Unix file types. Reject links and device entries before inflation.
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= Math.max(0, data.length - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || end < data.length - 65557) throw new Error("Invalid Skill ZIP archive");
  const count = view.getUint16(end + 10, true),
    offset = view.getUint32(end + 16, true);
  if (count > MAX_FILES + 256 || offset >= data.length)
    throw new Error("Skill archive exceeds file limit");
  let cursor = offset;
  const declared = new Map<string, { size: number; mode: number; ignored: boolean }>();
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > data.length || view.getUint32(cursor, true) !== 0x02014b50)
      throw new Error("Invalid ZIP directory");
    const length = view.getUint16(cursor + 28, true),
      extra = view.getUint16(cursor + 30, true),
      comment = view.getUint16(cursor + 32, true);
    const name = new TextDecoder("utf-8", { fatal: true }).decode(
      data.subarray(cursor + 46, cursor + 46 + length),
    );
    const path = name.endsWith("/") ? name.slice(0, -1) : name;
    skillPath(path);
    if (declared.has(name)) throw new Error("Duplicate Skill archive path");
    const mode = view.getUint32(cursor + 38, true) >>> 16,
      kind = mode & 0o170000;
    if (kind && kind !== 0o100000 && !(kind === 0o040000 && name.endsWith("/")))
      throw new Error("Skill archive contains a link or special file");
    const size = view.getUint32(cursor + 24, true);
    if (size > MAX_FILE_BYTES) throw new Error("Skill archive file exceeds size limit");
    declared.set(name, {
      size,
      mode: mode & 0o111 ? 0o755 : 0o644,
      ignored:
        path.split("/").includes("__MACOSX") || [".DS_Store", "Thumbs.db"].includes(basename(path)),
    });
    cursor += 46 + length + extra + comment;
  }
  let total = 0;
  const archive = new Unzip((file) => {
    const metadata = declared.get(file.name);
    if (!metadata || entries.has(file.name)) throw new Error("Skill ZIP headers disagree");
    if (file.name.endsWith("/") || metadata.ignored) return;
    if (file.originalSize !== undefined && file.originalSize > MAX_FILE_BYTES)
      throw new Error("Skill file exceeds size limit");
    const chunks: Buffer[] = [];
    let size = 0;
    file.ondata = (error, chunk, final) => {
      if (error) throw new Error("Skill archive cannot be decompressed");
      size += chunk.length;
      total += chunk.length;
      if (size > MAX_FILE_BYTES || total > MAX_BYTES) {
        file.terminate();
        throw new Error("Skill archive exceeds decompressed size limit");
      }
      chunks.push(Buffer.from(chunk));
      if (final) {
        if (size !== metadata.size) throw new Error("Skill ZIP size mismatch");
        entries.set(file.name, Buffer.concat(chunks));
        modes.set(file.name, metadata.mode);
      }
    };
    file.start();
  });
  archive.register(UnzipInflate);
  for (let offset = 0; offset < data.length; offset += 32768)
    archive.push(
      data.subarray(offset, Math.min(offset + 32768, data.length)),
      offset + 32768 >= data.length,
    );
  const roots = [...entries.keys()].filter(
    (path) => path === "SKILL.md" || path.endsWith("/SKILL.md"),
  );
  if (roots.length !== 1)
    throw new Error("Archive must contain one Skill; choose a single Skill folder");
  const prefix = roots[0]!.slice(0, -8);
  const selected = new Map<string, Buffer>(),
    selectedModes = new Map<string, number>();
  for (const [path, value] of entries) {
    if (!path.startsWith(prefix))
      throw new Error("Archive contains files outside its Skill folder");
    const name = path.slice(prefix.length);
    selected.set(name, value);
    selectedModes.set(name, modes.get(path)!);
  }
  return treeFromFiles(selected, selectedModes);
}

async function captureGit(
  source: SkillLibrarySource,
  slug?: string,
  treeTail?: readonly string[],
): Promise<CapturedSkill> {
  const url = source.url!;
  if (url.startsWith("-") || url.includes("\0") || url.includes("::"))
    throw new Error("Unsupported Git source URL");
  if (/^[a-z]+:\/\//i.test(url)) {
    const parsed = new URL(url);
    if (parsed.password || (["http:", "https:"].includes(parsed.protocol) && parsed.username))
      throw new Error("Git source URLs must not contain credentials");
  }
  const temp = await mkdtemp(join(tmpdir(), "align-skill-git-")),
    checkout = join(temp, "repo");
  const git = async (...args: string[]) =>
    (
      await exec("git", ["-c", "protocol.ext.allow=never", "-C", checkout, ...args], {
        maxBuffer: 4 * 1024 * 1024,
        timeout: 60000,
      })
    ).stdout.trim();
  try {
    await exec(
      "git",
      ["-c", "protocol.ext.allow=never", "clone", "--quiet", "--no-checkout", "--", url, checkout],
      { maxBuffer: 1024 * 1024, timeout: 60000 },
    );
    let ref = source.ref || "HEAD",
      subdir = source.subdir;
    if (treeTail?.length) {
      let found = false;
      for (let size = treeTail.length; size >= 1; size--) {
        const candidate = treeTail.slice(0, size).join("/");
        for (const prefix of ["refs/remotes/origin/", "refs/tags/", ""]) {
          try {
            const commit = await git("rev-parse", "--verify", `${prefix}${candidate}^{commit}`);
            if (!/^[a-f0-9]{40}$/.test(commit)) continue;
            ref = commit;
            subdir = treeTail.slice(size).join("/");
            found = true;
            break;
          } catch {
            /* try another explicit ref */
          }
        }
        if (found) break;
      }
      if (!found) throw new Error("GitHub URL ref is unavailable");
    }
    if (ref.startsWith("-")) throw new Error("Git ref cannot start with '-'");
    let sourceCommit: string;
    try {
      sourceCommit = await git("rev-parse", "--verify", `${ref}^{commit}`);
    } catch {
      sourceCommit = await git("rev-parse", "--verify", `refs/remotes/origin/${ref}^{commit}`);
    }
    if (!/^[a-f0-9]{40}$/.test(sourceCommit)) throw new Error("Git did not return a commit SHA");
    const rows = (await git("ls-tree", "-r", "-z", sourceCommit))
      .split("\0")
      .filter(Boolean)
      .map((row) => {
        const tab = row.indexOf("\t"),
          [mode, kind, object] = row.slice(0, tab).split(" ");
        if (tab < 0 || !object || !/^[a-f0-9]{40}$/.test(object))
          throw new Error("Invalid Git tree");
        return { path: row.slice(tab + 1), mode, kind, object };
      });
    const listing = rows.map((row) => row.path);
    const blob = async (path: string): Promise<Buffer> => {
      const row = rows.find((row) => row.path === path);
      if (!row || row.kind !== "blob" || !["100644", "100755"].includes(row.mode!))
        throw new Error("Git Skill contains a link or unsupported file");
      return (
        await exec("git", ["-C", checkout, "cat-file", "blob", row.object], {
          encoding: "buffer",
          maxBuffer: MAX_FILE_BYTES,
          timeout: 30000,
        })
      ).stdout;
    };
    if (!subdir) {
      const candidates = listing.filter(
        (path) => path === "SKILL.md" || path.endsWith("/SKILL.md"),
      );
      let choices = candidates;
      if (slug) {
        choices = [];
        for (const path of candidates.slice(0, 256)) {
          const meta = skillMetadata((await blob(path)).toString("utf8"));
          if (meta.name === slug || basename(dirname(path)) === slug) choices.push(path);
        }
      }
      if (choices.length !== 1)
        throw new Error(
          `Choose a Skill subdirectory: ${choices.map((path) => dirname(path)).join(", ") || "none found"}`,
        );
      subdir = dirname(choices[0]!);
    }
    if (subdir !== ".") skillPath(subdir!);
    const prefix = subdir === "." ? "" : `${subdir}/`;
    const selected = rows.filter((row) => row.path.startsWith(prefix));
    if (selected.length > MAX_FILES) throw new Error("Skill contents exceed snapshot limit");
    const files = new Map<string, Buffer>(),
      modes = new Map<string, number>();
    let total = 0;
    for (const row of selected) {
      const path = skillPath(row.path.slice(prefix.length));
      const bytes = await blob(row.path);
      total += bytes.length;
      if (total > MAX_BYTES) throw new Error("Skill contents exceed snapshot limit");
      files.set(path, bytes);
      modes.set(path, row.mode === "100755" ? 0o755 : 0o644);
    }
    // Read Git objects directly: checkout filters and hooks never run during import.
    const tree = treeFromFiles(files, modes);
    return { ...tree, sha: sourceCommit, sourceCommit };
  } catch (error) {
    if (
      error instanceof Error &&
      /Choose a Skill|GitHub URL|Skill subdirectory|Git ref/.test(error.message)
    )
      throw error;
    throw new Error("Git Skill source failed: check the repository, ref and access");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function boundedFetch(url: string, limit = MAX_FILE_BYTES): Promise<Buffer> {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!response.ok || !response.body)
    throw new Error(`Skill source request failed (${response.status})`);
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw new Error("Skill source response exceeds size limit");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
async function captureURL(source: SkillLibrarySource): Promise<CapturedSkill> {
  let url: URL;
  try {
    url = new URL(source.url!);
  } catch {
    throw new Error("Enter a complete Skill source URL");
  }
  if (url.protocol !== "https:" || url.username || url.password)
    throw new Error("Skill sources require an HTTPS URL without credentials");
  const host = url.hostname.toLowerCase().replace(/^www\./, ""),
    parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (host === "github.com" || host === "skills.sh") {
    if (parts.length < 2 || parts.some((p) => p === ".." || p.includes("/")))
      throw new Error("Invalid repository Skill URL");
    const [owner, repository] = parts;
    const origin = {
      type: "git" as const,
      url: `https://github.com/${owner}/${repository!.replace(/\.git$/, "")}.git`,
      ...(source.subdir ? { subdir: source.subdir } : {}),
    };
    return captureGit(
      origin,
      host === "skills.sh" ? parts[2] : undefined,
      host === "github.com" && parts[2] === "tree" ? parts.slice(3) : undefined,
    );
  }
  if (host !== "clawhub.ai" || parts.length < 1 || parts.length > 2)
    throw new Error("Supported sources: GitHub, Skills.sh, ClawHub");
  const slug = encodeURIComponent(parts.at(-1)!);
  const base = `https://clawhub.ai/api/v1/skills/${slug}`;
  const metadata = JSON.parse((await boundedFetch(base)).toString()) as {
    skill?: { tags?: { latest?: string } };
    latestVersion?: { version?: string };
  };
  const version = metadata.skill?.tags?.latest ?? metadata.latestVersion?.version;
  if (!version) throw new Error("ClawHub returned no fixed Skill version");
  const detail = JSON.parse(
    (await boundedFetch(`${base}/versions/${encodeURIComponent(version)}`)).toString(),
  ) as { version?: { files?: { path: string }[] } };
  const list = detail.version?.files;
  if (!list?.length || list.length > MAX_FILES)
    throw new Error("ClawHub Skill file list is unavailable or too large");
  const files = new Map<string, Buffer>();
  let total = 0;
  for (const file of list) {
    const path = skillPath(file.path);
    if (files.has(path)) throw new Error("Duplicate remote Skill path");
    const bytes = await boundedFetch(
      `${base}/file?path=${encodeURIComponent(path)}&version=${encodeURIComponent(version)}`,
    );
    total += bytes.length;
    if (total > MAX_BYTES) throw new Error("Skill contents exceed snapshot limit");
    files.set(path, bytes);
  }
  return { ...treeFromFiles(files), sourceVersion: version };
}
