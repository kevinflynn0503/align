import { parse } from "yaml";

/** Read-only inventory. Agent.skills remains the sole saved selection. */
export interface SkillCatalogEntry {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly description: string;
  readonly aliases: readonly string[];
  readonly sources: readonly string[];
  readonly status: "ready" | "invalid" | "conflict" | "builtin" | "missing";
  readonly reason?: string;
}
export interface SkillCatalog {
  readonly items: readonly SkillCatalogEntry[];
}
export interface SkillCatalogInput {
  readonly expectedRepoRoot: string;
  readonly selected?: readonly string[];
}

/** A source from which a user-library Skill can be imported. */
export type SkillLibrarySource =
  | { readonly kind: "local"; readonly path: string }
  | { readonly kind: "git"; readonly url: string; readonly ref?: string; readonly subdir?: string }
  | { readonly kind: "manual" }
  | { readonly kind: "archive"; readonly path: string }
  | { readonly kind: "url"; readonly url: string }
  | {
      readonly kind: "runtime";
      readonly runtimeId: string;
      readonly sourcePath: string;
      readonly scopeId: string;
    };

/** The immutable source binding recorded in ~/.align/skills.lock.json. */
export interface SkillLockRecord {
  readonly name: string;
  readonly source: SkillLibrarySource;
  /** Resolved git ref, when `source.kind` is `git`. */
  readonly ref?: string;
  /** Resolved commit (git) or snapshot identity (local source). */
  readonly sha: string;
  /** Exact tree identity, separate from the upstream commit. */
  readonly revision?: string;
  readonly sourceCommit?: string;
  readonly modifiedFromRevision?: string;
  /** Hash of the complete validated Skill tree. */
  readonly contentHash: string;
  readonly addedAt: string;
  readonly updatedAt?: string;
  readonly warnings?: readonly string[];
}

/** One validated Skill in the cross-project user library. */
export interface SkillLibraryEntry {
  readonly name: string;
  readonly description: string;
  /** Absolute library directory, exposed for display only. */
  readonly path: string;
  readonly lock: SkillLockRecord;
  readonly files: readonly string[];
  readonly boundAgentIds: readonly string[];
  readonly bindings?: readonly {
    readonly repoRoot: string;
    readonly agentId: string;
    readonly agentName: string;
    readonly reference: string;
  }[];
  /** Previously installed revisions, newest first. Older Hosts may omit it. */
  readonly history?: readonly SkillRevision[];
  readonly status: "ready" | "missing" | "invalid";
  readonly reason?: string;
}

/** An immutable installed Skill revision retained for review and rollback. */
export interface SkillRevision {
  readonly sha: string;
  /** Exact tree identity, separate from the upstream commit. */
  readonly revision?: string;
  readonly sourceCommit?: string;
  readonly modifiedFromRevision?: string;
  readonly contentHash: string;
  readonly source: SkillLibrarySource;
  /** ISO timestamp at which this revision was installed. */
  readonly at: string;
  /** Optional display metadata supplied by Hosts with richer history. */
  readonly name?: string;
  readonly description?: string;
  readonly files?: readonly string[];
}

export interface SkillLibrary {
  readonly items: readonly SkillLibraryEntry[];
}
export type SkillLibraryItem = SkillLibraryEntry;
export type SkillLock = SkillLockRecord;

/** The result of importing a local directory or a git source. */
export interface SkillAddResult {
  readonly item: SkillLibraryEntry;
  readonly created: boolean;
}

/** Alias kept parallel with other Host input names. */
export type SkillFileEdit =
  | {
      readonly op: "put";
      readonly path: string;
      readonly content: string;
      readonly executable?: boolean;
    }
  | { readonly op: "delete"; readonly path: string }
  | { readonly op: "move"; readonly from: string; readonly path: string };
export type SkillAddInput =
  | Exclude<SkillLibrarySource, { kind: "manual" | "runtime" }>
  | { readonly kind: "manual"; readonly files: readonly SkillFileEdit[] }
  | {
      readonly kind: "runtime";
      readonly runtimeId: string;
      readonly inventoryId: string;
      readonly itemId: string;
      readonly expectedRepoRoot: string;
      readonly name?: string;
    };
export type SkillSource = SkillLibrarySource;

export interface SkillUpdatePreviewInput {
  /** Empty only for a first import preview; the source determines its validated name. */
  readonly name: string;
  /** Explicit source to compare; omitted means the Skill's recorded source. */
  readonly source?: SkillAddInput;
  readonly edits?: readonly SkillFileEdit[];
  readonly expectedRevision?: string;
  /** Reuse an existing preview when the caller is retrying a lost response. */
  readonly previewId?: string;
}

export interface SkillFileChange {
  readonly path: string;
  readonly kind: "added" | "removed" | "changed";
  readonly beforeHash?: string;
  readonly afterHash?: string;
}

/** A reviewable update. Applying it must use the exact `nextSha`. */
export interface SkillUpdatePreview {
  /** Stable identity for this reviewable update. */
  readonly previewId?: string;
  readonly name: string;
  readonly source?: SkillLibrarySource;
  readonly currentSha: string;
  readonly nextSha: string;
  readonly currentContentHash: string;
  readonly nextContentHash: string;
  readonly baseRevision?: string;
  readonly nextRevision?: string;
  readonly files: readonly SkillFileChange[];
}

export type PreviewSkillUpdateInput = SkillUpdatePreviewInput;
export type SkillPreviewInput = SkillUpdatePreviewInput;

export interface SkillApplyUpdateInput {
  readonly name: string;
  readonly expectedRevision?: string;
  readonly sha: string;
  /** Preview identity returned by `previewSkillUpdate`, when available. */
  readonly previewId?: string;
}
export type ApplySkillUpdateInput = SkillApplyUpdateInput;
export type SkillUpdate = SkillUpdatePreview;

export interface SkillApplyUpdateResult {
  readonly item: SkillLibraryEntry;
  readonly previousSha: string;
}

export interface SkillRollbackInput {
  readonly name: string;
  /** Revision SHA from `SkillRevision.sha` / `SkillLibraryEntry.history`. */
  readonly sha: string;
  /** Optional compare-and-swap guard for the currently installed revision. */
  readonly expectedSha?: string;
}

export interface SkillRollbackResult {
  readonly item: SkillLibraryEntry;
  readonly previousSha: string;
  readonly restoredSha: string;
}

export interface SkillRemoveInput {
  readonly name: string;
  readonly expectedRevision?: string;
}

export interface SkillRemoveResult {
  readonly name: string;
  readonly removed: boolean;
  /** Non-empty when removal was refused because Agents still bind the Skill. */
  readonly boundAgentIds: readonly string[];
}

export interface SkillFileInput {
  readonly name: string;
  readonly revision?: string;
  readonly previewId?: string;
  /** Skill-relative path; `SKILL.md` is the usual entry point. */
  readonly path: string;
}

export interface SkillFile {
  readonly name: string;
  readonly revision?: string;
  readonly encoding?: "utf8" | "binary";
  readonly byteLength?: number;
  readonly path: string;
  readonly content: string;
  readonly contentHash: string;
}
export type SkillFileResult = SkillFile;

export interface NativeSkillRef {
  readonly runtimeId: string;
  readonly scopeId: string;
  readonly root: "provider" | "universal" | "project" | "plugin";
  readonly key: string;
  readonly name: string;
  readonly plugin?: string;
}
export interface NativeSkillItem {
  readonly id: string;
  readonly ref: NativeSkillRef;
  readonly name: string;
  readonly description: string;
  readonly path: string;
  readonly revision: string;
  readonly fileCount: number;
  readonly canDisable: boolean;
  readonly reason?: string;
}
export interface RuntimeSkillsInput {
  readonly runtimeId: string;
  readonly expectedRepoRoot: string;
}
export interface RuntimeSkills {
  readonly inventoryId: string;
  readonly runtimeId: string;
  readonly scopeId: string;
  readonly capturedAt: string;
  readonly status: "ready" | "partial" | "unsupported";
  readonly warnings: readonly string[];
  readonly items: readonly NativeSkillItem[];
}

/** Parse data only: unknown frontmatter fields never become permissions or instructions. */
export function parseSkillMetadata(source: string): { name: string; description: string } {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  if (!header) throw new Error("Skill requires YAML frontmatter");
  const meta = parse(header[1]!);
  const name = typeof meta?.name === "string" ? meta.name.trim() : "";
  const description = typeof meta?.description === "string" ? meta.description.trim() : "";
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name)) throw new Error("Invalid Skill name");
  if (!description) throw new Error("Skill requires a description");
  return { name, description };
}
