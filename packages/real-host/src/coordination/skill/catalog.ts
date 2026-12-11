import { boundedFile, inRoot, insideSkill as inside, skillTree } from "./skill-tree.js";
import { readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { parseSkillMetadata } from "@align/contracts";

import type { SkillCatalogEntry } from "@align/contracts";
import { BUILTIN_SKILL_IDS, builtinSkillCatalogEntries } from "./builtins.js";
import { SkillLibrary } from "./library.js";
type CatalogEntry = { -readonly [K in keyof SkillCatalogEntry]: SkillCatalogEntry[K] } & {
  sources: string[];
  aliases: string[];
};
const expand = (path: string) => (path.startsWith("~/") ? join(homedir(), path.slice(2)) : path);

/** Only explicitly configured roots and selected directories are resolved. */
export async function resolveSkill(repo: string, entry: string, skillsDir?: string) {
  if (!entry.trim()) throw new Error("Empty Skill path");
  const root = await realpath(repo);
  const expanded = expand(entry);
  let path = resolve(root, expanded);
  let boundary = isAbsolute(expanded) ? null : root;
  if (!isAbsolute(expanded) && !entry.includes("/") && skillsDir) {
    const configured = expand(skillsDir);
    const base = await realpath(resolve(root, configured));
    if (!isAbsolute(configured) && !inside(root, base))
      throw new Error("Skill root leaves repository");
    const candidate = resolve(base, entry);
    if (
      await stat(candidate).then(
        () => true,
        () => false,
      )
    ) {
      path = candidate;
      boundary = base;
    }
  }
  const canonical = await realpath(path);
  if (boundary && !inside(boundary, canonical)) throw new Error("Skill path leaves repository");
  return canonical;
}

export async function readSkillDirectory(path: string) {
  const root = await realpath(path);
  const source = (await boundedFile(await inRoot(root, join(root, "SKILL.md")))).toString("utf8");
  const { name, description } = parseSkillMetadata(source);
  return { root, name, description, source };
}

/** Snapshot real bytes before copying; no symlink is copied or trusted across the boundary. */
export async function skillSnapshot(path: string) {
  const tree = await skillTree(path);
  const source = tree.files.get("SKILL.md")!.toString("utf8");
  const metadata = parseSkillMetadata(source);
  return { ...tree, ...metadata, source };
}

export async function scanSkills(
  repo: string,
  skillsDir?: string,
  selected: readonly string[] = [],
) {
  const root = await realpath(repo);
  const items = new Map<string, CatalogEntry>();
  const add = async (path: string, source: string, boundary?: string) => {
    let id = resolve(root, expand(path));
    try {
      id = await resolveSkill(root, path, skillsDir);
      if (boundary && !inside(boundary, id)) throw new Error("Skill symlink leaves catalog root");
      const meta = await readSkillDirectory(id);
      const previous = items.get(id);
      if (previous) {
        if (!previous.sources.includes(source)) previous.sources.push(source);
        if (!previous.aliases.includes(path)) previous.aliases.push(path);
        return;
      }
      items.set(id, {
        id,
        path: inside(root, id) ? relative(root, id).split(sep).join("/") : id,
        name: meta.name,
        description: meta.description,
        sources: [source],
        aliases: [path],
        status: "ready",
      });
    } catch (error) {
      items.set(id, {
        id,
        path,
        name: basename(path),
        description: "",
        sources: [source],
        aliases: [path],
        status: "invalid",
        reason: String(error),
      });
    }
  };
  for (const source of [...new Set([...(skillsDir ? [skillsDir] : []), ".agents/skills"])]) {
    try {
      const base = await realpath(resolve(root, expand(source)));
      if (!isAbsolute(expand(source)) && !inside(root, base))
        throw new Error("Skill root leaves repository");
      const entries = await readdir(base, { withFileTypes: true });
      if (entries.length > 256) throw new Error("Skill catalog root exceeds 256 entries");
      for (const entry of entries)
        if (entry.isDirectory() || entry.isSymbolicLink())
          await add(join(base, entry.name), source, base);
    } catch (error) {
      if (source === ".agents/skills" && (error as NodeJS.ErrnoException).code === "ENOENT")
        continue;
      items.set(source, {
        id: source,
        path: source,
        name: source,
        description: "",
        sources: [source],
        aliases: [source],
        status: "invalid",
        reason: String(error),
      });
    }
  }
  for (const path of selected) await add(path, "Agent.skills");
  const reservedBuiltins = new Set<string>(["align", ...BUILTIN_SKILL_IDS]);
  const values = [...items.values()];
  for (const item of values)
    if (item.status === "ready") {
      if (
        reservedBuiltins.has(item.name.toLowerCase()) ||
        reservedBuiltins.has(basename(item.id).toLowerCase()) ||
        values.some(
          (other) =>
            other.id !== item.id &&
            other.status !== "invalid" &&
            (other.name.toLowerCase() === item.name.toLowerCase() ||
              basename(other.id).toLowerCase() === basename(item.id).toLowerCase()),
        )
      ) {
        item.status = "conflict";
        item.reason = "Skill name or destination conflicts with another Skill or builtin align";
      }
    }
  const builtins = await builtinSkillCatalogEntries();
  return {
    items: [
      {
        id: "builtin:align",
        path: "",
        name: "align",
        description: "Align runtime commands",
        sources: ["builtin"],
        aliases: [],
        status: "builtin" as const,
      },
      ...builtins,
      ...values,
    ],
  };
}

export async function selectedSkillDirs(
  repo: string,
  selected: readonly string[],
  skillsDir?: string,
  libraryDir?: string,
) {
  const librarySelections = selected.filter((entry) => entry.startsWith("lib:"));
  const projectSelections = selected.filter((entry) => !entry.startsWith("lib:"));
  const catalog = await scanSkills(repo, skillsDir, projectSelections);
  const paths = new Set<string>();
  for (const selection of projectSelections) {
    const id = await resolveSkill(repo, selection, skillsDir);
    const item = catalog.items.find((entry) => entry.id === id);
    if (item?.status !== "ready") throw new Error(item?.reason ?? "Skill is unavailable");
    await skillSnapshot(id);
    paths.add(id);
  }
  for (const selection of librarySelections) {
    if (!libraryDir) throw new Error("User Skill library is unavailable");
    const library = new SkillLibrary(dirname(resolve(libraryDir)));
    if (library.skillsDir !== resolve(libraryDir))
      throw new Error("Invalid user Skill library root");
    paths.add((await library.resolveSelection(selection)).path);
  }
  return [...paths];
}
