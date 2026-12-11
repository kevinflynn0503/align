import type {
  SkillAddInput,
  SkillAddResult,
  SkillApplyUpdateResult,
  SkillFile,
  SkillFileInput,
  SkillLibrary,
  SkillLibraryEntry,
  SkillLibrarySource,
  SkillRemoveInput,
  SkillRemoveResult,
  SkillRollbackResult,
  SkillRevision,
  SkillUpdatePreview,
  SkillUpdatePreviewInput,
} from "@align/contracts";
import { parseSkillMetadata } from "@align/contracts";
import type { Agent } from "@align/contracts";
import type { MockState } from "./state.js";
import {
  nativeInventoryId,
  nativeScopeId,
  nativeSkillFiles,
  nativeSkillRoot,
} from "./native-inventory.js";

interface RecordEntry {
  readonly source: SkillLibrarySource;
  readonly files: Map<string, string>;
  readonly description: string;
  readonly sha: string;
  readonly contentHash: string;
  readonly addedAt: string;
  readonly history?: readonly SkillRevision[];
}

const stableHash = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").repeat(8);
};

const hash = (files: Map<string, string>) =>
  stableHash(
    [...files.keys()]
      .sort()
      .map((name) => `${name}\0${files.get(name)}\0`)
      .join(""),
  );

const pathFor = (source: string) => source.replace(/\\/g, "/").replace(/\/$/, "");

/** Small deterministic user-library model for MockHost and UI tests. */
export class MockSkillLibrary {
  readonly #entries = new Map<string, RecordEntry>();
  readonly #snapshots = new Map<string, Map<string, Map<string, string>>>();

  constructor(private readonly state: MockState) {}

  #lang(): "zh" | "en" {
    return this.state.project?.language === "en" ? "en" : "zh";
  }

  #agents(): readonly Agent[] {
    return [...this.state.agents.values()];
  }

  #entry(item: [string, RecordEntry]): SkillLibraryEntry {
    const [name, value] = item;
    const boundAgentIds = this.#agents()
      .filter((agent) =>
        (agent.skills ?? []).some(
          (skill) => skill === name || skill === `lib:${name}` || skill.startsWith(`lib:${name}@`),
        ),
      )
      .map((agent) => agent.id);
    return {
      name,
      description: value.description,
      path: `~/.align/skills/${name}`,
      files: [...value.files.keys()].sort(),
      lock: {
        name,
        source: value.source,
        sha: value.sha,
        revision: value.sha,
        contentHash: value.contentHash,
        addedAt: value.addedAt,
      },
      boundAgentIds,
      status: "ready",
      ...(value.history?.length ? { history: value.history } : {}),
    };
  }

  list(): SkillLibrary {
    return { items: [...this.#entries.entries()].map((item) => this.#entry(item)) };
  }

  add(source: SkillAddInput): SkillAddResult {
    const files = new Map<string, string>();
    if (source.kind === "manual") {
      for (const edit of source.files)
        if (edit.op === "put") {
          this.#path(edit.path);
          files.set(edit.path, edit.content);
        }
    } else if (source.kind === "local") {
      const root = pathFor(source.path);
      const prefix = root.endsWith("/SKILL.md") ? root.slice(0, -"/SKILL.md".length) : root;
      for (const [path, content] of this.state.files.entries())
        if (path.startsWith(`${prefix}/`)) files.set(path.slice(prefix.length + 1), content);
    } else if (source.kind === "runtime") {
      if (source.expectedRepoRoot !== this.state.project?.repoRoot)
        throw new Error("Project changed");
      const native =
        source.inventoryId === nativeInventoryId(source.runtimeId)
          ? nativeSkillFiles(source.runtimeId, source.itemId, this.#lang())
          : undefined;
      if (!native)
        throw new Error(
          this.#lang() === "en"
            ? "This Skill is no longer installed."
            : "这个 Skill 已不在本机，无法导入。",
        );
      for (const [path, content] of native) files.set(path, content);
    } else
      throw new Error(
        this.#lang() === "en"
          ? "This Skill source can only be imported in the desktop app."
          : "这种来源的 Skill 只能在桌面版中导入。",
      );
    const storedSource: SkillLibrarySource =
      source.kind === "manual"
        ? { kind: "manual" }
        : source.kind === "runtime"
          ? {
              kind: "runtime",
              runtimeId: source.runtimeId,
              sourcePath: `${nativeSkillRoot(source.runtimeId)}/${source.itemId.split(":").at(-1)}`,
              scopeId: nativeScopeId(source.runtimeId),
            }
          : source;
    const skill = files.get("SKILL.md");
    if (!skill) throw new Error("Skill source is missing SKILL.md");
    const metadata = parseSkillMetadata(skill);
    const contentHash = hash(files);
    const previous = this.#entries.get(metadata.name);
    if (
      previous &&
      (previous.contentHash !== contentHash ||
        JSON.stringify(previous.source) !== JSON.stringify(storedSource))
    )
      throw new Error(
        `Skill ${metadata.name} already exists; preview and apply an update before replacing it`,
      );
    if (previous) return { item: this.#entry([metadata.name, previous]), created: false };
    const entry: RecordEntry = {
      source: storedSource,
      files,
      description: metadata.description,
      sha: contentHash,
      contentHash,
      addedAt: new Date().toISOString(),
    };
    this.#entries.set(metadata.name, entry);
    return { item: this.#entry([metadata.name, entry]), created: true };
  }

  readonly #previews = new Map<
    string,
    { source: SkillLibrarySource; incoming: RecordEntry; currentSha: string; previewId: string }
  >();

  preview(
    name: string,
    source?: SkillAddInput,
    options: SkillUpdatePreviewInput = { name },
  ): SkillUpdatePreview {
    let current = this.#entries.get(name);
    if (!current && !source) throw new Error(`Unknown Skill: ${name}`);
    const incomingLibrary = new MockSkillLibrary(this.state);
    if (options.expectedRevision && options.expectedRevision !== (current?.sha ?? ""))
      throw new Error("Skill changed since editing started");
    let input = source;
    if (options.edits) {
      if (!current) throw new Error("Editing requires an installed Skill");
      const edited = new Map(current.files);
      for (const edit of options.edits) {
        this.#path(edit.path);
        if (edit.op === "move") {
          this.#path(edit.from);
          if (edit.from === "SKILL.md" || !edited.has(edit.from) || edited.has(edit.path))
            throw new Error("Invalid Skill file rename");
          edited.set(edit.path, edited.get(edit.from)!);
          edited.delete(edit.from);
        } else if (edit.op === "delete") {
          if (edit.path === "SKILL.md") throw new Error("SKILL.md cannot be removed");
          edited.delete(edit.path);
        } else edited.set(edit.path, edit.content);
      }
      input = {
        kind: "manual",
        files: [...edited].map(([path, content]) => ({ op: "put", path, content })),
      };
    }
    if (!input && current?.source.kind === "manual")
      throw new Error("Manual Skills are updated through file edits");
    const imported = incomingLibrary.add(input ?? (current!.source as SkillAddInput));
    if (name && imported.item.name !== name) throw new Error("Skill update changes its name");
    if (!name) {
      name = imported.item.name;
      current = this.#entries.get(name);
    }
    const incoming = {
      ...incomingLibrary.#entries.get(name)!,
      ...(options.edits ? { source: current!.source } : {}),
    };
    const previewId = crypto.randomUUID();
    this.#previews.set(name, {
      source: incoming.source,
      incoming,
      currentSha: current?.sha ?? "",
      previewId,
    });
    const paths = [...new Set([...(current?.files.keys() ?? []), ...incoming.files.keys()])].sort();
    return {
      name,
      previewId,
      baseRevision: current?.sha ?? "",
      nextRevision: incoming.sha,
      currentSha: current?.sha ?? "",
      nextSha: incoming.sha,
      currentContentHash: current?.contentHash ?? "",
      nextContentHash: incoming.contentHash,
      files: paths
        .filter((path) => current?.files.get(path) !== incoming.files.get(path))
        .map((path) => ({
          path,
          kind: !current?.files.has(path)
            ? "added"
            : !incoming.files.has(path)
              ? "removed"
              : "changed",
        })),
    };
  }

  apply(input: {
    name: string;
    sha: string;
    previewId?: string;
    expectedRevision?: string;
  }): SkillApplyUpdateResult {
    const current = this.#entries.get(input.name);
    const preview = this.#previews.get(input.name);
    if (
      !preview ||
      input.sha !== preview.incoming.sha ||
      (current?.sha ?? "") !== preview.currentSha ||
      (input.previewId && input.previewId !== preview.previewId) ||
      (input.expectedRevision && input.expectedRevision !== current?.sha)
    )
      throw new Error("Skill update preview is stale");
    const revisions = this.#snapshots.get(input.name) ?? new Map<string, Map<string, string>>();
    if (current) revisions.set(current.sha, new Map(current.files));
    this.#snapshots.set(input.name, revisions);
    const next: RecordEntry = {
      ...preview.incoming,
      addedAt: current?.addedAt ?? preview.incoming.addedAt,
      history: current
        ? [
            {
              sha: current.sha,
              revision: current.sha,
              contentHash: current.contentHash,
              source: current.source,
              at: new Date().toISOString(),
              name: input.name,
              description: current.description,
              files: [...current.files.keys()].sort(),
            },
            ...(current.history ?? []).filter((revision) => revision.sha !== current.sha),
          ]
        : [],
    };
    this.#entries.set(input.name, next);
    this.#previews.delete(input.name);
    return { item: this.#entry([input.name, next]), previousSha: current?.sha ?? "" };
  }

  remove(input: SkillRemoveInput): SkillRemoveResult {
    const current = this.#entries.get(input.name);
    const boundAgentIds = current ? this.#entry([input.name, current]).boundAgentIds : [];
    if (boundAgentIds.length) return { name: input.name, removed: false, boundAgentIds };
    const removed = this.#entries.delete(input.name);
    return { name: input.name, removed, boundAgentIds: [] };
  }

  rollback(input: { name: string; sha: string; expectedSha?: string }): SkillRollbackResult {
    const current = this.#entries.get(input.name);
    if (!current) throw new Error(`Unknown Skill: ${input.name}`);
    if (input.expectedSha && current.sha !== input.expectedSha)
      throw new Error("Skill changed since rollback was requested");
    const revision = current.history?.find((entry) => entry.sha === input.sha);
    const files = this.#snapshots.get(input.name)?.get(input.sha);
    if (!revision || !files) throw new Error(`Skill revision is unavailable: ${input.sha}`);
    const next: RecordEntry = {
      ...current,
      source: revision.source,
      files: new Map(files),
      description: revision.description ?? current.description,
      sha: revision.sha,
      contentHash: revision.contentHash,
      history: [
        {
          sha: current.sha,
          revision: current.sha,
          contentHash: current.contentHash,
          source: current.source,
          at: new Date().toISOString(),
          name: input.name,
          description: current.description,
          files: [...current.files.keys()].sort(),
        },
        ...(current.history ?? []).filter(
          (entry) => entry.sha !== revision.sha && entry.sha !== current.sha,
        ),
      ],
      addedAt: current.addedAt,
    };
    this.#entries.set(input.name, next);
    return {
      item: this.#entry([input.name, next]),
      previousSha: current.sha,
      restoredSha: revision.sha,
    };
  }

  #path(path: string): void {
    if (
      !path ||
      path.startsWith("/") ||
      path.includes("\\") ||
      path.split("/").some((p) => !p || p === "." || p === "..")
    )
      throw new Error("Invalid Skill file path");
  }

  file(input: SkillFileInput): SkillFile {
    const current = this.#entries.get(input.name);
    if (!current && !input.previewId) throw new Error(`Unknown Skill: ${input.name}`);
    if (input.path.includes("..") || input.path.startsWith("/"))
      throw new Error("Invalid Skill file path");
    let files = current?.files ?? new Map<string, string>();
    if (input.previewId) {
      const preview = this.#previews.get(input.name);
      if (preview?.previewId !== input.previewId) throw new Error("Skill preview missing");
      files = preview.incoming.files;
    } else if (input.revision && input.revision !== current?.sha) {
      const old = this.#snapshots.get(input.name)?.get(input.revision);
      if (!old) throw new Error("Skill revision unavailable");
      files = old;
    }
    const content = files.get(input.path);
    if (content === undefined) throw new Error(`Skill file is missing: ${input.path}`);
    return {
      name: input.name,
      path: input.path,
      content,
      encoding: "utf8",
      byteLength: new TextEncoder().encode(content).length,
      contentHash: stableHash(content),
    };
  }
}

const SEEDED: readonly {
  readonly name: string;
  readonly description: Record<"zh" | "en", string>;
  readonly body: Record<"zh" | "en", string>;
}[] = [
  {
    name: "release-notes",
    description: {
      zh: "根据已合并的改动写面向用户的发布说明，分「新增」「改进」「修复」三段。",
      en: "Write user-facing release notes from merged changes, in three parts: New, Improved, Fixed.",
    },
    body: {
      zh: "# 发布说明\n\n1. 用 `git log` 列出自上个标签以来合并的改动。\n2. 合并同一功能的多个提交，只写用户能感知的变化。\n3. 按「新增」「改进」「修复」分段，每条一句话，不出现内部代号。\n4. 破坏性变更单独放在最前面，并写明如何迁移。\n",
      en: "# Release notes\n\n1. List the changes merged since the last tag with `git log`.\n2. Merge commits of the same feature and write only what users can notice.\n3. Group them as New, Improved and Fixed, one sentence each, with no internal code names.\n4. Put breaking changes first and say how to migrate.\n",
    },
  },
  {
    name: "sql-review",
    description: {
      zh: "审查 SQL 与迁移脚本：锁表风险、缺失索引、不可回滚的改动。",
      en: "Review SQL and migration scripts for table locks, missing indexes and changes that cannot be rolled back.",
    },
    body: {
      zh: "# SQL 审查\n\n- 大表加列或加索引时，确认用的是不锁表的写法。\n- 新增的查询条件要有对应索引，并用 `EXPLAIN` 验证。\n- 删除列或表之前，确认没有代码再读它。\n- 每个迁移都要写明如何回滚；回滚不了的要明确指出。\n",
      en: "# SQL review\n\n- When adding a column or index to a large table, confirm the non-locking form is used.\n- Every new filter needs a matching index; verify with `EXPLAIN`.\n- Before dropping a column or table, confirm no code still reads it.\n- Every migration states how to roll back; call out the ones that cannot.\n",
    },
  },
];

/** Two Skills the demo team has already installed; `release-notes` is bound to Ada. */
export function seedSkillLibrary(library: MockSkillLibrary, state: MockState): void {
  const lang = state.project?.language === "en" ? "en" : "zh";
  let pinned = "";
  for (const skill of SEEDED) {
    const added = library.add({
      kind: "manual",
      files: [
        {
          op: "put",
          path: "SKILL.md",
          content: `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description[lang])}\n---\n\n${skill.body[lang]}`,
        },
      ],
    });
    if (skill.name === "release-notes") pinned = `lib:${skill.name}@${added.item.lock.sha}`;
  }
  const ada = state.agents.get("ada");
  if (ada) state.agents.set("ada", { ...ada, skills: [...(ada.skills ?? []), pinned] });
}
