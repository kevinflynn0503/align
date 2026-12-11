import type { RecentProject } from "@align/contracts";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { getMeta } from "./db.js";
import { canonicalRoot, projectStateDir } from "./project-paths.js";

export { canonicalRoot, projectStateDir };

/**
 * The one list of projects this Host knows: `<stateDir>/projects/<hash>/project.json`,
 * `{ repoRoot, name, lastOpenedAt, addedAt, listed }`. The same directory holds the project's
 * `state.db`, `runs/` and `bridge.json`, so forgetting a project only clears `listed`
 * and its Run history is still there when it is opened again.
 */
export interface ProjectEntry {
  readonly repoRoot: string;
  readonly name: string;
  readonly lastOpenedAt: string;
  /** First registration; kept when it is opened again, so lists can keep a stable order. */
  readonly addedAt: string;
  readonly listed: boolean;
}

/** How many repositories the switcher shows. */
const MAX_RECENTS = 10;
const LAYOUT_VERSION = 1;

const entryFile = (stateDir: string, repoRoot: string) =>
  join(projectStateDir(stateDir, repoRoot), "project.json");

async function readEntry(file: string): Promise<ProjectEntry | null> {
  let parsed: Partial<ProjectEntry>;
  try {
    parsed = JSON.parse(await readFile(file, "utf8")) as Partial<ProjectEntry>;
  } catch {
    return null;
  }
  if (
    typeof parsed.repoRoot !== "string" ||
    !isAbsolute(parsed.repoRoot) ||
    typeof parsed.lastOpenedAt !== "string"
  )
    return null;
  return {
    repoRoot: parsed.repoRoot,
    name: parsed.name || basename(parsed.repoRoot),
    lastOpenedAt: parsed.lastOpenedAt,
    // registrations from before addedAt existed: their last opening is the best guess
    addedAt: typeof parsed.addedAt === "string" ? parsed.addedAt : parsed.lastOpenedAt,
    listed: parsed.listed !== false,
  };
}

async function writeEntry(stateDir: string, entry: ProjectEntry): Promise<void> {
  const file = entryFile(stateDir, entry.repoRoot);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, `${JSON.stringify(entry, null, 2)}\n`);
}

/**
 * Every registered project, listed or not. An unreadable registration is unknown, not
 * an empty project: callers refuse destructive cross-project actions until it is fixed.
 */
export async function readRegistry(stateDir: string): Promise<ProjectEntry[]> {
  const directory = join(stateDir, "projects");
  const names = await readdir(directory).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  });
  const entries: ProjectEntry[] = [];
  for (const name of names.filter((n) => /^[a-f0-9]{12}$/.test(n))) {
    const dir = join(directory, name);
    const entry = await readEntry(join(dir, "project.json"));
    if (entry && projectStateDir(stateDir, entry.repoRoot) === dir) entries.push(entry);
    else if (
      await stat(join(dir, "state.db")).then(
        () => true,
        () => false,
      )
    )
      throw new Error(`Cannot confirm registered project bindings: ${dir}`);
  }
  return entries;
}

/** Listed projects, newest first. */
export async function readRecents(stateDir: string): Promise<RecentProject[]> {
  return (await readRegistry(stateDir).catch(() => []))
    .filter((e) => e.listed)
    .sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt))
    .slice(0, MAX_RECENTS)
    .map(({ repoRoot, name, lastOpenedAt, addedAt }) => ({
      repoRoot,
      name,
      lastOpenedAt,
      addedAt,
    }));
}

/** Every root this Host has ever bound, listed or forgotten; never truncated. */
export async function knownProjectRoots(stateDir: string): Promise<string[]> {
  return (await readRegistry(stateDir)).map((e) => e.repoRoot).sort();
}

/**
 * Records an opened project and lists it again if it had been forgotten. `listed: false` records
 * one the person never sees as a project (the Host's own front desk).
 */
export async function registerProject(
  stateDir: string,
  repoRoot: string,
  name: string,
  at = new Date().toISOString(),
  listed = true,
): Promise<void> {
  const root = canonicalRoot(repoRoot);
  const known = await readEntry(entryFile(stateDir, root));
  await writeEntry(stateDir, {
    repoRoot: root,
    name,
    lastOpenedAt: at,
    addedAt: known?.addedAt ?? at,
    listed,
  });
}

/** Takes a project off the list; its state directory, and so its history, stays. */
export async function unlistProject(stateDir: string, repoRoot: string): Promise<void> {
  const root = canonicalRoot(repoRoot);
  const entry = await readEntry(entryFile(stateDir, root));
  if (entry?.listed) await writeEntry(stateDir, { ...entry, listed: false });
}

/**
 * Every top-level entry the Host creates in a state directory. The layout migration
 * only deletes entries it names; anything else, listed here or not, is left alone.
 */
export const STATE_ENTRIES: readonly string[] = [
  "projects",
  "skills",
  "skills.lock.json",
  "bin",
  "runtime",
  "agent-workspaces",
  "apps",
  "runtimes.json",
  "front-desk.json",
  "layout",
  "host.sock",
  "host.json",
  "host.lock",
  "host.log",
];
/** Left behind by earlier builds; no current code creates them. */
const OBSOLETE_ENTRIES: readonly string[] = ["multica-workspaces", "recent.json"];

function legacyRoot(projectDir: string): string | null {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(join(projectDir, "state.db"), { readOnly: true });
    const root = getMeta(db, "repo_root");
    return root && isAbsolute(root) ? root : null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

async function migrateToRegistry(stateDir: string): Promise<void> {
  const directory = join(stateDir, "projects");
  const names = await readdir(directory).catch(() => [] as string[]);
  // Directories that predate project.json: adopt them, moved to the canonical hash if needed.
  for (const name of names.filter((n) => /^[a-f0-9]{12}$/.test(n))) {
    const dir = join(directory, name);
    if (await readEntry(join(dir, "project.json"))) continue;
    const root = legacyRoot(dir);
    if (!root) continue;
    const canonical = canonicalRoot(root);
    const target = projectStateDir(stateDir, canonical);
    if (
      target !== dir &&
      !(await stat(target).then(
        () => true,
        () => false,
      ))
    )
      await rename(dir, target);
    else if (target !== dir) continue;
    await writeEntry(stateDir, {
      repoRoot: canonical,
      name: basename(canonical),
      lastOpenedAt: new Date(0).toISOString(),
      addedAt: new Date(0).toISOString(),
      listed: false,
    });
  }
  const raw = await readFile(join(stateDir, "recent.json"), "utf8").catch(() => "[]");
  let recents: unknown;
  try {
    recents = JSON.parse(raw);
  } catch {
    recents = [];
  }
  for (const item of Array.isArray(recents) ? (recents as Partial<RecentProject>[]) : []) {
    if (typeof item.repoRoot !== "string" || typeof item.lastOpenedAt !== "string") continue;
    await registerProject(
      stateDir,
      item.repoRoot,
      item.name || basename(item.repoRoot),
      item.lastOpenedAt,
    );
  }
}

/**
 * Versioned state-directory migration, run once at Host start. v1: one project registry
 * (recent.json folded in) and the leftovers no current code creates.
 */
export async function migrateStateLayout(stateDir: string): Promise<void> {
  await mkdir(stateDir, { recursive: true });
  const current = Number.parseInt(
    await readFile(join(stateDir, "layout"), "utf8").catch(() => "0"),
    10,
  );
  if (current >= LAYOUT_VERSION) return;
  await migrateToRegistry(stateDir);
  for (const entry of OBSOLETE_ENTRIES)
    await rm(join(stateDir, entry), { recursive: true, force: true });
  await writeFile(join(stateDir, "layout"), `${LAYOUT_VERSION}\n`);
}
