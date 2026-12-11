import { providerForRuntime, runtimeIdOf } from "./runtimes.js";
import type { HistorySource } from "./planning.js";
import type { RepoKind } from "./repo-kind.js";
import type {
  ExecutionAssignee,
  WorkAssignee,
  ProjectPerson,
  ProjectPersonUpdateInput,
} from "./assignment.js";
import type {
  OnboardingView,
  SaveOnboardingInput,
  ImportOnboardingInput,
  ImportOnboardingResult,
  BootstrapOnboardingInput,
} from "./onboarding.js";
import type {
  AgentActivityQuery,
  AgentActivityHistoryQuery,
  AgentActivitySnapshot,
  AgentActivityHistoryPage,
} from "./agent-activity.js";
import type {
  ApplySkillUpdateInput,
  SkillAddInput,
  SkillAddResult,
  SkillApplyUpdateResult,
  SkillCatalog,
  SkillCatalogInput,
  SkillFile,
  SkillFileInput,
  SkillLibrary,
  SkillRemoveInput,
  SkillRemoveResult,
  SkillRollbackInput,
  SkillRollbackResult,
  SkillUpdatePreview,
  SkillUpdatePreviewInput,
} from "./skills.js";
import type { UsageRange, UsageSummary } from "./usage.js";
import type { ProjectTemplate, ProjectTemplateOptions } from "./project-configuration.js";
import type {
  ConversationResultView,
  PublishConversationResultInput,
} from "./conversation-results.js";
import type { GitBranch, GitCommit, GitCommitChange } from "./git.js";
import type { Change, TimelineEvent, Unsubscribe } from "./events.js";
import type { SupervisionReadback } from "./supervision.js";
import type {
  AdoptContentInput,
  ContentAdoption,
  ContentRef,
  ContentVersion,
  WorkMaterials,
} from "./content.js";
import type {
  Agent,
  Annotation,
  ContextResource,
  Area,
  InboxItem,
  Project,
  Review,
  Run,
  RuntimeInfo,
  Table,
  TableColumn,
  TableRow,
  Task,
  TreeProposal,
  Workspace,
  Understanding,
  UnderstandingSection,
} from "./objects.js";

import type {
  ConversationInput,
  ConversationSendInput,
  ConversationTurnInput,
  ConversationView,
} from "./conversations.js";
import type {
  PreviewCloseReceipt,
  PreviewOpenInput,
  PreviewSession,
  PreviewStatus,
} from "./preview.js";
import type { ChannelPin, ChannelPinInput } from "./channel-pins.js";
import type {
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardPostInput,
  BoardReadQuery,
  BoardReadResult,
} from "./board.js";
import type {
  AppChannelBinding,
  GlobalMemoryItem,
  ImportDshPluginResult,
  PersonalAppBridgeContext,
  PersonalAppBridgeRequest,
  PersonalAppBridgeResponse,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
} from "./plugins.js";
import type { PlatformDiagnostics } from "./platform.js";
import type { ProjectConfiguration, SaveProjectNavigationInput } from "./project-configuration.js";
import type {
  ImportedProjectMaterial,
  PickedPdfMaterial,
  ProjectMaterialImportInput,
  ProjectMaterialSource,
} from "./material-import.js";

export interface FileEntry {
  readonly path: string;
  readonly kind: "file" | "dir";
  readonly children?: readonly FileEntry[];
}

/** One commit that touched a file, newest first in `Host.fileHistory`. */
export interface FileHistoryEntry {
  readonly hash: string;
  /** ISO timestamp of the commit. */
  readonly at: string;
  readonly author: string;
  readonly subject: string;
}

/** A plain Markdown note; its file is the canonical content. */
export interface ProjectNote {
  readonly id: string;
  readonly path: string;
  readonly title: string;
  readonly updatedAt: string;
  /** Absent means a Markdown document; a canvas is a hand-drawn Excalidraw scene. */
  readonly kind?: "document" | "canvas";
  readonly material?: ProjectMaterialSource;
}

export interface ProjectImage {
  readonly path: string;
  readonly mimeType: string;
}

export interface TaskInput {
  readonly title: string;
  readonly goal?: string;
  readonly areaId: string;
  readonly parentId?: string | null;
  readonly acceptance?: string;
  readonly assignee?: WorkAssignee | null;
  readonly workType?: string;
  readonly workState?: string;
  readonly ownerLabel?: string;
  readonly dependsOn?: readonly string[];
}

/**
 * What may be changed about a task. `workState` writes one of the project's own
 * declared words; `status` asks for one of the five execution statuses instead
 * and leaves the translation to the Host, which is the side that holds the
 * declaration (`work-states.ts`). A caller without it — the UI, the Engine
 * recording where a Run left off — states the status and nothing more, and a
 * status the project declares no state for is refused rather than guessed. Sent
 * together, `workState` wins: it already names a state.
 */
export type TaskPatch = Partial<
  Pick<
    Task,
    | "title"
    | "goal"
    | "areaId"
    | "parentId"
    | "acceptance"
    | "assignee"
    | "workState"
    | "status"
    | "ownerLabel"
    | "dependsOn"
  >
>;

export type ProjectPatch = Partial<
  Pick<
    Project,
    | "name"
    | "checks"
    | "defaultProvider"
    | "coordinatorId"
    | "language"
    | "turnIdleTimeoutMin"
    | "runMaxHours"
    | "maxParallelRuns"
    | "baseBranch"
    | "mergeStrategy"
    | "setup"
    | "skillsDir"
    | "planning"
  >
>;

/**
 * Per-turn overrides for `dispatch`, `say` and `proposeTree`. They apply to
 * that turn only — the Agent record is unchanged — and what was actually used
 * is recorded on the Run (`Run.model`, `Run.effort`, `Run.serviceTier`). `effort` is one of the
 * runtime's own words (`RuntimeInfo.efforts`).
 */
export interface TurnOptions {
  /** Planning turns only: which history sources the person ticked; absent = the project's `planning.inherit`. */
  readonly inherit?: readonly import("./planning.js").InheritSource[];
  readonly model?: string;
  readonly effort?: string;
  readonly serviceTier?: string;
  /**
   * Files the person attaches to this message (`say` only). They are copied
   * into the Run, shown on its timeline as `file` events and handed to the
   * agent, which fetches each one by itself.
   */
  readonly attachments?: readonly TurnAttachment[];
}

/** A file the person attaches to a message: its name and bytes (picked, or an image pasted). */
export interface TurnAttachment {
  readonly name: string;
  readonly dataUrl: string;
}

/**
 * Whom a message goes to: a Run (live or finished), or an Agent — with the
 * task it is about when there is one. `recorded` says the caller has already
 * written the text onto that timeline (`align task send` records it as the
 * sender's own note first), so the Host only delivers it to the Agent instead
 * of adding a second, human-attributed record (32 §8.1).
 */
export type SayTarget =
  | { readonly runId: string; readonly recorded?: boolean }
  | { readonly agentId: string; readonly taskId?: string; readonly recorded?: boolean };

/**
 * `dir` is derived from the parent chain when absent. `docs` is the full list
 * of registered documents for this node: what is passed replaces what was
 * stored, so a caller that only means to change the title must send the
 * node's current `docs` back.
 */
export type AreaInput = Omit<Area, "dir" | "result" | "dependencies"> & {
  readonly dir?: string;
  /** Explicit owner selection clears retired identity, even when its readback is null. Not persisted. */
  readonly replaceOwner?: true;
};

/** `effort` defaults to `""` (provider default), `archived` to `false`. */
export type AgentInput = Omit<Agent, "archived" | "effort"> & {
  readonly archived?: boolean;
  readonly effort?: Agent["effort"];
};

/** The fields `updateAgent` changes; everything left out keeps the value on disk at write time. */
export type AgentPatch = Partial<Omit<AgentInput, "id">>;

/**
 * The one merge rule for `updateAgent` (extensions-collaboration.md §13.2),
 * shared by every Host so they cannot drift: the patch lands on the Agent as
 * it is on disk now, not on the caller's older copy, so two inline edits in a
 * row never undo each other. Switching CLI clears the model and effort that
 * only meant something to the old one, unless the same patch sets them.
 */
export function mergeAgentPatch(
  current: Agent,
  patch: AgentPatch,
  /** The runtimes the Host knows, so a switch lands on the new CLI's own defaults. */
  runtimes: readonly RuntimeInfo[] = [],
): AgentInput {
  const currentRuntime = runtimeIdOf(current);
  const nextRuntime = patch.runtime?.trim() ?? "";
  const switched = nextRuntime !== "" && nextRuntime !== currentRuntime;
  const modelChanged =
    !switched && patch.model !== undefined && patch.model.trim() !== current.model.trim();
  if (switched) {
    const after = runtimes.find((r) => r.id === nextRuntime);
    const model = after?.modelCatalog?.find((m) => m.default)?.id ?? after?.models[0] ?? "";
    return {
      ...current,
      ...patch,
      provider: providerForRuntime(nextRuntime),
      model: patch.model ?? model,
      effort: patch.effort ?? "",
      serviceTier: patch.serviceTier ?? "",
      ...(patch.disabledRuntimeSkills === undefined ? { disabledRuntimeSkills: [] } : {}),
      id: current.id,
    };
  }
  const cleared = modelChanged && patch.serviceTier === undefined ? { serviceTier: "" } : {};
  return { ...current, ...patch, ...cleared, id: current.id };
}

/** Without `id` a new row is created; with one, the given cells are merged into that row. */
export interface TableInput {
  readonly id: string;
  readonly title: string;
  readonly columns: readonly TableColumn[];
  /** Old key → new key, for columns being renamed so their cells follow. */
  readonly renames?: { readonly [oldKey: string]: string };
}

export interface RowInput {
  readonly id?: string;
  readonly values: { readonly [key: string]: string };
}

/** Without `id` a new annotation is created (the Host stamps `createdAt`); with one, it is replaced. */
export type AnnotationInput = Omit<Annotation, "id" | "createdAt"> & { readonly id?: string };

/** One channel of a project, as the sidebar lists it under that project. */
export interface ProjectChannel {
  readonly id: string;
  readonly title: string;
  /** Unfinished tasks anywhere under the channel. */
  readonly openTasks: number;
}

/** One repository the person opened before, as the switcher and the first-run screen list them. */
export interface RecentProject {
  readonly repoRoot: string;
  readonly name: string;
  readonly lastOpenedAt: string;
  /** When it was first added; lists that must not reorder on every switch sort by this. */
  readonly addedAt: string;
}

/** One CLI's conversations recorded against the open repository. */
export interface RepoConversations {
  readonly tool: HistorySource;
  readonly count: number;
  /** ISO time of the newest one. */
  readonly lastAt: string;
}

/** A repository found in a local CLI's conversation history. */
export interface SuggestedRepository {
  readonly repoRoot: string;
  readonly name: string;
  readonly lastUsedAt: string;
  /** Runtime ids whose history mentions it (e.g. "claude", "codex"). */
  readonly runtimes: readonly string[];
}

/** The person's front-desk agent: which CLI, model and effort a new project's coordinator uses. */
export interface FrontDeskConfig {
  readonly runtime: string;
  /** "" = the CLI's own default. */
  readonly model: string;
  /** "" = the CLI's own default. */
  readonly effort: string;
  /** Display name for the coordinator; defaults to the first free name (Ada…). */
  readonly name?: string;
}

/** One `<repo>/.align-worktrees/<slug>` checkout on disk (32 §9, 工作区). */
export interface WorktreeUsage {
  readonly path: string;
  /** Task the worktree belongs to, when the Host still knows which. */
  readonly taskId: string | null;
  readonly bytes: number;
  /** Uncommitted changes: such a worktree is never removed automatically. */
  readonly dirty: boolean;
  readonly workspaceId?: string | null;
  readonly branch?: string | null;
  readonly commit?: string | null;
  readonly state?:
    | "ready"
    | "running"
    | "interrupted"
    | "unfinished"
    | "dirty"
    | "unmerged"
    | "missing"
    | "unavailable"
    | "preview"
    | "unmanaged"
    | "locked";
  readonly reason?: string;
  readonly recoverable?: boolean;
  readonly resumeRunId?: string | null;
}

export interface WorkspaceCleanupResult {
  readonly removed: string[];
  readonly retained?: { path: string; reason: string }[];
  /** A checkout may be gone even when deleting its branch failed; report that separately. */
  readonly warnings?: { path: string; reason: string }[];
}

export interface WorkspaceUsage {
  readonly worktrees: readonly WorktreeUsage[];
  /** Run directories under the state dir: bytes on disk and how many Runs. */
  readonly runs: { readonly bytes: number; readonly runs: number };
}

/**
 * The only surface the renderer talks to (docs/product/29 §2.4). Two
 * implementations: `@align/mock` for development and UI tests,
 * and the real Electron/Host bridge for shipping builds.
 */
export interface Host {
  runtimeMcp(
    input: import("./mcp.js").RuntimeMcpInput,
  ): Promise<import("./mcp.js").RuntimeMcpDiscovery>;
  mcpServers(): Promise<readonly import("./mcp.js").McpServerRegistration[]>;
  saveMcpServer(
    input: import("./mcp.js").McpServerInput,
    expectedRepoRoot: string,
  ): Promise<import("./mcp.js").McpServerRegistration>;
  removeMcpServer(
    serverId: string,
    expectedRepoRoot: string,
    expectedRevision: string,
  ): Promise<void>;
  checkMcpServer(
    target: import("./mcp.js").McpTarget,
    expectedRepoRoot: string,
  ): Promise<import("./mcp.js").McpCheckResult>;
  agentMcp(agentId: string, expectedRepoRoot: string): Promise<import("./mcp.js").AgentMcpView>;
  setAgentMcp(
    agentId: string,
    config: import("./mcp.js").AgentMcpConfig,
    expectedRepoRoot: string,
    expectedRevision: string,
  ): Promise<import("./mcp.js").AgentMcpView>;
  project(): Promise<Project | null>;
  areas(): Promise<readonly Area[]>;
  tasks(): Promise<readonly Task[]>;
  agents(): Promise<readonly Agent[]>;
  projectPeople(expectedRepoRoot: string): Promise<readonly ProjectPerson[]>;
  createProjectPerson(
    input: Pick<ProjectPerson, "name" | "description">,
    expectedRepoRoot: string,
  ): Promise<ProjectPerson>;
  updateProjectPerson(
    input: ProjectPersonUpdateInput,
    expectedRepoRoot: string,
  ): Promise<ProjectPerson>;

  runs(): Promise<readonly Run[]>;
  workspaces(): Promise<readonly Workspace[]>;
  inbox(): Promise<readonly InboxItem[]>;
  reviews(): Promise<readonly Review[]>;
  tables(): Promise<readonly Table[]>;
  annotations(expectedRepoRoot?: string): Promise<readonly Annotation[]>;
  contextResources(expectedRepoRoot?: string): Promise<readonly ContextResource[]>;
  /** A registered, integrity-checked image as a data URL; never arbitrary filesystem access. */
  readContextAsset(path: string, expectedRepoRoot?: string): Promise<string>;
  /** Credential-free process, connection and current-project facts for troubleshooting. */
  platformDiagnostics?(): Promise<PlatformDiagnostics>;
  /** Start a read-only, registered HTML entry in the isolated preview host. */
  openPreview?(input: PreviewOpenInput, expectedRepoRoot: string): Promise<PreviewSession>;
  /** Revalidate the exact source binding captured when this preview opened. */
  previewStatus?(sessionId: string, expectedRepoRoot: string): Promise<PreviewStatus>;
  /** Stop serving one preview capability. Repeating the close is safe. */
  closePreview?(sessionId: string, expectedRepoRoot: string): Promise<PreviewCloseReceipt>;

  subscribe(listener: (change: Change) => void): Unsubscribe;

  /** Full history so far, then live tail. Completes when the Run ends. */
  runStream(runId: string): AsyncIterable<TimelineEvent>;
  /** Timeline of a Task = events of all its Runs, merged in time order. */
  taskTimeline(taskId: string): Promise<readonly (TimelineEvent & { runId: string })[]>;

  // ── project bootstrap ────────────────────────────────────────────────
  /** Native folder picker when the platform has one; `null` when cancelled. Absent in the browser dev build. */
  pickDirectory?(): Promise<string | null>;
  /** Desktop-only explicit selection; the Host validates and bounds archive contents on import. */
  pickSkillArchive?(): Promise<string | null>;
  /** Desktop-only explicit picker; bytes are bounded before they cross into the renderer. */
  pickPdfMaterial?(): Promise<PickedPdfMaterial | null>;
  openProject(repoRoot: string, options?: ProjectTemplateOptions): Promise<Project>;
  /**
   * Ask an Agent (usually the coordinator) to read the repo and propose an
   * initial tree; lands in Inbox as a proposal within a few moments.
   */
  proposeTree(agentId: string, brief: string, options?: TurnOptions): Promise<void>;
  readOnboarding(expectedRepoRoot: string): Promise<OnboardingView>;
  saveOnboarding(input: SaveOnboardingInput, expectedRepoRoot: string): Promise<OnboardingView>;
  importOnboarding(
    input: ImportOnboardingInput,
    expectedRepoRoot: string,
  ): Promise<ImportOnboardingResult>;
  bootstrapOnboarding(
    input: BootstrapOnboardingInput,
    expectedRepoRoot: string,
  ): Promise<OnboardingView>;
  refreshOnboarding(expectedRepoRoot: string): Promise<OnboardingView>;
  acceptProposal(inboxItemId: string, proposal: TreeProposal): Promise<void>;

  updateProject(patch: ProjectPatch): Promise<Project>;
  projectTemplates?(): Promise<readonly ProjectTemplate[]>;
  projectConfiguration?(expectedRepoRoot: string): Promise<ProjectConfiguration>;
  saveProjectNavigation?(
    input: SaveProjectNavigationInput,
    expectedRepoRoot: string,
  ): Promise<ProjectConfiguration>;

  // ── tasks & areas ────────────────────────────────────────────────────
  createTask(input: TaskInput): Promise<Task>;
  /** Without `withContents` a task that has subtasks is refused; with it the subtasks go too. Refused while a Run is live on any of them. */
  deleteTask(id: string, options?: { readonly withContents?: boolean }): Promise<void>;
  /**
   * Deletes a channel/node. Without `withContents` it refuses a node that still has
   * children or is referenced. With it, the node and everything under it go
   * (sub-channels, tasks, their context registrations — files on disk stay) and
   * references to them from other work are dropped; refused while a Run is live inside.
   */
  deleteArea(id: string, options?: { readonly withContents?: boolean }): Promise<void>;
  updateTask(id: string, patch: TaskPatch, expectedRepoRoot?: string): Promise<Task>;
  saveArea(input: AreaInput, expectedRepoRoot?: string): Promise<Area>;
  saveAgent(input: AgentInput, expectedRepoRoot?: string): Promise<Agent>;
  /** Change some fields of one Agent, merged onto its current file (`mergeAgentPatch`). */
  updateAgent(id: string, patch: AgentPatch, expectedRepoRoot?: string): Promise<Agent>;
  /** Runs, outcomes, reviews and summable tokens of the Runs started in `range` (`summarizeUsage`). */
  usageSummary(range: UsageRange): Promise<UsageSummary>;
  agentActivitySnapshot(
    query: AgentActivityQuery,
    expectedRepoRoot: string,
  ): Promise<AgentActivitySnapshot>;
  agentActivityHistory(
    query: AgentActivityHistoryQuery,
    expectedRepoRoot: string,
  ): Promise<AgentActivityHistoryPage>;
  skillCatalog(input: SkillCatalogInput): Promise<SkillCatalog>;
  runtimeSkills?(
    input: import("./skills.js").RuntimeSkillsInput,
  ): Promise<import("./skills.js").RuntimeSkills>;
  /** Cross-project user Skill library (`~/.align/skills`). */
  skillLibrary?(): Promise<SkillLibrary>;
  /** Import and snapshot a local directory or git source into the library. */
  addSkill?(source: SkillAddInput): Promise<SkillAddResult>;
  /** Compute a reviewable update without changing the installed Skill. */
  previewSkillUpdate?(input: SkillUpdatePreviewInput): Promise<SkillUpdatePreview>;
  /** Apply only the exact revision the user reviewed. */
  applySkillUpdate?(input: ApplySkillUpdateInput): Promise<SkillApplyUpdateResult>;
  /** Restore an earlier immutable Skill revision from the library history. */
  rollbackSkill?(input: SkillRollbackInput): Promise<SkillRollbackResult>;
  /** Remove a library Skill; Hosts refuse while `boundAgentIds` is non-empty. */
  removeSkill?(input: SkillRemoveInput): Promise<SkillRemoveResult>;
  /** Read one bounded Skill-relative file from the user library. */
  skillFile?(input: SkillFileInput): Promise<SkillFile>;
  /**
   * Undo one write a coordinator's Run made to `.work/` (32 §8.2): every
   * file the recorded change touched goes back to what it held before, or is
   * deleted when it did not exist. Absent on a Host that keeps no history.
   * The name still says `Align` for the old `.align/` layout; renaming it
   * touches every layer that derives from `HOST_METHODS`.
   */
  revertAlignChange?(changeId: string): Promise<void>;

  // ── record tables (需求 / 缺陷) ───────────────────────────────────────
  /**
   * Create a table or change its title and columns. The six base columns
   * (`title status area assignee desc task`) are always kept; a removed
   * custom column loses its cells, a renamed key keeps them. Rows are
   * re-normalised against the new columns and written back.
   */
  saveTable(input: TableInput): Promise<Table>;
  /** Create or update a row. New ids are `R-<n>` (requirements), `B-<n>` (bugs), else `<TABLEID>-<n>`. */
  saveRow(tableId: string, row: RowInput): Promise<TableRow>;
  deleteRow(tableId: string, rowId: string): Promise<void>;
  /**
   * Turn a work record into a Task under that record. Its description becomes
   * `goal`; acceptance is copied only when the record defines criteria. The
   * record's task relation points to the created Task; if already linked,
   * return that existing Task.
   */
  rowToTask(tableId: string, rowId: string): Promise<Task>;

  // ── annotations (批注) ───────────────────────────────────────────────
  saveAnnotation(input: AnnotationInput, expectedRepoRoot?: string): Promise<Annotation>;
  deleteAnnotation(id: string, expectedRepoRoot?: string): Promise<void>;

  // ── canvases (自由画布) ──────────────────────────────────────────────
  /**
   * Create an empty Excalidraw canvas under `.work/canvas/` and register it
   * as a `kind: canvas` context resource owned by `owner` (default: the
   * project). The result is the registered resource; `readFile`/`writeFile`
   * on its path carry the drawing. Absent on a Host without workflow files.
   */
  createCanvas?(input: { title: string; owner?: string }): Promise<ContextResource>;
  /** Rename a canvas registration; the drawing file keeps its path. */
  renameCanvas?(id: string, title: string): Promise<ContextResource>;
  /** Delete a canvas: the registration and its drawing file. Other context files are never touched. */
  deleteCanvas?(id: string): Promise<void>;
  /** Drop a context registration (any kind); the file on disk stays. */
  unregisterContext?(id: string): Promise<void>;
  /** Register an existing repository file as context (a draft unless `status` says adopted). */
  registerContext?(
    input: { path: string; title: string; kind?: string; owner?: string; status?: string },
    expectedRepoRoot?: string,
  ): Promise<ContextResource>;
  /** Repository-relative paths of the files a person may register: tracked and unignored, capped. */
  repoFilePaths?(expectedRepoRoot: string): Promise<readonly string[]>;

  // ── notes and the project canvas ─────────────────────────────────────
  /** Project-owned space, notes and formal decision Markdown; missing files return null. */
  readProjectContent?(path: string, expectedRepoRoot: string): Promise<string | null>;
  /** Compare with the last read before writing; null creates an absent file. */
  writeProjectContent?(
    path: string,
    content: string,
    expectedRepoRoot: string,
    expectedContent: string | null,
  ): Promise<void>;
  /** The first call in a project also writes the one starter note, once; deleting it does not bring it back. */
  listProjectNotes?(expectedRepoRoot: string): Promise<readonly ProjectNote[]>;
  /** A new empty hand-drawn canvas note (`kind: "canvas"`); its scene is read and written through `readFile`/`writeFile`. */
  createProjectCanvas?(title: string, expectedRepoRoot: string): Promise<ProjectNote>;
  /** Make `title` the note's first heading; the rest of the body is untouched. */
  renameProjectNote?(id: string, title: string, expectedRepoRoot: string): Promise<ProjectNote>;
  /** The current body is captured as an immutable content version first, so it can be restored. */
  deleteProjectNote?(id: string, expectedRepoRoot: string): Promise<void>;
  /** Import untrusted external text into one canonical, immediately versioned note. */
  importProjectMaterial?(
    input: ProjectMaterialImportInput,
    expectedRepoRoot: string,
  ): Promise<ImportedProjectMaterial>;
  /** Content-addressed PNG/JPEG/GIF/WebP in `.work/assets/`, verified again on read. */
  addProjectImage?(input: { dataUrl: string }, expectedRepoRoot: string): Promise<ProjectImage>;
  readProjectImage?(path: string, expectedRepoRoot: string): Promise<string>;
  /** A file a Run's timeline shows (`file` event), as a data URL. */
  readRunFile?(runId: string, path: string): Promise<string>;
  listConversations?(expectedRepoRoot: string): Promise<readonly ConversationView[]>;
  saveConversation?(
    input: ConversationInput,
    expectedRevision: string | null,
    expectedRepoRoot: string,
  ): Promise<ConversationView>;
  /** Hide or restore a conversation. Refused while one of its Runs is live; records are never deleted. */
  archiveConversation?(
    id: string,
    archived: boolean,
    expectedRepoRoot: string,
  ): Promise<ConversationView>;
  sendConversation?(input: ConversationSendInput, expectedRepoRoot: string): Promise<Run>;
  conversationTimeline?(
    id: string,
    expectedRepoRoot: string,
  ): Promise<readonly (TimelineEvent & { runId: string })[]>;
  conversationTurnInput?(runId: string, expectedRepoRoot: string): Promise<ConversationTurnInput>;
  publishConversationResult?(
    input: PublishConversationResultInput,
    expectedRepoRoot: string,
  ): Promise<ConversationResultView>;
  listConversationResults?(
    conversationId: string | null,
    expectedRepoRoot: string,
  ): Promise<readonly ConversationResultView[]>;
  /** Resolve current content or an immutable captured version in the same project. */
  readContentVersion?(
    ref: ContentRef,
    expectedRepoRoot: string,
    revision?: string,
  ): Promise<ContentVersion>;
  captureContentVersion?(
    ref: ContentRef,
    revision: string,
    expectedRepoRoot: string,
  ): Promise<ContentVersion>;
  /** All verified immutable captures for this content identity, independent of current content. */
  listContentVersions?(
    ref: ContentRef,
    expectedRepoRoot: string,
  ): Promise<readonly ContentVersion[]>;
  workMaterials?(workId: string, expectedRepoRoot: string): Promise<WorkMaterials>;
  /** Read current evidence again; event notifications are only wake-ups for this snapshot. */
  supervisionSnapshot?(workId: string, expectedRepoRoot: string): Promise<SupervisionReadback>;
  adoptContentVersion?(
    input: AdoptContentInput,
    expectedRepoRoot: string,
  ): Promise<ContentAdoption>;

  // ── execution ────────────────────────────────────────────────────────
  /**
   * Start one Run for the explicit target or effective Task/Area assignment.
   * Local people cannot execute. Missing ownership does not select the project coordinator.
   * `options` override model / effort for this Run only; expectedRepoRoot fences project switches.
   */
  dispatch(
    taskId: string,
    target?: ExecutionAssignee,
    options?: TurnOptions,
    expectedRepoRoot?: string,
  ): Promise<Run>;
  stopRun(runId: string): Promise<void>;
  /**
   * Continue an `interrupted` Run (32 §11.4): a new Run on the same task,
   * Agent, workspace and provider session; the old Run stays `interrupted`.
   */
  resumeRun?(runId: string): Promise<Run>;
  /**
   * Talk to the Agent inside its current Run, or start a chat Run if it is
   * idle. A chat Run has `taskId` `""` (unless one is given), no Workspace,
   * runs read-only in the repo root and ends with `done` after each reply;
   * continue it with `{ runId }`. `options` override model / effort for the
   * turn this message starts (on a live Run: the follow-up turn after the
   * current one) and are recorded on that Run.
   */
  say(target: SayTarget, text: string, options?: TurnOptions): Promise<Run>;
  /**
   * Answer an Inbox item. For a `question` the text goes back verbatim to the
   * Agent's waiting `task_ask` call (free text is fine; `options` are only
   * suggestions).
   */
  resolveInbox(itemId: string, answer: string): Promise<void>;

  // ── 共同理解 (36 §3.3, §6) ───────────────────────────────────────────
  /** The project's (areaId null) or an Area's understanding; empty sections when nothing was written. */
  understanding?(areaId: string | null): Promise<Understanding>;
  /**
   * Rewrite one section. `source` says who: a person's edit is what the
   * supervisor must re-align to; the supervisor's edit is what the person sees.
   */
  updateUnderstanding?(
    areaId: string | null,
    section: UnderstandingSection,
    text: string,
    source: "human" | "agent",
  ): Promise<Understanding>;

  // ── review ───────────────────────────────────────────────────────────
  merge(runId: string, expectedRepoRoot?: string): Promise<Review>;
  recheckReview?(runId: string, expectedRepoRoot: string): Promise<Review>;
  reject(runId: string, reason: string): Promise<Review>;

  // ── files ────────────────────────────────────────────────────────────
  listFiles(): Promise<readonly FileEntry[]>;
  /**
   * Whether the repository itself (not the registered context) already holds
   * work; onboarding offers a codebase read for "existing" and a first request
   * for "new". Absent where there is no repository to look at.
   */
  repoKind?(): Promise<RepoKind>;
  /**
   * The local CLIs that kept conversations in this repository, one entry per CLI
   * that has any (read-only; no CLI is started). Onboarding offers each as a
   * material the coordinator may read.
   */
  repoConversations?(): Promise<readonly RepoConversations[]>;
  /** Reject stale file requests after the window switches projects. */
  readFile(path: string, expectedRepoRoot?: string): Promise<string>;
  /** Optional expectedContent is checked under the registered-file write lock. */
  writeFile(
    path: string,
    content: string,
    expectedRepoRoot?: string,
    expectedContent?: string,
  ): Promise<void>;
  /** Commits that touched `path`, newest first (follows renames). Absent where there is no history source. */
  fileHistory?(path: string, expectedRepoRoot?: string): Promise<readonly FileHistoryEntry[]>;
  /**
   * `path` as `ref` holds it — `HEAD` for the last commit, or a hash from
   * `fileHistory`. A path the ref does not know answers with the empty string,
   * which reads as "this file did not exist yet". Absent where there is no
   * history source.
   */
  readFileAt?(path: string, ref: string, expectedRepoRoot?: string): Promise<string>;
  /** Read-only repository history; absent when this Host has no Git history source. */
  gitBranches?(): Promise<readonly GitBranch[]>;
  /** Topological history of a full head hash, or all refs when omitted; limit is 1–300. */
  gitCommits?(limit?: number, head?: string): Promise<readonly GitCommit[]>;
  /** Requires a complete object hash from gitCommits; never accepts Git options or revision expressions. */
  gitCommitChanges?(hash: string): Promise<readonly GitCommitChange[]>;
  openInTerminal(runId: string): Promise<void>;

  // ── projects & workspaces (32 §9) ────────────────────────────────────
  /** Repositories opened before, newest first, at most ten. Absent where the Host keeps no state. */
  recentProjects?(): Promise<readonly RecentProject[]>;
  /**
   * Takes a repository off the recent list; nothing on disk changes. Forgetting the
   * open project closes it, so the window returns to the open-a-project screen.
   * Resolves to the remaining list.
   */
  forgetProject?(repoRoot: string): Promise<readonly RecentProject[]>;
  /**
   * Repositories the person used a local CLI in recently, read from those CLIs' own
   * conversation history (read-only), newest first, at most `limit` (default 5).
   * Repositories already in the recent list are left out. Absent where the Host reads no history.
   */
  suggestedRepositories?(limit?: number): Promise<readonly SuggestedRepository[]>;
  /** The person's front-desk choice (new project leads start from it too); null until chosen. */
  frontDesk?(): Promise<FrontDeskConfig | null>;
  /**
   * Where the front desk's own conversation lives: pass `root` as the expected root of the
   * conversation calls (`listConversations`, `sendConversation`, …) to talk to the front desk
   * from any window, without leaving the open project. Null until a front desk is chosen.
   */
  frontDeskConversation?(): Promise<{ readonly root: string; readonly agent: Agent } | null>;
  /**
   * A listed project's channels (its top-level work areas), read without opening it: the
   * sidebar shows several projects expanded at once. Empty for a repository without `.work`.
   */
  projectChannels?(repoRoot: string): Promise<readonly ProjectChannel[]>;
  /** Saves the front-desk choice for this person; it is not written into any repository. */
  saveFrontDesk?(config: FrontDeskConfig): Promise<FrontDeskConfig>;
  /** `git clone url into`; resolves to the repository root the clone landed in. */
  cloneRepository?(url: string, into: string): Promise<string>;
  /** `git init` a directory that is not a repository yet, so it can be opened. */
  initRepository?(dir: string): Promise<void>;
  /** What the worktrees and Run directories of the open project cost on disk. */
  workspaceUsage?(expectedRepoRoot?: string): Promise<WorkspaceUsage>;
  /** Removes verified completed checkouts; work records and Run history remain intact. */
  cleanWorkspaces?(expectedRepoRoot?: string): Promise<WorkspaceCleanupResult>;
  /** Reconstruct a missing managed checkout from the branch commit the user inspected. */
  restoreWorkspace?(
    workspaceId: string,
    expectedCommit: string,
    expectedRepoRoot: string,
  ): Promise<Workspace>;
  /** `git remote get-url origin`, or `null` when the repository has no origin. */
  remoteUrl?(): Promise<string | null>;
  /**
   * Opens a second desktop window on `repoRoot`. Absent outside Electron. The
   * Host serves one project at a time, so a different root switches the
   * project for every window; multi-project Hosts are still ahead (32 §9).
   */
  openProjectWindow?(repoRoot: string): Promise<void>;

  // ── runtimes (32 §5.3) ───────────────────────────────────────────────
  /**
   * Every runtime in the catalog with its last probe result. Cached: nothing
   * is executed here; a runtime never probed in this Host says `unprobed`.
   */
  runtimes(): Promise<readonly RuntimeInfo[]>;
  /**
   * Really run the probes (all of them, or the given ids), update the cache and
   * emit `Change{collection:"runtimes"}`. Slow: each probe executes the CLI.
   */
  probeRuntimes(ids?: readonly string[]): Promise<readonly RuntimeInfo[]>;
  /**
   * The user's own path for the CLI behind a runtime (`ALIGN_<KEY>_BIN`);
   * `null` clears it. Takes effect for the next probe and the next session.
   */
  setRuntimeBinary(id: string, path: string | null): Promise<void>;
  /**
   * Environment variables for the CLI behind a runtime (`RuntimeInfo.env`),
   * replacing what was set before; `null` or `{}` clears them. Like the
   * binary, they take effect for the next probe and the next session. Absent
   * on a Host (or bridge) that cannot set them.
   */
  setRuntimeEnv?(id: string, env: Record<string, string> | null): Promise<void>;

  // ── channel pins & personal apps / memories ──────────────────────────
  channelPins?(channelId?: string, expectedRepoRoot?: string): Promise<readonly ChannelPin[]>;
  saveChannelPin?(input: ChannelPinInput, expectedRepoRoot?: string): Promise<ChannelPin>;
  removeChannelPin?(pinId: string, expectedRepoRoot?: string): Promise<void>;
  personalApps?(projectId?: string): Promise<readonly PersonalAppView[]>;
  savePersonalApp?(input: SavePersonalAppInput): Promise<PersonalAppView>;
  importDshPlugin?(sourceDir: string): Promise<ImportDshPluginResult>;
  removePersonalApp?(appId: string): Promise<void>;
  setPersonalAppChannels?(
    appId: string,
    projectId: string,
    channelIds: readonly string[],
  ): Promise<AppChannelBinding>;
  pluginApiCatalog?(): Promise<PluginRuntimeApiCatalog>;
  /**
   * One `window.alignApp` call from a mounted app. The Host checks the app's
   * manifest permissions and answers storage (`storage.json`), work reads and
   * task creation in the open project, and network fetches; a refusal is an
   * `ok: false` response, never a thrown error.
   */
  personalAppRequest?(
    appId: string,
    request: PersonalAppBridgeRequest,
    context?: PersonalAppBridgeContext,
  ): Promise<PersonalAppBridgeResponse>;
  globalMemories?(projectId?: string): Promise<readonly GlobalMemoryItem[]>;
  saveGlobalMemory?(input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem>;
  removeGlobalMemory?(memoryId: string): Promise<void>;
  /**
   * The first time memories are opened, write one example card (`STARTER_MEMORY_ID`) — once per
   * person: the visit is recorded, so deleting the card does not bring it back, and a person who
   * already has memories gets none. Resolves to the card written, or null when nothing was.
   */
  seedStarterMemory?(input: {
    readonly title: string;
    readonly body: string;
  }): Promise<GlobalMemoryItem | null>;

  // ── lightweight tree blackboard (zero external daemon) ───────────────
  boardEntries?(query?: BoardReadQuery): Promise<BoardReadResult>;
  postBoardEntry?(input: BoardPostInput): Promise<BoardEntry>;
  boardClaims?(channelId?: string): Promise<readonly BoardClaim[]>;
  claimBoardPaths?(input: BoardClaimInput): Promise<BoardClaim>;
  releaseBoardClaim?(runId: string): Promise<void>;
}
