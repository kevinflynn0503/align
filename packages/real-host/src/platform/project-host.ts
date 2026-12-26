import { homedir } from "node:os";
import { resolveAgentEnvironment } from "../runtime/agent-environment.js";
import { areaChain } from "@align/contracts";
import type { ExecutionAssignee, ProjectPerson, ProjectPersonUpdateInput } from "@align/contracts";
import { boardTaskChanges, resolvePlanning, sameAssignee } from "@align/contracts";
import { ProjectPeople } from "../work/people.js";
import { NativeSkills } from "../coordination/skill/native.js";
import { withWorkWrite } from "../work/files/write-queue.js";
import { AgentActivityCore } from "../work/agent-activity.js";
import { OnboardingCore } from "../work/onboarding.js";
import { readNativeTurnReceipt } from "../work/native-turn-receipt.js";
import type {
  SaveOnboardingInput,
  ImportOnboardingInput,
  BootstrapOnboardingInput,
  OnboardingAcceptanceInput,
} from "@align/contracts";
import type { AgentActivityQuery, AgentActivityHistoryQuery } from "@align/contracts";
import { McpRegistry } from "../coordination/mcp/registry.js";
import { importChunk } from "../work/lazy-chunk.js";
import { checkMcp, checkMcpSpec } from "../coordination/mcp/probe.js";
import { resolveAgentMcp, validateAgentMcp } from "../coordination/mcp/configuration.js";
import type { McpServerInput, McpTarget, AgentMcpConfig } from "@align/contracts";
import { scanSkills, selectedSkillDirs } from "../coordination/skill/catalog.js";
import { readBuiltinSkillFile } from "../coordination/skill/builtins.js";
import {
  SkillLibrary as UserSkillLibrary,
  type SkillLibraryItem as StoredSkillItem,
  type SkillLibrarySource as StoredSkillSource,
} from "../coordination/skill/library.js";
import type {
  ApplySkillUpdateInput,
  SkillAddInput,
  SkillAddResult,
  SkillApplyUpdateResult,
  SkillCatalogInput,
  SkillFile,
  SkillFileInput,
  SkillLibrary as SkillLibraryView,
  SkillLibraryEntry,
  SkillLibrarySource,
  SkillRemoveInput,
  SkillRemoveResult,
  SkillRollbackInput,
  SkillRollbackResult,
  SkillUpdatePreview,
  SkillUpdatePreviewInput,
} from "@align/contracts";
import type { ProjectTemplateOptions } from "@align/contracts";
import type { PublishConversationResultInput } from "@align/contracts";
import { ConversationResults } from "../work/conversation-results.js";
import { existsSync } from "node:fs";
import type {
  Agent,
  AgentInput,
  AgentPatch,
  UsageRange,
  UsageSummary,
  Annotation,
  AnnotationInput,
  Area,
  AreaInput,
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardPostInput,
  BoardReadQuery,
  BoardReadResult,
  ChannelPin,
  ChannelPinInput,
  Change,
  Collection,
  ContextHealthReport,
  ContextResource,
  FileEntry,
  RepoKind,
  RepoConversations,
  FileHistoryEntry,
  GitBranch,
  GitCommit,
  GitCommitChange,
  GlobalMemoryItem,
  InboxItem,
  Language,
  PluginRuntimeApiCatalog,
  Project,
  ProjectPatch,
  Review,
  RowInput,
  Run,
  RuntimeInfo,
  SaveGlobalMemoryInput,
  SayTarget,
  TimelineEvent,
  Table,
  TableInput,
  TableRow,
  Task,
  TaskInput,
  TaskPatch,
  TreeProposal,
  TurnOptions,
  Workspace,
  WorkspaceUsage,
  Understanding,
  UnderstandingSection,
  PreviewCloseReceipt,
  PreviewOpenInput,
  PreviewSession,
  PreviewStatus,
  SupervisionReadback,
  ProjectMaterialImportInput,
  ImportedProjectMaterial,
  ProjectConfiguration,
  SaveProjectNavigationInput,
  ProjectNote,
} from "@align/contracts";
import {
  assertTaskDependencies,
  effectiveAssignment,
  hostText,
  canvasNotePath,
  isCanvasNotePath,
  isProjectContentPath,
  mergeAgentPatch,
  retitleProjectNote,
  summarizeUsage,
} from "@align/contracts";
import { basename, join, relative, sep } from "node:path";
import { createHash } from "node:crypto";

import { AgentBridge } from "../coordination/agent-bridge.js";
import { listRepoFiles } from "../workspace/repo-kind.js";
import { migrateContextCanvases } from "../work/canvas-notes.js";
import { ProjectContentFiles } from "../work/project-content.js";
import { ContentVersions } from "../work/content-versions.js";
import { ProjectMaterialImporter, type MaterialNetwork } from "../work/material-import.js";
import { verifyAnnotationVersion } from "../work/document-annotations.js";
import { ConversationFiles } from "../work/conversations.js";
import { ConversationRunner } from "../coordination/engine/conversations.js";
import type { ConversationInput, ConversationSendInput } from "@align/contracts";
import type { ContentRef, AdoptContentInput } from "@align/contracts";
import { WorkflowFiles } from "../work/workflow.js";
import { askAssign, resolveInbox } from "../work/assign.js";
import { SupervisionLoop } from "../coordination/supervision/loop.js";
import { SupervisionSnapshots } from "../coordination/supervision/snapshot.js";
import { recordChange, revertChange } from "../work/changes.js";
import type { CoreDeps } from "../work/deps.js";
import * as files from "../workspace/files.js";
import { settleInterruptedTasks, syncTaskStatus } from "../work/run-sync.js";
import { canonicalRoot } from "../work/store/project-registry.js";
import * as registry from "../work/store/project-registry.js";
import { acceptProposal } from "../coordination/proposal.js";
import * as streams from "../work/streams.js";
import * as workspaces from "../workspace/workspaces.js";
import { Engine } from "../coordination/engine.js";
import { type CheckedCandidateInput } from "../coordination/engine/checked-candidate.js";
import { packagedResourcePath } from "../coordination/resources.js";
import { watchTree } from "../work/files/watcher.js";
import * as history from "../workspace/git-history.js";
import { collectInheritance } from "../workspace/inheritance/index.js";
import { historyDirs, repoConversations } from "../workspace/inheritance/history-sources.js";
import { probeRepoKind } from "../workspace/repo-kind.js";
import {
  isAncestor,
  isRepo,
  remoteUrl,
  revision as gitRevision,
  showFile,
} from "../workspace/git.js";
import { RunStore } from "../work/run-store.js";
import { readTimelineFile } from "../coordination/engine/turn-attachments.js";
import type { RuntimeRegistry } from "../runtime/index.js";
import { sampleGroupIdentity } from "../runtime/process-group.js";
import type { HostCallbacks, PersonalAppCallbacks } from "../coordination/tools/registry.js";
import { appendDecision, decisionsFileFor } from "../coordination/tools/commands/decisions.js";
import { PreviewHost } from "../preview/index.js";
import { projectCallbacks } from "./project-callbacks.js";
import {
  previewReservationTarget,
  resolvePreviewSource,
  type PreviewSourceDeps,
} from "../preview/source.js";

/**
 * One open repository (docs/product/32 §4.4 rule 6). Everything a project
 * needs to be served — its `.work/` files, its RunStore, its Engine, its
 * agent bridge and its watcher — lives here, and a `HostCore` keeps one of
 * these per repository root. Sessions (`RealHost`) attach to it; the project
 * itself has no idea how many of them there are beyond the count that decides
 * when it may be closed again.
 */

export interface ProjectHostOptions {
  template?: ProjectTemplateOptions;
  /** False for the Host's own front-desk project: it never appears among the person's projects. */
  readonly listed?: boolean;
  /** Where runtime state lives, i.e. `~/.align`. */
  readonly stateDir: string;
  readonly mcpShimPath?: string | undefined;
  readonly cliEntryPath?: string | undefined;
  /** One instance per runtime for the whole Host (32 §5.2), owned by the core. */
  readonly runtimes: RuntimeRegistry;
  /** The core's latest CLI probe results, read only (the lead's roster, `align agent list`). */
  readonly runtimeStatus?: () => Promise<readonly RuntimeInfo[]>;
  /** Personal App Host API catalog for `app.inspect`. */
  readonly pluginApiCatalog?: () => Promise<PluginRuntimeApiCatalog>;
  /** The user's personal apps, for the `app.*` commands; owned by the core. */
  readonly personalAppCallbacks?: PersonalAppCallbacks;
  /** Cross-project global memories (`~/.align/memories.yaml`). */
  readonly globalMemories?: (projectId?: string) => Promise<readonly GlobalMemoryItem[]>;
  readonly saveGlobalMemory?: (input: SaveGlobalMemoryInput) => Promise<GlobalMemoryItem>;
  /** Only registered/open project roots; never a filesystem search. */
  readonly knownSkillRoots?: () => Promise<readonly string[]>;
  /** Deterministic network seam for material-import tests; production uses pinned native HTTP/TLS. */
  readonly materialNetwork?: MaterialNetwork;
}

/**
 * What a write to the work tree may have moved: nodes are areas, tasks and
 * table rows at once, the root node names the project, and a node's
 * registered documents are what the Files screen lists.
 */
const TREE: readonly Collection[] = ["project", "areas", "tasks", "tables", "files"];

/** Which collections a `.work/` file feeds; the watcher is a wake-up, the reader rereads (32 §9). */
function collectionsOf(workRelativePath: string): readonly Collection[] {
  const path = workRelativePath.split(sep).join("/");
  if (path === "agents.yaml") return ["agents"];
  if (path === "people.yaml") return ["people"];
  if (path === "annotations.yaml") return ["annotations"];
  if (path === "pins.yaml") return ["channelPins"];
  if (path.startsWith("understanding/")) return ["understanding"];
  if (["project.yaml", "nodes.yaml", "definition.yaml", "context.yaml"].includes(path)) return TREE;
  return ["files"];
}

function storedSource(source: SkillAddInput | SkillLibrarySource): StoredSkillSource {
  const { kind, ...fields } = source;
  return { type: kind, ...fields };
}
function contractSource(source: StoredSkillSource): SkillLibrarySource {
  const {
    type,
    files: _files,
    inventoryId: _inventory,
    itemId: _item,
    expectedRepoRoot: _project,
    name: _name,
    ...fields
  } = source;
  return { kind: type, ...fields } as SkillLibrarySource;
}

function libraryEntry(
  item: StoredSkillItem,
  agents: readonly (Agent & { skillProjectRoot?: string })[],
): SkillLibraryEntry {
  const boundAgentIds = agents
    .filter((agent) =>
      (agent.skills ?? []).some(
        (skill) =>
          skill === item.name ||
          skill === item.path ||
          skill === `lib:${item.name}` ||
          skill.startsWith(`lib:${item.name}@`),
      ),
    )
    .map((agent) => agent.id);
  return {
    name: item.name,
    description: item.description,
    path: item.path,
    lock: {
      name: item.name,
      source: contractSource(item.source),
      ...(item.ref ? { ref: item.ref } : {}),
      sha: item.sha,
      ...(item.revision ? { revision: item.revision } : {}),
      ...(item.sourceCommit ? { sourceCommit: item.sourceCommit } : {}),
      ...(item.modifiedFromRevision ? { modifiedFromRevision: item.modifiedFromRevision } : {}),
      contentHash: item.contentHash,
      addedAt: item.addedAt,
      updatedAt: item.updatedAt,
      ...(item.warnings ? { warnings: item.warnings } : {}),
    },
    files: item.files,
    ...(item.history?.length
      ? {
          history: item.history.map((revision) => ({
            sha: revision.sha,
            ...(revision.revision ? { revision: revision.revision } : {}),
            ...(revision.sourceCommit ? { sourceCommit: revision.sourceCommit } : {}),
            ...(revision.modifiedFromRevision
              ? { modifiedFromRevision: revision.modifiedFromRevision }
              : {}),
            contentHash: revision.contentHash,
            source: contractSource(revision.source),
            at: revision.at,
            ...(revision.name ? { name: revision.name } : {}),
            ...(revision.description ? { description: revision.description } : {}),
            ...(revision.files ? { files: revision.files } : {}),
          })),
        }
      : {}),
    boundAgentIds,
    bindings: agents.flatMap((agent) =>
      (agent.skills ?? [])
        .filter(
          (reference) =>
            reference === `lib:${item.name}` || reference.startsWith(`lib:${item.name}@`),
        )
        .map((reference) => ({
          repoRoot: agent.skillProjectRoot ?? "",
          agentId: agent.id,
          agentName: agent.name,
          reference,
        })),
    ),
    status: item.files.length > 0 ? "ready" : "missing",
    ...(item.files.length === 0 ? { reason: "Skill directory is missing or invalid" } : {}),
  };
}

export class ProjectHost {
  readonly repoRoot: string;
  readonly #files: WorkflowFiles;
  readonly #people: ProjectPeople;
  readonly #content: ProjectContentFiles;
  readonly #versions: ContentVersions;
  readonly #materials: ProjectMaterialImporter;
  readonly #conversations: ConversationFiles;
  readonly #conversationRunner: ConversationRunner;
  readonly #results: ConversationResults;
  readonly #previews: PreviewHost;
  readonly #snapshots: SupervisionSnapshots;
  readonly #store: RunStore;
  readonly #skillLibrary: UserSkillLibrary;
  readonly #nativeSkills: NativeSkills;
  readonly #options: ProjectHostOptions;
  readonly #listeners = new Set<(change: Change) => void>();
  #project: Project;
  #engine!: Engine;
  #supervision: SupervisionLoop | null = null;
  #bridge!: AgentBridge;
  #watcher: { close(): void } | null = null;
  #closed = false;
  #sessions = 0;
  #onboardingCore: OnboardingCore | null = null;
  #proposalWrite: Promise<unknown> = Promise.resolve();
  readonly #acceptedOnboarding = new Map<
    string,
    OnboardingAcceptanceInput & { acceptedAt: string }
  >();

  private constructor(
    repoRoot: string,
    work: WorkflowFiles,
    store: RunStore,
    project: Project,
    options: ProjectHostOptions,
  ) {
    this.repoRoot = repoRoot;
    this.#files = work;
    this.#people = new ProjectPeople(repoRoot, () => work.readAgents());
    this.#content = new ProjectContentFiles(repoRoot);
    this.#versions = new ContentVersions(repoRoot, work, this.#content);
    this.#materials = new ProjectMaterialImporter(
      this.#content,
      this.#versions,
      options.materialNetwork,
    );
    this.#nativeSkills = new NativeSkills(repoRoot, options.runtimes.driver);
    this.#skillLibrary = new UserSkillLibrary(options.stateDir, (source) =>
      this.#nativeSkills.capture(source),
    );
    this.#conversations = new ConversationFiles(this.#content, work);
    const acceptsImages = (agent: Agent) => {
      const runtime = options.runtimes.runtimeFor(agent);
      return runtime.supportsImages === true;
    };
    this.#conversationRunner = new ConversationRunner(
      store.dir,
      this.#conversations,
      this.#versions,
      {
        agents: () => this.agents(),
        runs: () => [...store.runs.values()],
        acceptsImages,
        start: (...args) => this.#engine.startConversation(...args),
      },
    );
    this.#results = new ConversationResults(
      repoRoot,
      store.dir,
      this.#content,
      this.#versions,
      async (input) => {
        const run = store.runs.get(input.runId);
        if (!run || run.conversationId !== input.conversationId)
          throw new Error("Result Run is unavailable in this conversation");
        return {
          run,
          input: await this.#conversationRunner.read(run),
          events: store.history(run.id),
        };
      },
    );
    this.#previews = new PreviewHost({ processes: store });
    this.#store = store;
    this.#project = project;
    this.#options = options;
    this.#snapshots = new SupervisionSnapshots(store.dir, {
      project: () => work.readProject(),
      tasks: () => work.readTasks(),
      runs: () => [...store.runs.values()],
      workspaces: () => [...store.workspaces.values()],
      inbox: () => [...store.inbox.values()],
      reviews: () => [...store.reviews.values()],
      history: (runId) => store.history(runId),
      conversations: () => this.#conversations.list(),
      conversationInputs: async (conversationIds) => {
        const inputs = await Promise.all(
          [...store.runs.values()]
            .filter((run) => run.conversationId && conversationIds.has(run.conversationId))
            .map((run) => this.#conversationRunner.read(run).catch(() => null)),
        );
        return inputs.filter((input) => input !== null);
      },
      results: () => this.#results.list(null),
      materials: (workId) => work.workMaterials(workId),
      materialVersions: async (materials) => {
        const versions = await Promise.all(
          materials.refs.map((ref) => this.#versions.read(ref).catch(() => null)),
        );
        return versions.filter((version) => version !== null);
      },
      executionInput: (runId) => this.#engine.readExecutionInputReceipt(runId),
      targetRevision: (branch) =>
        gitRevision(this.repoRoot, `refs/heads/${branch}`).catch(() => null),
      targetContains: (ancestor, descendant) =>
        isAncestor(this.repoRoot, ancestor, descendant).catch(() => null),
      quietAfterMs: envMs("ALIGN_SUPERVISE_SILENT_MS", 10 * 60_000),
    });
  }

  /** Opens `.work/`, writing the default one into a repository that has none yet. */
  static async open(repoRoot: string, options: ProjectHostOptions): Promise<ProjectHost> {
    const root = canonicalRoot(repoRoot);
    if (!(await isRepo(root))) throw new Error(hostText(undefined).errors.notGitRepo);
    const work = await WorkflowFiles.init(root, options.template);
    const project = await work.readProject();
    // Hand-drawn canvases live with the notes; earlier versions registered them as context.
    await migrateContextCanvases(work, new ProjectContentFiles(root), root).catch(() => undefined);
    await registry
      .registerProject(options.stateDir, root, project.name, undefined, options.listed !== false)
      .catch(() => undefined);
    const store = new RunStore(root, options.stateDir, { language: project.language });
    await store.load();
    // Agent processes outlive a Host crash; the previous generation's process
    // groups go first, before anything else can be dispatched (32 §4.5).
    await store.sweep(sampleGroupIdentity);
    const host = new ProjectHost(root, work, store, project, options);
    await host.#start();
    return host;
  }

  async #start(): Promise<void> {
    const store = this.#store;
    const work = this.#files;
    const patch = (id: string, change: { status: Task["status"] }) =>
      this.#setTaskStatus(id, change.status);
    store.subscribe((c) => this.#emit(c));
    store.subscribe((c) => {
      if (c.collection === "runs" && c.ids) syncTaskStatus(store, work, c.ids, patch);
    });
    this.#bridge = new AgentBridge(store, this.#callbacks(), {
      repoRoot: this.repoRoot,
      project: () => this.project(),
      stateDir: this.#options.stateDir,
      ...(this.#options.cliEntryPath ? { cliEntryPath: this.#options.cliEntryPath } : {}),
    });
    await this.#bridge.start();
    this.#engine = new Engine({
      context: {
        readContext: (paths) => work.readContext(paths),
        missing: (paths) => work.missing(paths),
        adoptedContext: (ids) => this.#versions.adoptedContext(ids),
      },
      store,
      bridge: this.#bridge,
      runtimes: this.#options.runtimes,
      shimPath: this.#options.mcpShimPath ?? defaultShimPath(),
      binDir: join(this.#options.stateDir, "bin"),
      skillLibraryDir: join(this.#options.stateDir, "skills"),
      project: () => this.#project,
      readProject: () => work.readProject(),
      managedPaths: () => work.gitManagedPaths(),
      areas: () => work.readAreas(),
      channelPins: (channelId) => work.readChannelPins(channelId),
      ...this.#options.personalAppCallbacks,
      ...(this.#options.globalMemories ? { globalMemories: this.#options.globalMemories } : {}),
      tasks: () => work.readTasks(),
      agents: () => this.agents(),
      ...(this.#options.runtimeStatus ? { runtimeStatus: this.#options.runtimeStatus } : {}),
      isPreviewLeased: (path) => this.#previews.isWorkspaceLeased(path),
      repoKind: () => this.repoKind(),
      inheritance: (planning) =>
        collectInheritance(this.repoRoot, planning, { language: this.#project.language }),
      setTaskStatus: (id, status) => this.#setTaskStatus(id, status),
      saveArea: (input) => this.saveArea(input),
      createTask: (input) => this.createTask(input),
    });
    await settleInterruptedTasks(store, work, patch);
    workspaces.pruneRuns(this.#scope);
    // The front desk watches every child Run's stop point (36 §4, §7).
    this.#supervision = new SupervisionLoop({
      store,
      supervisorId: () => this.#project.coordinatorId,
      agents: () => this.agents(),
      tasks: () => work.readTasks(),
      language: () => this.#project.language,
      wake: async (id, text) => {
        await this.#engine.wakeSupervisor(id, text, await this.agents());
      },
      snapshots: this.#snapshots,
      wakeDelivery: async (id, plan) => {
        const run = await this.#engine.wakeSupervisor(id, plan.payload, await this.agents(), {
          id: plan.deliveryId,
          snapshotRevision: plan.snapshotRevision,
        });
        return {
          deliveryId: plan.deliveryId,
          runId: run.id,
          messageId: run.id,
          wakeOutcome: "started",
        };
      },
      readDelivery: async (deliveryId) => {
        const run = await this.#engine.readSupervisionDelivery(deliveryId);
        return run
          ? {
              deliveryId,
              runId: run.id,
              messageId: run.id,
              wakeOutcome: "started",
            }
          : null;
      },
      silentAfterMs: envMs("ALIGN_SUPERVISE_SILENT_MS", 10 * 60_000),
      coalesceMs: envMs("ALIGN_SUPERVISE_COALESCE_MS", 3000),
    });
    if (process.env.ALIGN_SUPERVISE !== "0") this.#supervision.start();
    this.#watcher = this.#watchWork();
  }

  /**
   * Edits an Agent, a person or git makes to `.work/` outside the Host reach
   * the UI too (32 §9). The Host's own writes come back through here as well;
   * that costs a second refetch, never a wrong one, so no fence is kept.
   */
  #watchWork(): { close(): void } {
    const workDir = join(this.repoRoot, ".work");
    const pending = new Set<Collection>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const stop = watchTree(workDir, (path) => {
      // The temporary file of an atomic replace is not a document of the project.
      if (closed || /^\..*\.tmp$/.test(basename(path))) return;
      for (const collection of collectionsOf(relative(workDir, path))) pending.add(collection);
      clearTimeout(timer);
      timer = setTimeout(() => {
        const batch = [...pending];
        pending.clear();
        void this.refresh()
          .catch(() => undefined)
          .finally(() => {
            if (closed) return;
            this.#supervision?.projectChanged();
            for (const collection of batch) this.#emit({ collection });
          });
      }, 100);
    });
    return {
      close: () => {
        closed = true;
        clearTimeout(timer);
        stop();
      },
    };
  }

  /**
   * What the command registry may do to this project (32 §7.3). The mapping
   * itself lives in `projectCallbacks`, so there is one builder rather than a
   * second copy that can drift; this only supplies the two callbacks that need
   * `CoreDeps` instead of the public surface.
   */
  #callbacks(): HostCallbacks {
    return projectCallbacks(this, {
      askAssign: (taskId) => askAssign(this.#deps, taskId),
      recordChange: (request, work, note) => recordChange(this.#deps, request, work, note),
      // The engine is built after the bridge; a planning turn only exists once it is.
      submitProposal: async (runId, input) => this.#engine.submitProposal(runId, input),
      recordVerdict: (taskId, input) => this.#engine.recordVerdict(taskId, input),
      ...(this.#options.runtimeStatus ? { runtimes: this.#options.runtimeStatus } : {}),
      ...(this.#options.pluginApiCatalog
        ? { pluginApiCatalog: this.#options.pluginApiCatalog }
        : {}),
      ...(this.#options.globalMemories ? { globalMemories: this.#options.globalMemories } : {}),
      ...(this.#options.saveGlobalMemory
        ? { saveGlobalMemory: this.#options.saveGlobalMemory }
        : {}),
    });
  }

  // ── lifecycle ────────────────────────────────────────────────────────
  get info(): Project {
    return this.#project;
  }

  get language(): Language {
    return this.#project.language;
  }

  /** How many sessions are attached; zero is what makes the project idle. */
  get sessions(): number {
    return this.#sessions;
  }

  attach(): void {
    this.#sessions += 1;
  }

  detach(): void {
    if (this.#sessions > 0) this.#sessions -= 1;
  }

  /**
   * Rereads the project view; an edit somebody made to `.work/` while we were
   * not looking lands here. A closed project answers with its last view: the
   * repository may be gone by then, and nothing that still asks needs it fresh.
   */
  async refresh(): Promise<Project> {
    if (this.#closed) return this.#project;
    this.#project = await this.#files.readProject();
    if (this.#engine) await this.#engine.readAgents(() => this.#files.readAgents());
    return this.#project;
  }

  subscribe(listener: (change: Change) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(change: Change): void {
    for (const l of this.#listeners) l(change);
  }

  /** Runs that are executing or parked on a question; what keeps a project alive. */
  liveRuns(): readonly Run[] {
    return [...this.#store.runs.values()].filter((r) => this.#engine.isLive(r));
  }

  get admissionBusy(): boolean {
    return this.#engine.admissionBusy;
  }
  sealAdmission(): void {
    this.#engine.sealAdmission();
  }

  /**
   * Stops serving this repository: the bridge closes, every registered Agent
   * process group is asked to end (SIGTERM, then SIGKILL after `graceMs`) and
   * the database is closed.
   */
  async close(graceMs = 5000): Promise<void> {
    this.#closed = true;
    this.#watcher?.close();
    this.#watcher = null;
    await this.#previews.dispose();
    await this.#supervision?.stop();
    // The verdict first, the processes second (32 §4.5): whatever a session
    // reports while it is being closed must not overwrite `interrupted`.
    this.#store.interruptLive();
    const closingEngine = this.#engine.close().catch(() => undefined);
    try {
      await this.#bridge.stop();
    } finally {
      await closingEngine;
      await this.#store.sweep(sampleGroupIdentity, graceMs).catch(() => undefined);
      this.#store.close();
    }
  }

  get #text() {
    return hostText(this.#project.language);
  }

  get #deps(): CoreDeps {
    return {
      files: this.#files,
      store: this.#store,
      project: () => this.#project,
      text: () => this.#text,
      emit: (change) => this.#emit(change),
    };
  }

  get #scope(): workspaces.HostScope {
    return {
      repoRoot: this.repoRoot,
      tasks: () => this.#files.readTasks(),
      store: this.#store,
      isLive: (run) => this.#engine.isLive(run),
      isPreviewLeased: (path) => this.#previews.isWorkspaceLeased(path),
    };
  }

  /** One write to `.work/`: the project view is reread, then the collections it feeds are announced. */
  async #write<T>(action: () => Promise<T>, collections: readonly Collection[]): Promise<T> {
    const result = await action();
    try {
      await this.refresh();
    } catch (error) {
      // The write itself landed; a reread that fails because the project was
      // closed underneath it (a repository removed at teardown) changes nothing.
      if (!this.#closed) throw error;
    }
    for (const collection of collections) this.#emit({ collection });
    this.#supervision?.projectChanged();
    return result;
  }

  /** The Engine's word for where a Run left its task, written as the node's native state (see `workflow-nodes.ts`). */
  async #setTaskStatus(id: string, status: Task["status"]): Promise<void> {
    // A Run settling after `close()` has no project left to write into.
    if (this.#closed) return;
    await this.updateTask(id, { status });
  }

  // ── reads ────────────────────────────────────────────────────────────
  project = async (): Promise<Project | null> => this.refresh();
  areas = (): Promise<readonly Area[]> => this.#files.readAreas();
  tasks = (): Promise<readonly Task[]> => this.#files.readTasks();
  agents = (): Promise<readonly Agent[]> => this.#engine.readAgents(() => this.#files.readAgents());
  projectPeople = (root: string) => {
    this.#expectRepoRoot(root);
    return this.#people.people();
  };
  createProjectPerson = (input: Pick<ProjectPerson, "name" | "description">, root: string) => {
    this.#expectRepoRoot(root);
    return this.#write(() => this.#people.createPerson(input), ["people"]);
  };
  updateProjectPerson = (input: ProjectPersonUpdateInput, root: string) => {
    this.#expectRepoRoot(root);
    return this.#write(() => this.#people.updatePerson(input), ["people"]);
  };
  runs = async (): Promise<readonly Run[]> => [...this.#store.runs.values()];
  usageSummary = async (range: UsageRange): Promise<UsageSummary> =>
    summarizeUsage(this.#store.runs.values(), (id) => this.#store.history(id), range);
  agentActivitySnapshot = async (query: AgentActivityQuery, expectedRepoRoot: string) => {
    this.#expectRepoRoot(expectedRepoRoot);
    if (this.#closed) throw new Error("Project is closed");
    const result = await this.#activity().snapshot(query);
    this.#expectRepoRoot(expectedRepoRoot);
    if (this.#closed) throw new Error("Project is closed");
    return result;
  };
  agentActivityHistory = async (query: AgentActivityHistoryQuery, expectedRepoRoot: string) => {
    this.#expectRepoRoot(expectedRepoRoot);
    if (this.#closed) throw new Error("Project is closed");
    const result = await this.#activity().history(query);
    this.#expectRepoRoot(expectedRepoRoot);
    if (this.#closed) throw new Error("Project is closed");
    return result;
  };
  #activity(): AgentActivityCore {
    return new AgentActivityCore({
      repoRoot: this.repoRoot,
      agents: () => this.agents(),
      tasks: () => this.tasks(),
      runs: () => [...this.#store.runs.values()],
    });
  }
  workspaces = async (): Promise<readonly Workspace[]> => [...this.#store.workspaces.values()];
  inbox = async (): Promise<readonly InboxItem[]> => [...this.#store.inbox.values()];
  reviews = async (): Promise<readonly Review[]> => [...this.#store.reviews.values()];
  tables = (): Promise<readonly Table[]> => this.#files.readTables();
  annotations = (expectedRepoRoot?: string): Promise<readonly Annotation[]> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return this.#files.readAnnotations();
  };
  channelPins = (channelId?: string, expectedRepoRoot?: string): Promise<readonly ChannelPin[]> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return this.#files.readChannelPins(channelId);
  };

  runStream = (runId: string): AsyncIterable<TimelineEvent> =>
    streams.runStream(this.#store, (run) => this.#engine.isLive(run), runId);

  taskTimeline = (taskId: string): Promise<readonly (TimelineEvent & { runId: string })[]> =>
    streams.taskTimeline(this.#store, taskId);

  supervisionSnapshot = (workId: string, root: string): Promise<SupervisionReadback> => {
    this.#contentFor(root);
    return this.#snapshots.inspect(workId);
  };

  // ── bootstrap ────────────────────────────────────────────────────────
  async proposeTree(agentId: string, brief: string, options?: TurnOptions): Promise<void> {
    const agent = (await this.agents()).find((a) => a.id === agentId);
    if (!agent) throw new Error(this.#text.errors.unknownAgent(agentId));
    // The proposal comes back through `plan.propose`, which only the coordinator may call.
    if (this.#project.coordinatorId !== agentId)
      throw new Error(
        this.#project.language === "en"
          ? "Only the coordinator can propose the project structure."
          : "只有总负责能提议项目结构。",
      );
    await this.#engine.proposeTree(agent, brief, options);
  }

  acceptProposal = (inboxItemId: string, proposal: TreeProposal): Promise<void> => {
    const operation = this.#proposalWrite
      .catch(() => {})
      .then(async () => {
        if (this.#closed) throw new Error("Project is closed");
        const candidate = this.#store.inbox.get(inboxItemId);
        const request = (await this.#onboarding().read()).state?.requests.find(
          (entry) => entry.runId === candidate?.runId,
        );
        const receipt = await acceptProposal(
          this.#deps,
          inboxItemId,
          proposal,
          async (receipt) => {
            const evidence = { ...receipt, inboxItemId, acceptedAt: new Date().toISOString() };
            this.#acceptedOnboarding.set(inboxItemId, evidence);
            try {
              await this.#onboarding().recordAccepted(evidence);
            } finally {
              this.#acceptedOnboarding.delete(inboxItemId);
            }
          },
          request?.intent,
        );
        if (resolvePlanning(this.#project).autoDispatch) await this.#autoDispatch(receipt.taskIds);
      });
    this.#proposalWrite = operation;
    return operation;
  };

  /**
   * `planning.autoDispatch`: start the accepted tasks that can start now, that is,
   * those with no open prerequisite and an Agent to run them. A task that cannot
   * start is left as a to-do; nothing here asks anybody to pick an owner.
   */
  async #autoDispatch(taskIds: readonly string[]): Promise<void> {
    const [tasks, areas, roster] = await Promise.all([this.tasks(), this.areas(), this.agents()]);
    for (const id of taskIds) {
      const task = tasks.find((t) => t.id === id);
      const owner = task ? effectiveAssignment(task, areas, roster) : null;
      if (!task || task.dependsOn?.length || owner?.kind !== "agent") continue;
      await this.#dispatch(id, undefined).catch(() => undefined);
    }
  }

  async #onboardingCall<T>(root: string, action: (core: OnboardingCore) => Promise<T>): Promise<T> {
    this.#expectRepoRoot(root);
    if (this.#closed) throw new Error("Project is closed");
    const result = await action(this.#onboarding());
    this.#expectRepoRoot(root);
    if (this.#closed) throw new Error("Project is closed");
    return result;
  }
  readOnboarding = (root: string) => this.#onboardingCall(root, (core) => core.read());
  saveOnboarding = (input: SaveOnboardingInput, root: string) =>
    this.#onboardingCall(root, (core) => core.save(input));
  importOnboarding = (input: ImportOnboardingInput, root: string) =>
    this.#onboardingCall(root, (core) => core.importLegacy(input));
  bootstrapOnboarding = (input: BootstrapOnboardingInput, root: string) =>
    this.#onboardingCall(root, (core) => core.bootstrap(input));
  refreshOnboarding = (root: string) => this.#onboardingCall(root, (core) => core.refresh());

  #onboarding(): OnboardingCore {
    return (this.#onboardingCore ??= new OnboardingCore({
      repoRoot: this.repoRoot,
      stateDir: this.#store.dir,
      readAgent: async (id) => (await this.agents()).find((agent) => agent.id === id) ?? null,
      selectCoordinator: async (id) => {
        await this.updateProject({ coordinatorId: id });
        if ((await this.project())?.coordinatorId !== id)
          throw new Error("Coordinator readback failed");
      },
      beginRun: async ({ runId, agentId, brief, options, intent }) => {
        if (this.#closed) throw new Error("Project is closed");
        const agent = (await this.agents()).find((candidate) => candidate.id === agentId);
        if (!agent || agent.archived || agent.role !== "coordinator")
          throw new Error("Coordinator is unavailable");
        return this.#engine.proposeTree(agent, brief, options, runId, intent);
      },
      readEvidence: async (runId) => {
        const recorded = this.#store.findPersistedRun(runId);
        const firstTerminal = this.#store
          .history(runId)
          .find(
            (event) =>
              event.kind === "status" &&
              ["done", "failed", "stopped", "interrupted"].includes(event.outcome),
          );
        const run =
          recorded && firstTerminal?.kind === "status"
            ? {
                ...recorded,
                outcome: firstTerminal.outcome,
                endedAt: firstTerminal.at,
                summary: firstTerminal.summary ?? null,
              }
            : recorded;
        const native = await readNativeTurnReceipt(this.#store.dir, runId);
        const proposal = this.#store
          .persistedInbox()
          .find((item) => item.kind === "proposal" && item.runId === runId);
        return {
          source: "native-cli",
          run,
          native: native?.sessionId ? { runId, sessionId: native.sessionId } : null,
          response:
            native?.stop === "end_turn"
              ? { runId, text: native.finalText, at: native.recordedAt }
              : null,
          proposalDraft:
            proposal?.kind === "proposal"
              ? {
                  runId,
                  inboxItemId: proposal.id,
                  createdAt: proposal.createdAt,
                  areaIds: proposal.proposal.areas.map((area) => area.id),
                  taskIds: proposal.proposal.tasks.map((task) => task.id),
                }
              : null,
        };
      },
      readAcceptedWork: async (input) => {
        const proof = this.#acceptedOnboarding.get(input.inboxItemId);
        if (
          !proof ||
          JSON.stringify(input.areaIds) !== JSON.stringify(proof.areaIds) ||
          JSON.stringify(input.taskIds) !== JSON.stringify(proof.taskIds) ||
          input.runId !== proof.runId
        )
          return null;
        const areas = (await this.areas()).filter((area) => proof.areaIds.includes(area.id));
        const tasks = (await this.tasks()).filter((task) => proof.taskIds.includes(task.id));
        if (
          areas.length !== new Set(proof.areaIds).size ||
          tasks.length !== new Set(proof.taskIds).size
        )
          return null;
        return {
          runId: proof.runId,
          inboxItemId: proof.inboxItemId,
          acceptedAt: proof.acceptedAt,
          areas: areas.map(({ id, title }) => ({ id, title })),
          tasks: tasks.map(({ id, title, status }) => ({ id, title, status })),
        };
      },
    }));
  }

  // ── 共同理解 (36 §3.3) ────────────────────────────────────────────────
  understanding = (areaId: string | null): Promise<Understanding> =>
    this.#files.understanding(areaId);

  async updateUnderstanding(
    areaId: string | null,
    section: UnderstandingSection,
    text: string,
    source: "human" | "agent",
  ): Promise<Understanding> {
    const next = await this.#files.updateUnderstanding(areaId, section, text, source);
    this.#emit({ collection: "understanding", ids: [areaId ?? "project"] });
    // A person's edit is a change of direction; the supervisor re-aligns to it (36 §4).
    if (source === "human") this.#supervision?.understandingEdited(areaId, section, text);
    return next;
  }

  updateProject = (patch: ProjectPatch): Promise<Project> =>
    this.#write(() => this.#files.updateProject(patch), TREE);
  projectConfiguration = (root: string): Promise<ProjectConfiguration> => {
    this.#contentFor(root);
    return this.#files.projectConfiguration();
  };
  saveProjectNavigation = (
    input: SaveProjectNavigationInput,
    root: string,
  ): Promise<ProjectConfiguration> => {
    this.#contentFor(root);
    return this.#write(() => this.#files.saveProjectNavigation(input), ["project", "files"]);
  };

  // ── tasks, areas, agents, record tables & annotations ────────────────
  async #recordTask(previous: Task | undefined, task: Task): Promise<Task> {
    // Only committed work changes, never a Run outcome or an agent's self-report.
    if (
      previous &&
      previous.status === task.status &&
      previous.workState === task.workState &&
      sameAssignee(previous.assignee, task.assignee) &&
      previous.areaId === task.areaId
    )
      return task;
    try {
      for (const change of boardTaskChanges(previous, task, await this.areas(), this.#project)) {
        this.#store.postBoardEntry(change.post, change.transition);
      }
    } catch (error) {
      if (!this.#closed) console.warn("Could not record task change on the blackboard", error);
    }
    return task;
  }

  createTask = (input: TaskInput): Promise<Task> =>
    this.#write(
      () =>
        withWorkWrite(this.repoRoot, async () =>
          this.#recordTask(undefined, await this.#files.createTask(input)),
        ),
      TREE,
    );
  deleteTask = (id: string, options?: { readonly withContents?: boolean }): Promise<void> =>
    this.#write(async () => {
      if (options?.withContents) await this.#refuseLiveRunsInside(id);
      return this.#files.deleteTask(id, options);
    }, TREE);
  deleteArea = (id: string, options?: { readonly withContents?: boolean }): Promise<void> =>
    this.#write(async () => {
      if (options?.withContents) await this.#refuseLiveRunsInside(id);
      return this.#files.deleteArea(id, options);
    }, TREE);
  async #refuseLiveRunsInside(id: string): Promise<void> {
    const inside = await this.#files.subtreeIds(id);
    if ([...this.#store.runs.values()].some((r) => inside.has(r.taskId) && this.#engine.isLive(r)))
      throw new Error("TASK_HAS_LIVE_RUNS");
  }
  updateTask = async (id: string, patch: TaskPatch, expectedRepoRoot?: string): Promise<Task> => {
    if (expectedRepoRoot != null && expectedRepoRoot !== this.repoRoot)
      throw new Error(this.#text.errors.fileProjectChanged);
    return this.#write(
      () =>
        withWorkWrite(this.repoRoot, async () => {
          const current = (await this.tasks()).find((t) => t.id === id);
          if (
            patch.assignee !== undefined &&
            !sameAssignee(current?.assignee, patch.assignee) &&
            [...this.#store.runs.values()].some((r) => r.taskId === id && this.#engine.isLive(r))
          )
            throw new Error("TASK_HAS_LIVE_RUNS");
          return this.#recordTask(current, await this.#files.updateTask(id, patch));
        }),
      TREE,
    );
  };
  saveArea = async (input: AreaInput, expectedRepoRoot?: string): Promise<Area> => {
    if (expectedRepoRoot != null && expectedRepoRoot !== this.repoRoot)
      throw new Error(this.#text.errors.fileProjectChanged);
    return this.#write(() => this.#files.saveArea(input), TREE);
  };
  runtimeMcp = async (input: import("@align/contracts").RuntimeMcpInput) => {
    this.#expectRepoRoot(input.expectedRepoRoot);
    const { discoverRuntimeMcp } = await importChunk(
      () => import("../coordination/mcp/discovery.js"),
      this.#project.language,
    );
    return discoverRuntimeMcp(this.repoRoot, input, this.#options.runtimes.driver);
  };
  mcpServers = () => new McpRegistry(this.repoRoot).list();
  saveMcpServer = async (input: McpServerInput, expectedRepoRoot: string) => {
    this.#expectRepoRoot(expectedRepoRoot);
    return new McpRegistry(this.repoRoot).save(input);
  };
  removeMcpServer = async (
    serverId: string,
    expectedRepoRoot: string,
    expectedRevision: string,
  ) => {
    this.#expectRepoRoot(expectedRepoRoot);
    return withWorkWrite(this.repoRoot, async () => {
      const users = (await this.agents()).filter((agent) =>
        agent.mcp?.bindings.some((b) => b.serverId === serverId),
      );
      if (users.length)
        throw new Error(
          `MCP is still bound to agents: ${users.map((agent) => agent.name).join(", ")}`,
        );
      await new McpRegistry(this.repoRoot).remove(serverId, expectedRevision);
    });
  };
  agentMcp = async (agentId: string, expectedRepoRoot: string) => {
    this.#expectRepoRoot(expectedRepoRoot);
    const agent = (await this.agents()).find((item) => item.id === agentId);
    if (!agent) throw new Error("Unknown Agent");
    const env = await this.#options.runtimes.executionEnvironmentFor(agent);
    return (
      await resolveAgentMcp(
        this.repoRoot,
        agent,
        this.#options.runtimes.driver,
        false,
        undefined,
        env,
      )
    ).view;
  };
  setAgentMcp = async (
    agentId: string,
    input: AgentMcpConfig,
    expectedRepoRoot: string,
    expectedRevision: string,
  ) => {
    this.#expectRepoRoot(expectedRepoRoot);
    return withWorkWrite(this.repoRoot, async () => {
      const current = await this.agentMcp(agentId, expectedRepoRoot);
      if (current.revision !== expectedRevision)
        throw new Error("MCP configuration changed; refresh before saving");
      const config = await validateAgentMcp(this.repoRoot, input);
      if (
        (!config.native.inherit || config.native.excluded.length) &&
        !current.capabilities.nativeExclusion
      )
        throw new Error("This runtime cannot exclude inherited MCP servers");
      if (
        !current.capabilities.nativeExclusion &&
        config.managed.some(
          (server) =>
            !server.enabled &&
            current.inventory.some(
              (row) => row.source === "native" && row.name === server.name && row.enabled,
            ),
        )
      )
        throw new Error("This runtime cannot suppress a same-named inherited MCP server");
      const agent = (await this.agents()).find((item) => item.id === agentId)!;
      await this.#files.saveAgent({ ...agent, mcp: config });
      this.#emit({ collection: "agents", ids: [agent.id] });
      return this.agentMcp(agentId, expectedRepoRoot);
    });
  };
  checkMcpServer = async (target: McpTarget, expectedRepoRoot: string) => {
    this.#expectRepoRoot(expectedRepoRoot);
    const library = await new McpRegistry(this.repoRoot).list();
    if (target.source === "workspace") {
      const server = library.find((row) => row.id === target.serverId);
      if (!server || server.revision !== target.revision)
        throw new Error("MCP configuration changed; refresh before checking");
      return checkMcp(server, this.repoRoot);
    }
    const view = await this.agentMcp(target.agentId, expectedRepoRoot);
    if (view.revision !== target.revision)
      throw new Error("MCP configuration changed; refresh before checking");
    const selected = view.inventory.find((row) => row.name === target.name && row.effective);
    if (!selected || selected.source === "align") throw new Error("MCP server is unavailable");
    const server =
      selected.source === "workspace"
        ? library.find((row) => row.id === selected.id)
        : view.config.managed.find((row) => row.id === selected.id);
    const agent = (await this.agents()).find((item) => item.id === target.agentId)!;
    const runtimeEnv = await this.#options.runtimes.executionEnvironmentFor(agent);
    const env = { ...runtimeEnv, ...resolveAgentEnvironment(agent.envRefs, runtimeEnv) };
    if (server) return checkMcp(server, this.repoRoot, 3000, env);
    const { servers, daemonManagedNative } = await resolveAgentMcp(
      this.repoRoot,
      agent,
      this.#options.runtimes.driver,
      "probe",
      target.name,
      env,
    );
    const spec = servers.find((row) => row.name === target.name);
    if (!spec) {
      if (daemonManagedNative.includes(target.name)) {
        return {
          name: target.name,
          checkedAt: new Date().toISOString(),
          status: "unsupported" as const,
          error: "unsupported-transport" as const,
        };
      }
      throw new Error("Native MCP server is unavailable");
    }
    return checkMcpSpec(spec, this.repoRoot, 3000, env);
  };

  skillCatalog = async (input: SkillCatalogInput) => {
    this.#contentFor(input.expectedRepoRoot);
    const project = await this.#files.readProject();
    const saved = (await this.#files.readAgents()).flatMap((agent) => [...(agent.skills ?? [])]);
    const catalog = await scanSkills(this.repoRoot, project.skillsDir, [
      ...saved.filter((skill) => !skill.startsWith("lib:")),
      ...(input.selected ?? []).filter((skill) => !skill.startsWith("lib:")),
    ]);
    const library = await this.#skillLibrary.list();
    const pinned = [...new Set([...saved, ...(input.selected ?? [])])].filter((ref) =>
      ref.startsWith("lib:"),
    );
    const unavailable = pinned.filter((ref) => !library.some((item) => item.aliases.includes(ref)));
    return {
      items: [
        ...unavailable.map((ref) => ({
          id: ref,
          path: ref,
          name: ref.slice(4).split("@")[0]!,
          description: "",
          aliases: [ref],
          sources: ["library", "Agent.skills"],
          status: "missing" as const,
          reason:
            "Pinned Skill revision is not installed; explicitly rebind or rollback before running",
        })),
        ...catalog.items,
        ...library.map((item) => ({
          id: `lib:${item.name}@${item.revision ?? item.sha}`,
          path: `lib:${item.name}@${item.revision ?? item.sha}`,
          name: item.name,
          description: item.description,
          aliases: item.aliases,
          sources: ["library"],
          status: item.files.length > 0 ? ("ready" as const) : ("missing" as const),
          ...(item.files.length === 0 ? { reason: "Skill library entry is missing" } : {}),
        })),
      ],
    };
  };
  async #knownSkillAgents(): Promise<(Agent & { skillProjectRoot: string })[]> {
    const roots = new Set([this.repoRoot, ...((await this.#options.knownSkillRoots?.()) ?? [])]);
    const agents: (Agent & { skillProjectRoot: string })[] = [];
    for (const root of [...roots].sort()) {
      if (!(await WorkflowFiles.exists(root)))
        throw new Error(`Cannot confirm Skill bindings in registered project: ${root}`);
      agents.push(
        ...(await new WorkflowFiles(root).readAgents()).map((agent) => ({
          ...agent,
          skillProjectRoot: root,
        })),
      );
    }
    return agents;
  }

  skillLibrary = async (): Promise<SkillLibraryView> => {
    const agents = await this.#knownSkillAgents();
    return { items: (await this.#skillLibrary.list()).map((item) => libraryEntry(item, agents)) };
  };
  runtimeSkills = async (input: import("@align/contracts").RuntimeSkillsInput) => {
    this.#expectRepoRoot(input.expectedRepoRoot);
    return this.#nativeSkills.discover(input);
  };
  addSkill = async (source: SkillAddInput): Promise<SkillAddResult> => {
    const before = new Set((await this.#skillLibrary.list()).map((item) => item.name));
    const stored = storedSource(source);
    const item = await this.#skillLibrary.addSkill(
      source.kind === "runtime" ? this.#nativeSkills.origin(stored) : stored,
    );
    const agents = await this.#knownSkillAgents();
    return { item: libraryEntry(item, agents), created: !before.has(item.name) };
  };
  previewSkillUpdate = async (input: SkillUpdatePreviewInput): Promise<SkillUpdatePreview> => {
    const source = input.source ? storedSource(input.source) : undefined;
    const preview = await this.#skillLibrary.previewSkillUpdate(
      input.name,
      source?.type === "runtime" ? this.#nativeSkills.origin(source) : source,
      {
        ...(input.edits ? { edits: input.edits } : {}),
        ...(input.expectedRevision ? { expectedRevision: input.expectedRevision } : {}),
        ...(input.previewId ? { previewId: input.previewId } : {}),
      },
    );
    const current = preview.current;
    return {
      previewId: preview.previewId,
      name: preview.name,
      source: contractSource(preview.incoming.source),
      currentSha: current?.sha ?? "",
      nextSha: preview.incoming.sha,
      currentContentHash: current?.contentHash ?? "",
      nextContentHash: preview.incoming.contentHash,
      ...(current?.revision ? { baseRevision: current.revision } : {}),
      nextRevision: preview.incoming.revision,
      files: [
        ...preview.added.map((path) => ({ path, kind: "added" as const })),
        ...preview.changed.map((path) => ({ path, kind: "changed" as const })),
        ...preview.removed.map((path) => ({ path, kind: "removed" as const })),
      ],
    };
  };
  applySkillUpdate = async (input: ApplySkillUpdateInput): Promise<SkillApplyUpdateResult> => {
    const before = (await this.#skillLibrary.list()).find((item) => item.name === input.name);
    const item = await this.#skillLibrary.applySkillUpdate(
      input.name,
      input.sha,
      input.previewId,
      input.expectedRevision,
    );
    const agents = await this.#knownSkillAgents();
    return {
      item: libraryEntry(item, agents),
      previousSha: before?.sha ?? "",
    };
  };
  rollbackSkill = async (input: SkillRollbackInput): Promise<SkillRollbackResult> => {
    const agents = await this.#knownSkillAgents();
    const result = await this.#skillLibrary.rollbackSkill(input.name, input.sha, input.expectedSha);
    return {
      item: libraryEntry(result.item, agents),
      previousSha: result.previousSha,
      restoredSha: result.restoredSha,
    };
  };
  removeSkill = async (input: SkillRemoveInput): Promise<SkillRemoveResult> =>
    this.#skillLibrary.withBindingWrite(async () => {
      const agents = await this.#knownSkillAgents();
      const boundAgentIds = [
        ...new Set(
          agents
            .filter((agent) =>
              (agent.skills ?? []).some(
                (skill) =>
                  skill === input.name ||
                  skill === `lib:${input.name}` ||
                  skill.startsWith(`lib:${input.name}@`),
              ),
            )
            .map((agent) => agent.id),
        ),
      ];
      if (boundAgentIds.length) return { name: input.name, removed: false, boundAgentIds };
      const existed = (await this.#skillLibrary.list()).some((item) => item.name === input.name);
      await this.#skillLibrary.removeSkill(input.name, [], input.expectedRevision);
      return { name: input.name, removed: existed, boundAgentIds: [] };
    });
  skillFile = async (input: SkillFileInput): Promise<SkillFile> => {
    const builtin =
      !input.revision && !input.previewId
        ? await readBuiltinSkillFile(input.name, input.path)
        : null;
    const content = builtin ?? (await this.#skillLibrary.skillFile(input.name, input.path, input));
    const hash = createHash("sha256").update(content).digest("hex");
    return {
      name: input.name,
      path: input.path,
      content:
        content.includes(0) || !Buffer.from(content.toString("utf8")).equals(content)
          ? ""
          : content.toString("utf8"),
      encoding:
        content.includes(0) || !Buffer.from(content.toString("utf8")).equals(content)
          ? "binary"
          : "utf8",
      byteLength: content.length,
      contentHash: hash,
    };
  };
  saveAgent = async (input: AgentInput, expectedRepoRoot?: string): Promise<Agent> => {
    if ("mcpServers" in input) throw new Error("Use canonical Agent MCP configuration");
    return this.#skillLibrary.withBindingWrite(() =>
      withWorkWrite(this.repoRoot, async () => {
        this.#expectRepoRoot(expectedRepoRoot);
        // Keep an explicit runtime typo from reaching dispatch.  Archived rows
        // remain editable even when an old runtime was removed from the catalog.
        if (!input.archived && input.runtime !== undefined)
          this.#options.runtimes.byId(input.runtime.trim());
        // Retiring an Agent must remain possible after an extension disappears.
        if (!input.archived) await validateAgentMcp(this.repoRoot, input.mcp);
        if (!input.archived && input.skills?.length) {
          const projectSkills = input.skills.filter((skill) => !skill.startsWith("lib:"));
          if (projectSkills.length)
            await selectedSkillDirs(
              this.repoRoot,
              projectSkills,
              (await this.#files.readProject()).skillsDir,
            );
          for (const reference of input.skills.filter((skill) => skill.startsWith("lib:"))) {
            if (!reference.includes("@"))
              throw new Error(`User Skill binding requires a revision: ${reference}`);
            await this.#skillLibrary.resolveSelection(reference);
          }
        }
        const write = () => this.#files.saveAgent(input);
        const agent = input.archived
          ? await this.#engine.withAgentArchive(input.id, write)
          : await write();
        if (!agent.archived) this.#engine.noteAgentActivated(agent.id);
        this.#emit({ collection: "agents", ids: [agent.id] });
        return agent;
      }),
    );
  };
  updateAgent = async (
    id: string,
    patch: AgentPatch,
    expectedRepoRoot?: string,
  ): Promise<Agent> => {
    return this.#skillLibrary.withBindingWrite(() =>
      withWorkWrite(this.repoRoot, async () => {
        this.#expectRepoRoot(expectedRepoRoot);
        const current = (await this.#files.readAgents()).find((agent) => agent.id === id);
        if (!current) throw new Error(`Unknown agent ${id}`);
        const runtimes = patch.runtime ? ((await this.#options.runtimeStatus?.()) ?? []) : [];
        return this.saveAgent(mergeAgentPatch(current, patch, runtimes), expectedRepoRoot);
      }),
    );
  };
  saveTable = (input: TableInput): Promise<Table> =>
    this.#write(() => this.#files.saveTable(input), TREE);
  saveRow = (tableId: string, row: RowInput): Promise<TableRow> =>
    this.#write(() => this.#files.saveRow(tableId, row), TREE);
  deleteRow = (tableId: string, rowId: string): Promise<void> =>
    this.#write(() => this.#files.deleteRow(tableId, rowId), TREE);
  rowToTask = (tableId: string, rowId: string): Promise<Task> =>
    this.#write(() => this.#files.rowToTask(tableId, rowId), TREE);
  saveAnnotation = async (
    input: AnnotationInput,
    expectedRepoRoot?: string,
  ): Promise<Annotation> => {
    this.#expectRepoRoot(expectedRepoRoot);
    if (input.anchor) {
      const version = await this.#versions.read(input.anchor.ref, input.anchor.revision);
      verifyAnnotationVersion(input, version);
    }
    const annotation = await this.#files.saveAnnotation(input);
    this.#emit({ collection: "annotations", ids: [annotation.id] });
    return annotation;
  };
  deleteAnnotation = async (id: string, expectedRepoRoot?: string): Promise<void> => {
    this.#expectRepoRoot(expectedRepoRoot);
    await this.#files.deleteAnnotation(id);
    this.#emit({ collection: "annotations", ids: [id] });
  };
  saveChannelPin = async (
    input: ChannelPinInput,
    expectedRepoRoot?: string,
  ): Promise<ChannelPin> => {
    this.#expectRepoRoot(expectedRepoRoot);
    const pin = await this.#files.saveChannelPin(input);
    this.#emit({ collection: "channelPins", ids: [pin.id] });
    return pin;
  };
  removeChannelPin = async (pinId: string, expectedRepoRoot?: string): Promise<void> => {
    this.#expectRepoRoot(expectedRepoRoot);
    await this.#files.removeChannelPin(pinId);
    this.#emit({ collection: "channelPins", ids: [pinId] });
  };

  /** An empty Excalidraw file under `.work/canvas/`, registered as context (see `Host.createCanvas`). */
  createCanvas = (input: { title: string; owner?: string }): Promise<ContextResource> =>
    this.#write(() => this.#files.createCanvas(input), ["files"]);

  renameCanvas = (id: string, title: string): Promise<ContextResource> =>
    this.#write(() => this.#files.renameCanvas(id, title), ["files"]);
  deleteCanvas = (id: string): Promise<void> =>
    this.#write(() => this.#files.deleteCanvas(id), ["files"]);
  unregisterContext = (id: string): Promise<void> =>
    this.#write(() => this.#files.unregisterContext(id), ["files"]);

  /** The Host-managed writes behind `context.register` / `context.archive` / `context.health`. */
  registerContext = (
    input: { path: string; title: string; kind?: string; owner?: string; status?: string },
    expectedRepoRoot?: string,
  ): Promise<ContextResource> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return this.#write(() => this.#files.registerContext(input), ["files"]);
  };
  repoFilePaths = async (expectedRepoRoot: string): Promise<readonly string[]> => {
    this.#contentFor(expectedRepoRoot);
    return (await listRepoFiles(this.repoRoot)).filter(
      (path) => !/^(\.git|\.work)\//.test(path) && !path.includes("node_modules/"),
    );
  };
  archiveContext = (ref: { id?: string; path?: string }): Promise<ContextResource> =>
    this.#write(() => this.#files.archiveContext(ref), ["files"]);
  contextHealth = (): Promise<ContextHealthReport> => this.#files.contextHealth();
  annotationsOwnedBy = (areaId: string | null): Promise<readonly Annotation[]> =>
    this.#files.annotationsOwnedBy(areaId);

  /**
   * Undo one write a coordinator's Run made to `.work/` (32 §8.2). The change
   * record is the one `recordChange` kept beside the runtime state; a change
   * without one fails with `unknownChange`.
   */
  revertAlignChange = (changeId: string): Promise<void> => revertChange(this.#deps, changeId);

  // ── execution ────────────────────────────────────────────────────────
  async dispatch(
    taskId: string,
    target?: ExecutionAssignee,
    options?: TurnOptions,
    expectedRepoRoot?: string,
  ): Promise<Run> {
    this.#expectRepoRoot(expectedRepoRoot);
    return this.#dispatch(taskId, target, options);
  }
  async #dispatch(taskId: string, target?: ExecutionAssignee, options?: TurnOptions): Promise<Run> {
    let task = (await this.tasks()).find((t) => t.id === taskId);
    if (!task) throw new Error(this.#text.errors.unknownTask(taskId));
    assertTaskDependencies(task, this.#project.language);
    const roster = await this.agents();
    const areas = await this.areas();
    const assignment = target ?? effectiveAssignment(task, areas, roster);
    if (!assignment) {
      await askAssign(this.#deps, taskId);
      throw new Error(this.#text.errors.noOwner);
    }
    if (assignment.kind === "person") throw new Error("ASSIGNEE_NOT_EXECUTABLE");
    await this.#people.assertAssignment(assignment);
    const agent = roster.find((a) => a.id === assignment.id);
    if (!agent) throw new Error(this.#text.errors.unknownAgent(assignment.id));
    if (agent.archived) throw new Error(this.#text.errors.archived(agent.name));
    if (target && !sameAssignee(task.assignee, target)) {
      if ([...this.#store.runs.values()].some((r) => r.taskId === taskId && this.#engine.isLive(r)))
        throw new Error("TASK_HAS_LIVE_RUNS");
      task = await this.updateTask(taskId, { assignee: target });
    }
    return this.#engine.dispatch(task, agent, options);
  }

  stopRun = (runId: string): Promise<void> => this.#engine.stop(runId);

  /** Continue an `interrupted` Run on the same task, Agent, workspace and session (32 §11.4). */
  async resumeRun(runId: string): Promise<Run> {
    return this.#engine.resume(runId, await this.tasks(), await this.agents());
  }

  async say(target: SayTarget, text: string, options?: TurnOptions): Promise<Run> {
    return this.#engine.say(target, text, await this.agents(), options);
  }

  resolveInbox = (itemId: string, answer: string): Promise<void> =>
    resolveInbox(this.#deps, itemId, answer, {
      dispatch: (taskId, agentId) => this.dispatch(taskId, { kind: "agent", id: agentId }),
      answered: (id, given) => this.#bridge.answer(id, given),
    });

  merge = (runId: string, root?: string): Promise<Review> => {
    if (root) this.#contentFor(root);
    return this.#previews.withCleanupGuard(() => this.#engine.merge(runId));
  };
  /** Internal comparison source adapter; transport remains the comparison's scoped API. */
  inspectCandidate = (input: CheckedCandidateInput): Promise<Review> =>
    this.#engine.inspectCandidate(input);
  captureCandidateEvidence = (input: CheckedCandidateInput) =>
    this.#engine.captureCandidateEvidence(input);
  readCandidateEvidence = (binding: string) => this.#engine.readCandidateEvidence(binding);
  mergeCandidate = (input: CheckedCandidateInput): Promise<Review> =>
    this.#previews.withCleanupGuard(() => this.#engine.mergeCandidate(input));
  recheckReview = (runId: string, root: string): Promise<Review> => {
    this.#contentFor(root);
    return this.#engine.recheck(runId);
  };

  async reject(runId: string, reason: string): Promise<Review> {
    return this.#engine.reject(runId, reason, await this.agents());
  }

  // ── files ────────────────────────────────────────────────────────────
  /** The Files screen lists what the project registered as context, nothing else. */
  listFiles = async (): Promise<readonly FileEntry[]> =>
    (await this.contextResources()).map((resource) => ({
      path: resource.path,
      kind: "file" as const,
    }));

  /** What the repository itself holds, not what was registered as context. */
  repoKind = (): Promise<RepoKind> => probeRepoKind(this.repoRoot);

  /** Which local CLIs kept conversations in this repository; read-only, never starts a CLI. */
  repoConversations = (): Promise<readonly RepoConversations[]> => {
    const planning = resolvePlanning(this.#project).inherit;
    return repoConversations({
      root: this.repoRoot,
      ...historyDirs(homedir()),
      limit: planning.cliSessionLimit,
      maxAgeDays: planning.cliSessionMaxAgeDays,
    });
  };

  contextResources = (expectedRepoRoot?: string): Promise<readonly ContextResource[]> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return this.#files.contextResources();
  };

  readContextAsset = (path: string, expectedRepoRoot?: string): Promise<string> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return this.#files.readContextAsset(path);
  };
  get #previewDeps(): PreviewSourceDeps {
    return {
      repoRoot: this.repoRoot,
      resources: () => this.contextResources(),
      reviews: () => [...this.#store.reviews.values()],
      runs: () => [...this.#store.runs.values()],
      workspaces: () => [...this.#store.workspaces.values()],
      managedPaths: () => this.#files.gitManagedPaths(),
    };
  }
  openPreview = async (
    input: PreviewOpenInput,
    expectedRepoRoot: string,
  ): Promise<PreviewSession> => {
    if (expectedRepoRoot !== this.repoRoot) throw new Error(this.#text.errors.fileProjectChanged);
    const target = previewReservationTarget(this.#previewDeps, input);
    const reservation = this.#previews.reserve(target.workspaceId, target.workspacePath);
    try {
      const source = await resolvePreviewSource(this.#previewDeps, input, reservation.openedAt);
      return await this.#previews.openReserved(
        reservation,
        source.resource,
        source.binding,
        source.validate,
      );
    } catch (error) {
      this.#previews.cancelReservation(reservation);
      throw error;
    }
  };
  previewStatus = async (sessionId: string, expectedRepoRoot: string): Promise<PreviewStatus> => {
    if (expectedRepoRoot !== this.repoRoot) throw new Error(this.#text.errors.fileProjectChanged);
    return this.#previews.status(sessionId);
  };
  closePreview = async (
    sessionId: string,
    expectedRepoRoot: string,
  ): Promise<PreviewCloseReceipt> => {
    if (expectedRepoRoot !== this.repoRoot) throw new Error(this.#text.errors.fileProjectChanged);
    return this.#previews.close(sessionId);
  };
  readFile = async (path: string, expectedRepoRoot?: string): Promise<string> => {
    if (expectedRepoRoot != null && expectedRepoRoot !== this.repoRoot)
      throw new Error(this.#text.errors.fileProjectChanged);
    if (isCanvasNotePath(path)) {
      const scene = await this.#content.read(path);
      if (scene === null) throw new Error("Canvas note is unavailable");
      return scene;
    }
    return this.#files.readFile(path);
  };
  writeFile = async (
    path: string,
    content: string,
    expectedRepoRoot?: string,
    expectedContent?: string,
  ): Promise<void> => {
    if (expectedRepoRoot != null && expectedRepoRoot !== this.repoRoot)
      throw new Error(this.#text.errors.fileProjectChanged);
    if (isCanvasNotePath(path)) {
      // A canvas note is project content, not a registered document.
      const current = await this.#content.read(path);
      if (current === null) throw new Error("Canvas note is unavailable");
      if (expectedContent !== undefined && current !== expectedContent)
        throw new Error("FILE_CONTENT_CONFLICT");
      await this.#content.write(path, content, current);
    } else await this.#files.writeDocument(path, content, expectedContent);
    this.#emit({ collection: "files" });
  };
  #contentFor(expectedRepoRoot: string): ProjectContentFiles {
    if (expectedRepoRoot !== this.repoRoot) throw new Error(this.#text.errors.fileProjectChanged);
    return this.#content;
  }
  #expectRepoRoot(expectedRepoRoot?: string): void {
    if (expectedRepoRoot !== undefined && expectedRepoRoot !== this.repoRoot)
      throw new Error(this.#text.errors.fileProjectChanged);
  }
  readProjectContent = (path: string, expectedRepoRoot: string) =>
    this.#contentFor(expectedRepoRoot).read(path);
  listConversations = (root: string) => {
    this.#contentFor(root);
    return this.#conversations.list();
  };
  saveConversation = async (input: ConversationInput, revision: string | null, root: string) => {
    this.#contentFor(root);
    const saved = await this.#conversations.save(input, revision);
    this.#emit({ collection: "files" });
    return saved;
  };
  /** Archiving keeps the record and its Runs; it is refused while a Run of it is live. */
  archiveConversation = async (id: string, archived: boolean, root: string) => {
    this.#contentFor(root);
    const view = await this.#conversations.read(id);
    if (!view) throw new Error("Question is unavailable");
    if (
      archived &&
      [...this.#store.runs.values()].some(
        (run) =>
          run.conversationId === id &&
          (run.outcome === "running" || run.outcome === "waiting_human"),
      )
    )
      throw new Error("CONVERSATION_RUN_LIVE");
    if ((view.conversation.archived ?? false) === archived) return view;
    const saved = await this.#conversations.save(
      { ...view.conversation, archived } as ConversationInput,
      view.revision,
    );
    this.#emit({ collection: "files" });
    return saved;
  };
  sendConversation = (input: ConversationSendInput, root: string) => {
    this.#contentFor(root);
    return this.#conversationRunner.send(input);
  };
  conversationTimeline = async (id: string, root: string) => {
    this.#contentFor(root);
    if (!(await this.#conversations.read(id))) throw new Error("Question is unavailable");
    return [...this.#store.runs.values()]
      .filter((run) => run.conversationId === id)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
      .flatMap((run) => this.#store.history(run.id).map((e) => ({ ...e, runId: run.id })));
  };
  publishConversationResult = (input: PublishConversationResultInput, root: string) => {
    this.#contentFor(root);
    return this.#write(() => this.#results.publish(input), ["files"]);
  };
  listConversationResults = (id: string | null, root: string) => {
    this.#contentFor(root);
    return this.#results.list(id);
  };
  conversationTurnInput = (id: string, root: string) => {
    this.#contentFor(root);
    const run = this.#store.runs.get(id);
    if (!run) throw new Error("Run is unavailable");
    return this.#conversationRunner.read(run);
  };
  readContentVersion = (ref: ContentRef, root: string, revision?: string) => {
    this.#contentFor(root);
    return this.#versions.read(ref, revision);
  };
  captureContentVersion = (ref: ContentRef, revision: string, root: string) => {
    this.#contentFor(root);
    return this.#versions.capture(ref, revision);
  };
  listContentVersions = (ref: ContentRef, root: string) => {
    this.#contentFor(root);
    return this.#versions.list(ref);
  };
  workMaterials = (workId: string, root: string) => {
    this.#contentFor(root);
    return this.#files.workMaterials(workId);
  };
  adoptContentVersion = (input: AdoptContentInput, root: string) => {
    this.#contentFor(root);
    return this.#write(() => this.#versions.adopt(input), TREE);
  };
  writeProjectContent = async (
    path: string,
    content: string,
    expectedRepoRoot: string,
    expectedContent: string | null,
  ): Promise<void> => {
    await this.#contentFor(expectedRepoRoot).write(path, content, expectedContent);
    this.#emit({ collection: "files" });
  };
  /**
   * Append one decision to the owning node's decisions file. `.work/decisions`
   * is managed (`WorkflowFiles.gitManagedPaths`), so a Run must not write it
   * with its own tools: the candidate-commit gate excludes managed paths and
   * refuses a worktree candidate that touched them. This is the Run's way in —
   * the same queued, atomic, compare-and-set write the conclusion-adoption
   * path uses, retried when a writer outside this process got there first.
   */
  appendDecision = async (
    taskId: string | null,
    body: string,
  ): Promise<{ readonly path: string }> => {
    let areaId: string | null = null;
    if (taskId) {
      const task = (await this.tasks()).find((value) => value.id === taskId);
      if (!task) throw new Error(this.#text.errors.unknownTask(taskId));
      areaId = task.areaId;
    }
    const path = decisionsFileFor(areaId);
    await appendDecision(this.#content, path, body);
    this.#emit({ collection: "files" });
    return { path };
  };
  listProjectNotes = async (expectedRepoRoot: string) => {
    const content = this.#contentFor(expectedRepoRoot);
    await content.ensureStarter(this.#project.language);
    return content.notes();
  };
  createProjectCanvas = async (title: string, root: string): Promise<ProjectNote> => {
    const note = await this.#contentFor(root).createCanvas(title);
    this.#emit({ collection: "files" });
    return note;
  };
  #notePath(id: string): string {
    const path = `.work/notes/${id}.md`;
    if (!isProjectContentPath(path)) throw new Error("Invalid note identity");
    return path;
  }
  /** A note id names a Markdown document or a canvas; the canvas has no Markdown file. */
  async #isCanvasNote(id: string, content: ProjectContentFiles): Promise<boolean> {
    return (
      isProjectContentPath(canvasNotePath(id)) &&
      (await content.read(canvasNotePath(id))) !== null &&
      (await content.read(`.work/notes/${id}.md`).catch(() => null)) === null
    );
  }
  renameProjectNote = async (id: string, title: string, root: string): Promise<ProjectNote> => {
    const content = this.#contentFor(root);
    if (await this.#isCanvasNote(id, content)) {
      await content.renameCanvas(id, title);
      this.#emit({ collection: "files" });
      return (await content.notes()).find((item) => item.id === id)!;
    }
    const path = this.#notePath(id);
    const old = await content.read(path);
    if (old === null) throw new Error("Source note is unavailable");
    await content.write(path, retitleProjectNote(old, title), old);
    this.#emit({ collection: "files" });
    const note = (await content.notes()).find((item) => item.id === id);
    if (!note) throw new Error("Source note is unavailable");
    return note;
  };
  /** The body is archived as an immutable content version before the file goes. */
  deleteProjectNote = async (id: string, root: string): Promise<void> => {
    const content = this.#contentFor(root);
    if (await this.#isCanvasNote(id, content)) {
      await content.removeCanvas(id);
      this.#emit({ collection: "files" });
      return;
    }
    const path = this.#notePath(id);
    const old = await content.read(path);
    if (old === null) throw new Error("Source note is unavailable");
    await this.#versions.preserve(await this.#versions.read({ kind: "note", id }));
    await content.remove(path, old);
    this.#emit({ collection: "files" });
  };
  importProjectMaterial = async (
    input: ProjectMaterialImportInput,
    expectedRepoRoot: string,
  ): Promise<ImportedProjectMaterial> => {
    this.#contentFor(expectedRepoRoot);
    const result = await this.#materials.run(input);
    this.#emit({ collection: "files" });
    return result;
  };
  addProjectImage = async (input: { dataUrl: string }, expectedRepoRoot: string) => {
    const image = await this.#contentFor(expectedRepoRoot).addImage(input);
    this.#emit({ collection: "files" });
    return image;
  };
  readProjectImage = (path: string, expectedRepoRoot: string) =>
    this.#contentFor(expectedRepoRoot).readImage(path);
  readRunFile = (runId: string, path: string) =>
    readTimelineFile(this.#store.events.get(runId) ?? [], path);
  gitBranches = (): Promise<readonly GitBranch[]> => history.gitBranches(this.repoRoot);
  gitCommits = (limit?: number, head?: string): Promise<readonly GitCommit[]> =>
    history.gitCommits(this.repoRoot, limit, head);
  gitCommitChanges = (hash: string): Promise<readonly GitCommitChange[]> =>
    history.gitCommitChanges(this.repoRoot, hash);
  fileHistory = (path: string, expectedRepoRoot?: string): Promise<readonly FileHistoryEntry[]> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return files.fileHistory(this.#deps, path);
  };
  /** The file as one commit left it; the path is checked the way a live read is. */
  readFileAt = (path: string, ref: string, expectedRepoRoot?: string): Promise<string> => {
    this.#expectRepoRoot(expectedRepoRoot);
    files.safePath(this.#deps, path);
    return showFile(this.repoRoot, ref, path);
  };
  openInTerminal = (runId: string): Promise<void> => files.openInTerminal(this.#deps, runId);

  // ── the repository as an object (32 §9) ──────────────────────────────
  remoteUrl = (): Promise<string | null> => remoteUrl(this.repoRoot);
  workspaceUsage = async (expectedRepoRoot?: string): Promise<WorkspaceUsage> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return workspaces.usage(this.#scope);
  };
  cleanWorkspaces = async (expectedRepoRoot?: string) => {
    this.#expectRepoRoot(expectedRepoRoot);
    return this.#previews.withCleanupGuard((isLeased) =>
      this.#engine.cleanWorkspaces(() => workspaces.clean(this.#scope, isLeased)),
    );
  };
  restoreWorkspace = async (
    workspaceId: string,
    expectedCommit: string,
    expectedRepoRoot: string,
  ) => {
    this.#expectRepoRoot(expectedRepoRoot);
    return this.#previews.withCleanupGuard((isLeased) =>
      this.#engine.cleanWorkspaces(() =>
        workspaces.restore(this.#scope, workspaceId, expectedCommit, isLeased),
      ),
    );
  };

  // ── lightweight tree blackboard ──────────────────────────────────────
  boardEntries = async (query?: BoardReadQuery): Promise<BoardReadResult> =>
    this.#store.boardEntries(query);
  postBoardEntry = async (input: BoardPostInput): Promise<BoardEntry> =>
    this.#store.postBoardEntry(input);
  boardClaims = async (channelId?: string): Promise<readonly BoardClaim[]> =>
    this.#store.boardClaims(channelId);
  claimBoardPaths = async (input: BoardClaimInput): Promise<BoardClaim> =>
    this.#store.claimBoardPaths(input);
  releaseBoardClaim = async (runId: string): Promise<void> => {
    this.#store.releaseBoardClaim(runId);
  };
}

/**
 * The compiled MCP shim: beside this module when everything is bundled into
 * one directory (the desktop build), else in the coordination context's
 * output next door (`dist/coordination/mcp-stdio.js`).
 */
function defaultShimPath(): string {
  const packaged = packagedResourcePath("mcp-stdio.js");
  if (packaged) return packaged;
  const beside = join(import.meta.dirname, "mcp-stdio.js");
  if (existsSync(beside)) return beside;
  return join(import.meta.dirname, "..", "coordination", "mcp-stdio.js");
}

function envMs(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}
