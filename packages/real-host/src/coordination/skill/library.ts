import { editSkillTree } from "./edits.js";
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdir, readFile, rename, rm, lstat, symlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import type { SkillFileEdit } from "@align/contracts";
import { captureSkillSource, type CapturedSkill, type SkillLibrarySource } from "./sources.js";
import { skillPath, skillTree, type SkillTree } from "./skill-tree.js";
export type { SkillLibrarySource } from "./sources.js";
export interface SkillRevision {
  readonly sha: string;
  readonly revision?: string;
  readonly sourceCommit?: string;
  readonly modifiedFromRevision?: string;
  readonly contentHash: string;
  readonly source: SkillLibrarySource;
  readonly at: string;
  readonly name?: string;
  readonly description?: string;
  readonly files?: readonly string[];
}
export interface SkillLockEntry {
  readonly name: string;
  readonly source: SkillLibrarySource;
  readonly ref?: string;
  readonly sha: string;
  readonly revision?: string;
  readonly sourceCommit?: string;
  readonly sourceVersion?: string;
  readonly modifiedFromRevision?: string;
  readonly contentHash: string;
  readonly addedAt: string;
  readonly updatedAt: string;
  readonly warnings?: readonly string[];
  readonly history?: readonly SkillRevision[];
}
export interface SkillLibraryLock {
  readonly version: 1 | 2;
  readonly skills: Record<string, SkillLockEntry>;
  /** Commit aliases survive removal. null permanently marks different content at one commit. */
  readonly commitPins?: Record<string, string | null>;
  readonly applied?: Record<string, { name: string; previousSha: string; entry: SkillLockEntry }>;
}
export interface SkillLibraryItem extends SkillLockEntry {
  readonly aliases: readonly string[];
  readonly path: string;
  readonly description: string;
  readonly files: readonly string[];
}
export interface SkillUpdatePreview {
  readonly previewId: string;
  readonly name: string;
  readonly source: SkillLibrarySource;
  readonly current?: SkillLockEntry;
  readonly incoming: {
    source: SkillLibrarySource;
    sha: string;
    revision: string;
    contentHash: string;
    warnings: readonly string[];
  };
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
}
interface PreviewRecord {
  readonly previewId: string;
  readonly name: string;
  readonly source: SkillLibrarySource;
  readonly base: SkillLockEntry | null;
  readonly incoming: SkillLockEntry;
  readonly createdAt: string;
}
const safeName = (name: string) =>
  Boolean(name) && name !== "." && name !== ".." && !name.includes("\0") && !/[\\/]/.test(name);
const hex = (value: string) => /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(value);
const locks = new Map<string, Promise<void>>();
const owner = new AsyncLocalStorage<{ key: string; active: boolean }>();
async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const current = owner.getStore();
  if (current?.active && current.key === key) return fn();
  const previous = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  const chain = previous.then(() => next);
  locks.set(key, chain);
  await previous;
  const token = { key, active: true };
  try {
    return await owner.run(token, fn);
  } finally {
    token.active = false;
    release();
    if (locks.get(key) === chain) locks.delete(key);
  }
}
async function writeJSON(path: string, data: unknown) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
function originOf(source: SkillLibrarySource): SkillLibrarySource {
  const {
    files: _files,
    inventoryId: _inventory,
    itemId: _item,
    expectedRepoRoot: _project,
    name: _rename,
    ...origin
  } = source;
  return origin;
}

/** One user-library authority: immutable trees + one atomically replaced active lock. */
export class SkillLibrary {
  readonly skillsDir: string;
  readonly lockPath: string;
  readonly #pending = new Map<string, string>();
  constructor(
    readonly stateDir: string,
    private readonly runtimeSource?: (source: SkillLibrarySource) => Promise<CapturedSkill>,
  ) {
    this.skillsDir = join(stateDir, "skills");
    this.lockPath = join(stateDir, "skills.lock.json");
  }
  withBindingWrite<T>(action: () => Promise<T>): Promise<T> {
    return withLock(this.lockPath, action);
  }
  private async lock(): Promise<SkillLibraryLock> {
    try {
      const value = JSON.parse(await readFile(this.lockPath, "utf8")) as SkillLibraryLock;
      if (![1, 2].includes(value.version) || !value.skills || typeof value.skills !== "object")
        throw new Error();
      return await this.commitClaims({
        ...value,
        skills: Object.assign(Object.create(null), value.skills),
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return { version: 2, skills: Object.create(null), commitPins: {} };
      throw new Error("Invalid Skill library lock");
    }
  }
  /** One commit may contain several same-name Skills: it is not a content identity. */
  private async commitClaims(lock: SkillLibraryLock): Promise<SkillLibraryLock> {
    if (lock.commitPins && (typeof lock.commitPins !== "object" || Array.isArray(lock.commitPins)))
      throw new Error("Invalid Skill commit aliases");
    const pins = { ...lock.commitPins };
    for (const [key, revision] of Object.entries(pins))
      if (!/@[a-f0-9]{40}$/.test(key) || (revision !== null && !/^[a-f0-9]{64}$/.test(revision)))
        throw new Error("Invalid Skill commit alias");
    for (const entry of Object.values(lock.skills)) {
      for (const [index, candidate] of [entry, ...(entry.history ?? [])].entries()) {
        if (!/^[a-f0-9]{40}$/.test(candidate.sha)) continue;
        const key = `${entry.name}@${candidate.sha}`;
        // Old locks may lack content revisions; verify retained bytes before claiming an alias.
        const revision =
          candidate.revision ??
          (await this.readTree({ ...candidate, name: entry.name }, index !== 0).then(
            (tree) => tree.revision,
            () => null,
          ));
        const claim = revision && /^[a-f0-9]{64}$/.test(revision) ? revision : null;
        pins[key] = Object.hasOwn(pins, key) && pins[key] !== claim ? null : claim;
      }
    }
    return { ...lock, commitPins: pins };
  }
  private async writeLock(lock: SkillLibraryLock): Promise<void> {
    await writeJSON(this.lockPath, await this.commitClaims(lock));
  }
  private assertUnambiguous(lock: SkillLibraryLock, name: string, sha: string): void {
    if (/^[a-f0-9]{40}$/.test(sha) && !lock.commitPins?.[`${name}@${sha}`])
      throw new Error(
        "Skill commit alias is ambiguous or unavailable; select its content revision",
      );
  }
  private treePath(name: string, revision: string): string {
    if (!safeName(name) || !/^[a-f0-9]{64}$/.test(revision))
      throw new Error("Invalid Skill revision identity");
    return join(this.skillsDir, ".revisions", revision, name);
  }
  private previewPath(id: string): string {
    if (!/^[a-f0-9-]{20,64}$/i.test(id)) throw new Error("Invalid Skill preview");
    return join(this.skillsDir, ".previews", id, "preview.json");
  }
  private async readTree(
    entry: Pick<SkillLockEntry, "name" | "sha" | "revision" | "contentHash">,
    historical = false,
  ): Promise<SkillTree> {
    if (!safeName(entry.name) || !hex(entry.sha))
      throw new Error("Invalid user Skill lock identity");
    const path = entry.revision
      ? this.treePath(entry.name, entry.revision)
      : historical
        ? join(this.skillsDir, ".history", entry.name, entry.sha)
        : join(this.skillsDir, entry.name);
    const tree = await skillTree(path);
    if (
      tree.name !== entry.name ||
      tree.contentHash !== entry.contentHash ||
      (entry.revision && tree.revision !== entry.revision)
    )
      throw new Error(`User Skill content integrity changed: ${entry.name}`);
    return tree;
  }
  private async persistTree(tree: SkillTree, name: string): Promise<void> {
    const target = this.treePath(name, tree.revision);
    if (
      await lstat(target).then(
        () => true,
        () => false,
      )
    ) {
      const existing = await skillTree(target);
      if (existing.revision !== tree.revision) throw new Error("Skill history integrity changed");
      return;
    }
    await mkdir(dirname(target), { recursive: true });
    const temporary = `${target}.${randomUUID()}.tmp`;
    await mkdir(temporary);
    try {
      for (const [path, bytes] of tree.files) {
        const file = join(temporary, skillPath(path));
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, bytes, {
          mode: (tree.modes.get(path) ?? 0o644) & 0o111 ? 0o755 : 0o644,
        });
      }
      await rename(temporary, target);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
  /** A display-compatible alias, never the execution lookup authority for v2 locks. */
  private async projectAlias(entry: SkillLockEntry): Promise<void> {
    if (!entry.revision) return;
    const target = join(this.skillsDir, entry.name),
      temporary = `${target}.${randomUUID()}.link`;
    try {
      const prior = await lstat(target).catch(() => undefined);
      if (prior && !prior.isSymbolicLink())
        await rename(target, `${target}.legacy-${randomUUID()}`);
      await symlink(
        process.platform === "win32"
          ? this.treePath(entry.name, entry.revision)
          : relative(this.skillsDir, this.treePath(entry.name, entry.revision)),
        temporary,
        process.platform === "win32" ? "junction" : "dir",
      );
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  private async entryItem(
    entry: SkillLockEntry,
    lock?: SkillLibraryLock,
  ): Promise<SkillLibraryItem> {
    const tree = await this.readTree(entry);
    const commitAvailable =
      entry.sha.length !== 40 ||
      (lock ?? (await this.lock())).commitPins?.[`${entry.name}@${entry.sha}`] === tree.revision;
    return {
      ...entry,
      aliases: [
        ...new Set([
          `lib:${entry.name}@${tree.revision}`,
          ...(commitAvailable ? [`lib:${entry.name}@${entry.sha}`] : []),
        ]),
      ],
      revision: tree.revision,
      ...(entry.source.type === "git" && /^[a-f0-9]{40}$/.test(entry.sha)
        ? { sourceCommit: entry.sha }
        : {}),
      path: join(this.skillsDir, entry.name),
      description: tree.description,
      files: [...tree.files.keys()].sort(),
    };
  }
  async resolveSelection(reference: string): Promise<SkillLibraryItem> {
    const match = /^lib:([a-zA-Z0-9][a-zA-Z0-9_.-]*)@([a-f0-9]{40}|[a-f0-9]{64})$/.exec(reference);
    if (!match) throw new Error(`User Skill requires an explicit pinned revision: ${reference}`);
    const lock = await this.lock(),
      entry = lock.skills[match[1]!];
    if (!entry)
      throw new Error(`User Skill revision is unavailable; rebind or rollback: ${reference}`);
    const item = await this.entryItem(entry, lock);
    if (!item.aliases.includes(reference))
      throw new Error(`User Skill revision is unavailable; rebind or rollback: ${reference}`);
    return {
      ...item,
      path: entry.revision ? this.treePath(entry.name, entry.revision) : item.path,
    };
  }
  async list(): Promise<SkillLibraryItem[]> {
    const lock = await this.lock(),
      items: SkillLibraryItem[] = [];
    for (const entry of Object.values(lock.skills)) {
      try {
        items.push(await this.entryItem(entry, lock));
      } catch {
        items.push({
          ...entry,
          aliases: [],
          path: join(this.skillsDir, entry.name),
          description: "",
          files: [],
        });
      }
    }
    return items.sort((a, b) => a.name.localeCompare(b.name));
  }
  private makeEntry(
    tree: CapturedSkill,
    source: SkillLibrarySource,
    previous?: SkillLockEntry,
    edited = false,
  ): SkillLockEntry {
    const now = new Date().toISOString();
    return {
      name: tree.name,
      source: originOf(source),
      sha: edited || !tree.sourceCommit ? tree.revision : tree.sourceCommit,
      revision: tree.revision,
      contentHash: tree.contentHash,
      addedAt: previous?.addedAt ?? now,
      updatedAt: now,
      ...(source.ref ? { ref: source.ref } : {}),
      ...(tree.sourceCommit || (edited && previous?.sourceCommit)
        ? { sourceCommit: tree.sourceCommit ?? previous!.sourceCommit! }
        : {}),
      ...(tree.sourceVersion ? { sourceVersion: tree.sourceVersion } : {}),
      ...(edited ? { modifiedFromRevision: previous!.revision! } : {}),
      ...(tree.warnings.length ? { warnings: tree.warnings } : {}),
    };
  }
  private async revisionOf(entry: SkillLockEntry): Promise<SkillRevision> {
    const tree = await this.readTree(entry);
    await this.persistTree(tree, entry.name);
    return {
      ...entry,
      revision: tree.revision,
      at: entry.updatedAt,
      description: tree.description,
      files: [...tree.files.keys()].sort(),
    };
  }
  async addSkill(source: string | SkillLibrarySource): Promise<SkillLibraryItem> {
    const origin = typeof source === "string" ? { type: "local" as const, path: source } : source;
    const tree = await captureSkillSource(origin, this.runtimeSource);
    return withLock(this.lockPath, async () => {
      const lock = await this.lock(),
        previous = lock.skills[tree.name];
      if (previous) {
        const item = await this.entryItem(previous);
        if (
          item.revision === tree.revision &&
          JSON.stringify(previous.source) === JSON.stringify(originOf(origin))
        )
          return item;
        throw new Error(
          `Skill ${tree.name} already exists; preview and apply an update before replacing it`,
        );
      }
      await this.persistTree(tree, tree.name);
      const entry = this.makeEntry(tree, origin);
      lock.skills[tree.name] = entry;
      await this.writeLock({ ...lock, version: 2 });
      await this.projectAlias(entry);
      return this.entryItem(entry);
    });
  }
  async previewSkillUpdate(
    name: string,
    source?: string | SkillLibrarySource,
    options: {
      edits?: readonly SkillFileEdit[];
      expectedRevision?: string;
      previewId?: string;
    } = {},
  ): Promise<SkillUpdatePreview> {
    if (options.previewId) return this.previewView(await this.readPreview(options.previewId));
    if (source && options.edits) throw new Error("Choose a source refresh or file edits");
    const initial = await this.lock();
    let old = name ? initial.skills[name] : undefined;
    if (!old && !source) throw new Error(`Unknown Skill: ${name}`);
    const before = old ? await this.readTree(old) : undefined;
    if (
      options.expectedRevision !== undefined &&
      options.expectedRevision !== (before?.revision ?? "")
    )
      throw new Error("Skill changed since editing started");
    if (options.edits && (!before || !options.expectedRevision))
      throw new Error("Editing requires the base Skill revision");
    const origin =
      typeof source === "string"
        ? { type: "local" as const, path: source }
        : (source ?? old!.source);
    const incoming = options.edits
      ? editSkillTree(before, options.edits)
      : await captureSkillSource(origin, this.runtimeSource);
    if (name && incoming.name !== name)
      throw new Error("Skill name mismatch; copy as a new Skill to rename it");
    if (!name) {
      name = incoming.name;
      old = initial.skills[name];
    }
    const baseTree = before ?? (old ? await this.readTree(old) : undefined);
    const current =
      old && baseTree
        ? {
            ...old,
            revision: baseTree.revision,
            ...(old.source.type === "git" && /^[a-f0-9]{40}$/.test(old.sha)
              ? { sourceCommit: old.sha }
              : {}),
          }
        : null;
    return withLock(this.lockPath, async () => {
      const fresh = (await this.lock()).skills[name];
      const freshRevision = fresh ? (await this.readTree(fresh)).revision : "";
      if (freshRevision !== (baseTree?.revision ?? ""))
        throw new Error("Skill changed during preview");
      if (baseTree) await this.persistTree(baseTree, name);
      await this.persistTree(incoming, name);
      const previewId = randomUUID(),
        preview: PreviewRecord = {
          previewId,
          name,
          source: originOf(origin),
          base: current,
          incoming: this.makeEntry(incoming, origin, current ?? undefined, Boolean(options.edits)),
          createdAt: new Date().toISOString(),
        };
      await writeJSON(this.previewPath(previewId), preview);
      this.#pending.set(name, previewId);
      return this.previewView(preview);
    });
  }
  private async readPreview(id: string): Promise<PreviewRecord> {
    try {
      const preview = JSON.parse(await readFile(this.previewPath(id), "utf8")) as PreviewRecord;
      if (preview.previewId !== id || !safeName(preview.name)) throw new Error();
      return preview;
    } catch {
      throw new Error(`Skill preview is missing or invalid: ${id}`);
    }
  }
  private async previewView(preview: PreviewRecord): Promise<SkillUpdatePreview> {
    const before = preview.base
        ? await this.readTree(preview.base)
        : { files: new Map<string, Buffer>(), modes: new Map<string, number>() },
      after = await this.readTree(preview.incoming);
    const added: string[] = [],
      changed: string[] = [],
      removed: string[] = [];
    for (const [path, bytes] of after.files) {
      if (!before.files.has(path)) added.push(path);
      else if (
        !bytes.equals(before.files.get(path)!) ||
        Boolean((before.modes.get(path) ?? 0o644) & 0o111) !==
          Boolean((after.modes.get(path) ?? 0o644) & 0o111)
      )
        changed.push(path);
    }
    for (const path of before.files.keys()) if (!after.files.has(path)) removed.push(path);
    return {
      previewId: preview.previewId,
      name: preview.name,
      source: preview.source,
      ...(preview.base ? { current: preview.base } : {}),
      incoming: {
        source: preview.source,
        sha: preview.incoming.sha,
        revision: after.revision,
        contentHash: after.contentHash,
        warnings: after.warnings,
      },
      added: added.sort(),
      changed: changed.sort(),
      removed: removed.sort(),
    };
  }
  async applySkillUpdate(
    name: string,
    sha: string | SkillLibrarySource,
    previewId?: string,
    expectedRevision?: string,
  ): Promise<SkillLibraryItem> {
    if (typeof sha !== "string" || !hex(sha))
      throw new Error("Applying a Skill update requires its reviewed preview SHA");
    const id = previewId ?? this.#pending.get(name);
    if (!id) throw new Error("Skill update requires a persisted preview");
    return withLock(this.lockPath, async () => {
      const lock = await this.lock();
      const receipt = lock.applied?.[id];
      if (receipt) {
        if (receipt.name !== name || (receipt.entry.sha !== sha && receipt.entry.revision !== sha))
          throw new Error("Skill apply identity mismatch");
        return this.entryItem(receipt.entry);
      }
      const preview = await this.readPreview(id);
      if (
        preview.name !== name ||
        (preview.incoming.sha !== sha && preview.incoming.revision !== sha)
      )
        throw new Error("Skill preview identity mismatch");
      const previous = lock.skills[name];
      const current = previous ? await this.readTree(previous) : undefined;
      if (
        (current?.revision ?? "") !== (preview.base?.revision ?? "") ||
        (expectedRevision !== undefined && (current?.revision ?? "") !== expectedRevision)
      )
        throw new Error("Skill preview is stale: base revision changed");
      await this.readTree(preview.incoming);
      const prior = previous ? await this.revisionOf(previous) : undefined;
      const entry: SkillLockEntry = {
        ...preview.incoming,
        ...(prior
          ? {
              history: [
                prior,
                ...(previous?.history ?? []).filter(
                  (item) => (item.revision ?? item.sha) !== prior.revision,
                ),
              ],
            }
          : {}),
      };
      lock.skills[name] = entry;
      await this.writeLock({
        ...lock,
        version: 2,
        applied: { ...lock.applied, [id]: { name, previousSha: previous?.sha ?? "", entry } },
      });
      await this.projectAlias(entry);
      return this.entryItem(entry);
    });
  }
  async rollbackSkill(
    name: string,
    sha: string,
    expectedSha?: string,
  ): Promise<{ item: SkillLibraryItem; previousSha: string; restoredSha: string }> {
    return withLock(this.lockPath, async () => {
      const lock = await this.lock(),
        current = lock.skills[name];
      if (!current) throw new Error(`Unknown Skill: ${name}`);
      if (expectedSha && current.sha !== expectedSha && current.revision !== expectedSha)
        throw new Error("Skill changed since rollback was requested");
      this.assertUnambiguous(lock, name, sha);
      const revision = current.history?.find((item) => item.sha === sha || item.revision === sha);
      if (!revision) throw new Error("Skill revision is unavailable");
      const tree = await this.readTree({ ...revision, name }, true);
      await this.persistTree(tree, name);
      const prior = await this.revisionOf(current);
      const entry: SkillLockEntry = {
        name,
        source: revision.source,
        sha: revision.sha,
        revision: tree.revision,
        contentHash: tree.contentHash,
        ...(revision.sourceCommit ? { sourceCommit: revision.sourceCommit } : {}),
        ...(revision.modifiedFromRevision
          ? { modifiedFromRevision: revision.modifiedFromRevision }
          : {}),
        addedAt: current.addedAt,
        updatedAt: new Date().toISOString(),
        history: [
          prior,
          ...(current.history ?? []).filter(
            (item) =>
              (item.revision ?? item.sha) !== tree.revision &&
              (item.revision ?? item.sha) !== prior.revision,
          ),
        ],
      };
      lock.skills[name] = entry;
      await this.writeLock({ ...lock, version: 2 });
      await this.projectAlias(entry);
      return {
        item: await this.entryItem(entry),
        previousSha: current.sha,
        restoredSha: entry.sha,
      };
    });
  }
  async removeSkill(
    name: string,
    boundAgentIds: readonly string[] = [],
    expectedRevision?: string,
  ): Promise<void> {
    if (!safeName(name)) throw new Error("Invalid Skill name");
    if (boundAgentIds.length)
      throw new Error(`Skill ${name} is bound to agents: ${boundAgentIds.join(", ")}`);
    await withLock(this.lockPath, async () => {
      const lock = await this.lock(),
        entry = lock.skills[name];
      if (!entry) return;
      if (expectedRevision && (await this.readTree(entry)).revision !== expectedRevision)
        throw new Error("Skill changed since removal was requested");
      delete lock.skills[name];
      const applied = Object.fromEntries(
        Object.entries(lock.applied ?? {}).filter(([, value]) => value.name !== name),
      );
      await this.writeLock({ ...lock, version: 2, applied });
      await rm(join(this.skillsDir, name), { recursive: true, force: true });
    });
  }
  async skillFile(
    name: string,
    path: string,
    selection: { revision?: string; previewId?: string } = {},
  ): Promise<Buffer> {
    if (!safeName(name) || isAbsolute(path)) throw new Error("Invalid Skill file path");
    skillPath(path);
    const lock = await this.lock(),
      current = lock.skills[name];
    if (selection.revision) this.assertUnambiguous(lock, name, selection.revision);
    if (!current && !selection.previewId) throw new Error(`Unknown Skill: ${name}`);
    if (selection.previewId && selection.revision) throw new Error("Choose a revision or preview");
    let entry: SkillLockEntry = current!;
    if (selection.previewId) {
      const preview = await this.readPreview(selection.previewId);
      if (preview.name !== name) throw new Error("Skill preview name mismatch");
      entry = preview.incoming;
    } else if (
      selection.revision &&
      current &&
      current.revision !== selection.revision &&
      current.sha !== selection.revision
    ) {
      const old = current.history?.find(
        (item) => item.sha === selection.revision || item.revision === selection.revision,
      );
      if (!old) throw new Error("Skill revision is unavailable");
      entry = { ...old, name, addedAt: current.addedAt, updatedAt: old.at };
    }
    const tree = await this.readTree(entry, entry !== current);
    const bytes = tree.files.get(path);
    if (!bytes) throw new Error(`Skill file is missing: ${path}`);
    return bytes;
  }
}
export const createSkillLibrary = (stateDir: string) => new SkillLibrary(stateDir);
export const skillLibrary = createSkillLibrary;
