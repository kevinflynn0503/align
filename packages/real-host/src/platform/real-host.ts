import { projectTemplates } from "../work/project-templates.js";
import type { ProjectTemplateOptions } from "@align/contracts";
import type {
  Agent,
  Annotation,
  Area,
  BoardClaim,
  BoardReadQuery,
  BoardReadResult,
  ChannelPin,
  Change,
  ContextResource,
  FileEntry,
  FileHistoryEntry,
  RepoKind,
  RepoConversations,
  GitBranch,
  GitCommit,
  GitCommitChange,
  Host,
  HostCallSurface,
  HostMethod,
  InboxItem,
  PersonalAppBridgeContext,
  PersonalAppBridgeRequest,
  PersonalAppBridgeResponse,
  Project,
  RecentProject,
  Review,
  Run,
  TimelineEvent,
  Table,
  Task,
  Workspace,
  WorkspaceUsage,
  PreviewCloseReceipt,
  PreviewOpenInput,
  PreviewSession,
  PlatformDiagnostics,
} from "@align/contracts";
import { hostText } from "@align/contracts";
import { canonicalRoot } from "../work/store/project-registry.js";

import { COLLECTIONS } from "./wiring.js";
import { HostCore, type HostCoreOptions } from "./host-core.js";
import type { ProjectHost } from "./project-host.js";

export type RealHostOptions = HostCoreOptions;

/**
 * Named calls a session hands to whichever project it is on, unchanged. The
 * constraint on `forwardCalls` is what makes the list safe: a name whose
 * `ProjectHost` signature is not the one `Host` declares is a `tsc` error here,
 * not a forward that quietly accepts the wrong arguments. Anything that reads
 * before a project is open, belongs to the core, or does work of its own stays
 * written out below.
 */
const PROJECT_CALLS = [
  "projectPeople",
  "createProjectPerson",
  "updateProjectPerson",
  "taskTimeline",
  "proposeTree",
  "acceptProposal",
  "readOnboarding",
  "saveOnboarding",
  "importOnboarding",
  "bootstrapOnboarding",
  "refreshOnboarding",
  "updateProject",
  "projectConfiguration",
  "saveProjectNavigation",
  "createTask",
  "deleteTask",
  "deleteArea",
  "updateTask",
  "saveArea",
  "mcpServers",
  "runtimeMcp",
  "saveMcpServer",
  "removeMcpServer",
  "checkMcpServer",
  "agentMcp",
  "setAgentMcp",
  "saveAgent",
  "updateAgent",
  "usageSummary",
  "agentActivitySnapshot",
  "agentActivityHistory",
  "skillCatalog",
  "runtimeSkills",
  "skillLibrary",
  "addSkill",
  "previewSkillUpdate",
  "applySkillUpdate",
  "rollbackSkill",
  "removeSkill",
  "skillFile",
  "revertAlignChange",
  "saveTable",
  "saveRow",
  "deleteRow",
  "rowToTask",
  "saveAnnotation",
  "deleteAnnotation",
  "saveChannelPin",
  "removeChannelPin",
  "createCanvas",
  "renameCanvas",
  "deleteCanvas",
  "unregisterContext",
  "registerContext",
  "repoFilePaths",
  "readProjectContent",
  "writeProjectContent",
  "listProjectNotes",
  "createProjectCanvas",
  "renameProjectNote",
  "deleteProjectNote",
  "importProjectMaterial",
  "addProjectImage",
  "readProjectImage",
  "readRunFile",
  "publishConversationResult",
  "listConversationResults",
  "readContentVersion",
  "captureContentVersion",
  "listContentVersions",
  "workMaterials",
  "supervisionSnapshot",
  "adoptContentVersion",
  "dispatch",
  "resumeRun",
  "say",
  "resolveInbox",
  "understanding",
  "updateUnderstanding",
  "merge",
  "recheckReview",
  "reject",
  "previewStatus",
  "readFile",
  "writeFile",
  "openInTerminal",
  "cleanWorkspaces",
  "restoreWorkspace",
  "postBoardEntry",
  "claimBoardPaths",
  "releaseBoardClaim",
] as const;

/** Named calls that belong to the core's long-lived state, not to a project. */
const CORE_CALLS = [
  "runtimes",
  "probeRuntimes",
  "setRuntimeBinary",
  "setRuntimeEnv",
  "recentProjects",
  "suggestedRepositories",
  "frontDesk",
  "saveFrontDesk",
  "frontDeskConversation",
  "projectChannels",
  "initRepository",
  "cloneRepository",
  "personalApps",
  "savePersonalApp",
  "importDshPlugin",
  "removePersonalApp",
  "setPersonalAppChannels",
  "pluginApiCatalog",
  "globalMemories",
  "saveGlobalMemory",
  "removeGlobalMemory",
  "seedStarterMemory",
] as const;

/**
 * The `Host` methods `T` can stand in for: it declares the name, and with the
 * signature `Host` gives it. A name that fails either test drops out, so it no
 * longer satisfies the constraint below and the list that named it fails to
 * compile.
 */
type ForwardableFrom<T> = {
  [K in HostMethod]: K extends keyof T ? (T[K] extends NonNullable<Host[K]> ? K : never) : never;
}[HostMethod];

/** One layer's pure forwards, from the one method list rather than by hand. */
function forwardCalls<T, K extends ForwardableFrom<T>>(
  methods: readonly K[],
  target: () => T,
): Pick<HostCallSurface, K> {
  const surface: Record<string, unknown> = {};
  for (const method of methods)
    surface[method] = (...args: unknown[]) =>
      (target() as Record<string, (...a: unknown[]) => unknown>)[method]!(...args);
  return surface as Pick<HostCallSurface, K>;
}

/**
 * The shipping Host (docs/product/32 §3) as one client sees it: a session onto
 * a `HostCore`. The core holds the open repositories; a session holds which of
 * them this window, CLI or RPC connection is looking at, and forwards that
 * project's changes to its own listeners. `new RealHost()` builds a core of
 * its own, so a single-project embedder (the Electron `inproc` mode, a test)
 * still gets the whole Host in one object.
 *
 * The pure forwards are generated in the constructor from `PROJECT_CALLS` and
 * `CORE_CALLS`; what is written out below is what is not a pure forward. The
 * two sets are disjoint on purpose — field initialisers run before the
 * constructor body, so a generated name would win over a written one. Because
 * the generated members live on the instance, the exported `RealHost` is this
 * class's instance type intersected with them, and `_RealHostIsAHost` below is
 * what `implements Host` used to say.
 */
class HostSession {
  readonly #core: HostCore;
  /** A core we made ourselves is ours to close; a shared one outlives us. */
  readonly #ownsCore: boolean;
  readonly #offCore: () => void;
  readonly #listeners = new Set<(change: Change) => void>();
  readonly stateDir: string;
  #current: ProjectHost | null = null;
  #openEpoch = 0;
  #openingRoot: string | null = null;
  #closed = false;
  #offProject: (() => void) | null = null;
  readonly #previewSessions = new Set<string>();

  constructor(source: HostCore | RealHostOptions = {}) {
    const shared = source instanceof HostCore;
    this.#core = shared ? source : new HostCore(source);
    this.#ownsCore = !shared;
    this.stateDir = this.#core.stateDir;
    this.#offCore = this.#core.subscribe((change) => this.#emit(change));
    Object.assign(
      this,
      forwardCalls(PROJECT_CALLS, () => this.#p),
      forwardCalls(CORE_CALLS, () => this.#core),
    );
  }

  /** The repositories behind this session; several sessions share one core. */
  get core(): HostCore {
    return this.#core;
  }

  // ── lifecycle ────────────────────────────────────────────────────────
  /**
   * Points this session at `repoRoot`. The core opens the repository or hands
   * back the one it is already serving; the project we were on is only let go
   * of, never closed — the core's idle timer decides that.
   */
  async openProject(repoRoot: string, options?: ProjectTemplateOptions): Promise<Project> {
    if (this.#closed) throw new Error("Host session is closed");
    const root = canonicalRoot(repoRoot);
    // Concurrent requests for one repository join the core's same opening.
    // A rejected template choice must not invalidate its successful peer.
    if (this.#openingRoot !== root) {
      this.#openingRoot = root;
      ++this.#openEpoch;
    }
    const epoch = this.#openEpoch;
    const project = await this.#core.open(repoRoot, options);
    if (this.#closed || epoch !== this.#openEpoch)
      throw new Error("Project selection was superseded or the Host session closed");
    if (this.#current === project) return project.info;
    this.#release();
    this.#current = project;
    project.attach();
    this.#offProject = project.subscribe((change) => this.#emit(change));
    this.#emit({ collection: "project" });
    for (const collection of COLLECTIONS) this.#emit({ collection });
    return project.info;
  }

  #release(): void {
    for (const id of this.#previewSessions)
      void this.#current?.closePreview(id, this.#current.repoRoot).catch(() => undefined);
    this.#previewSessions.clear();
    this.#offProject?.();
    this.#offProject = null;
    this.#current?.detach();
    this.#current = null;
  }

  get #p(): ProjectHost {
    if (!this.#current) throw new Error(hostText(undefined).errors.noProject);
    return this.#current;
  }

  #emit(change: Change): void {
    for (const l of this.#listeners) l(change);
  }

  subscribe(listener: (change: Change) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Runs that are executing or parked on a question, in this session's project. */
  liveRuns(): readonly Run[] {
    return this.#current?.liveRuns() ?? [];
  }

  /**
   * Ends the session. A session on a shared core simply lets its project go;
   * a session that made its own core closes that too, which is what stops the
   * Agent processes and the database of an embedded Host.
   */
  async close(graceMs = 5000): Promise<void> {
    this.#closed = true;
    ++this.#openEpoch;
    this.#release();
    this.#offCore();
    if (this.#ownsCore) await this.#core.close(graceMs);
  }

  /** A run of the open project, or else of the front desk's conversation. */
  stopRun = async (runId: string): Promise<void> => {
    if (this.#current?.liveRuns().some((run) => run.id === runId) || !this.#current)
      return this.#p.stopRun(runId);
    const desk = this.#core.openProjects.find((p) => p.repoRoot === this.#core.deskRoot);
    if (desk?.liveRuns().some((run) => run.id === runId)) return desk.stopRun(runId);
    return this.#p.stopRun(runId);
  };

  // ── conversations: the open project's, or the front desk's ────────────
  /**
   * A window talks to the front desk without leaving its project: a conversation call that
   * names the front desk's root goes to the front desk's own project (architecture.md §1.2).
   */
  async #at(root: string): Promise<ProjectHost> {
    if (canonicalRoot(root) !== this.#core.deskRoot) return this.#p;
    const desk = await this.#core.desk();
    if (!desk) throw new Error("No front desk has been chosen yet");
    return desk;
  }
  listConversations = async (root: string) => (await this.#at(root)).listConversations(root);
  saveConversation = async (
    input: Parameters<ProjectHost["saveConversation"]>[0],
    expectedRevision: string | null,
    root: string,
  ) => (await this.#at(root)).saveConversation(input, expectedRevision, root);
  archiveConversation = async (id: string, archived: boolean, root: string) =>
    (await this.#at(root)).archiveConversation(id, archived, root);
  sendConversation = async (input: Parameters<ProjectHost["sendConversation"]>[0], root: string) =>
    (await this.#at(root)).sendConversation(input, root);
  conversationTimeline = async (id: string, root: string) =>
    (await this.#at(root)).conversationTimeline(id, root);
  conversationTurnInput = async (runId: string, root: string) =>
    (await this.#at(root)).conversationTurnInput(runId, root);

  // ── reads ────────────────────────────────────────────────────────────
  project = async (): Promise<Project | null> => this.#current?.info ?? null;
  platformDiagnostics = async (): Promise<PlatformDiagnostics> =>
    this.#core.diagnostics(this.#current);
  areas = async (): Promise<readonly Area[]> => this.#current?.areas() ?? [];
  tasks = async (): Promise<readonly Task[]> => this.#current?.tasks() ?? [];
  agents = async (): Promise<readonly Agent[]> => this.#current?.agents() ?? [];
  runs = async (): Promise<readonly Run[]> => this.#current?.runs() ?? [];
  workspaces = async (): Promise<readonly Workspace[]> => this.#current?.workspaces() ?? [];
  inbox = async (): Promise<readonly InboxItem[]> => this.#current?.inbox() ?? [];
  reviews = async (): Promise<readonly Review[]> => this.#current?.reviews() ?? [];
  tables = async (): Promise<readonly Table[]> => this.#current?.tables() ?? [];
  annotations = async (expectedRepoRoot?: string): Promise<readonly Annotation[]> =>
    expectedRepoRoot === undefined
      ? (this.#current?.annotations() ?? [])
      : this.#p.annotations(expectedRepoRoot);
  channelPins = async (
    channelId?: string,
    expectedRepoRoot?: string,
  ): Promise<readonly ChannelPin[]> =>
    expectedRepoRoot === undefined
      ? (this.#current?.channelPins(channelId) ?? [])
      : this.#p.channelPins(channelId, expectedRepoRoot);
  personalAppRequest = (
    appId: string,
    request: PersonalAppBridgeRequest,
    context?: PersonalAppBridgeContext,
  ): Promise<PersonalAppBridgeResponse> =>
    this.#core.personalAppRequest(appId, request, context, this.#current);
  boardEntries = async (query?: BoardReadQuery): Promise<BoardReadResult> =>
    this.#current?.boardEntries(query) ?? { entries: [], latestSeq: 0 };
  boardClaims = async (channelId?: string): Promise<readonly BoardClaim[]> =>
    this.#current?.boardClaims(channelId) ?? [];

  runStream = (runId: string): AsyncIterable<TimelineEvent> => this.#p.runStream(runId);

  /** The one template list a Host serves; it is not a project's to answer. */
  projectTemplates = projectTemplates;

  // ── files ────────────────────────────────────────────────────────────
  // Reads answer empty before a project is open, like every other collection;
  // the renderer asks for all of them the moment a window exists.
  listFiles = async (): Promise<readonly FileEntry[]> => this.#current?.listFiles() ?? [];
  repoKind = async (): Promise<RepoKind> => (await this.#current?.repoKind()) ?? "new";
  repoConversations = async (): Promise<readonly RepoConversations[]> =>
    (await this.#current?.repoConversations()) ?? [];
  contextResources = async (expectedRepoRoot?: string): Promise<readonly ContextResource[]> =>
    expectedRepoRoot === undefined
      ? (this.#current?.contextResources() ?? [])
      : this.#p.contextResources(expectedRepoRoot);
  // `ProjectHost.readContextAsset` refuses a stale repo root by throwing before
  // it returns its promise; `async` here is what turns that into the rejection
  // every caller awaits, so this one is not a pure forward.
  readContextAsset = async (path: string, expectedRepoRoot?: string): Promise<string> =>
    this.#p.readContextAsset(path, expectedRepoRoot);
  // A session remembers the previews it opened, so letting go of the project
  // closes them; that bookkeeping is why these two are not pure forwards.
  openPreview = async (
    input: PreviewOpenInput,
    expectedRepoRoot: string,
  ): Promise<PreviewSession> => {
    const session = await this.#p.openPreview(input, expectedRepoRoot);
    this.#previewSessions.add(session.id);
    return session;
  };
  closePreview = async (
    sessionId: string,
    expectedRepoRoot: string,
  ): Promise<PreviewCloseReceipt> => {
    const receipt = await this.#p.closePreview(sessionId, expectedRepoRoot);
    this.#previewSessions.delete(sessionId);
    return receipt;
  };
  gitBranches = async (): Promise<readonly GitBranch[]> => this.#current?.gitBranches() ?? [];
  gitCommits = async (limit?: number, head?: string): Promise<readonly GitCommit[]> =>
    this.#current?.gitCommits(limit, head) ?? [];
  gitCommitChanges = async (hash: string): Promise<readonly GitCommitChange[]> =>
    this.#current?.gitCommitChanges(hash) ?? [];
  fileHistory = async (
    path: string,
    expectedRepoRoot?: string,
  ): Promise<readonly FileHistoryEntry[]> =>
    expectedRepoRoot === undefined
      ? (this.#current?.fileHistory(path) ?? [])
      : this.#p.fileHistory(path, expectedRepoRoot);
  readFileAt = async (path: string, ref: string, expectedRepoRoot?: string): Promise<string> =>
    expectedRepoRoot === undefined
      ? (this.#current?.readFileAt(path, ref) ?? "")
      : this.#p.readFileAt(path, ref, expectedRepoRoot);

  // ── recents and repositories: the core's, not a project's ────────────
  /**
   * Takes a repository off the recent list. When it is the one this session is
   * on, the session lets it go (the core's idle timer closes it) and announces
   * the change, so the window falls back to the open-a-project screen.
   */
  forgetProject = async (repoRoot: string): Promise<readonly RecentProject[]> => {
    const releasing = this.#current?.repoRoot === canonicalRoot(repoRoot);
    if (releasing) {
      this.#openingRoot = null;
      ++this.#openEpoch;
      this.#release();
    }
    const remaining = await this.#core.forgetProject(repoRoot);
    if (releasing) {
      this.#emit({ collection: "project" });
      for (const collection of COLLECTIONS) this.#emit({ collection });
    }
    return remaining;
  };
  remoteUrl = async (): Promise<string | null> => this.#current?.remoteUrl() ?? null;
  /** What the open project's worktrees and Run directories cost on disk. */
  workspaceUsage = async (expectedRepoRoot?: string): Promise<WorkspaceUsage> =>
    this.#current?.workspaceUsage(expectedRepoRoot) ?? {
      worktrees: [],
      runs: { bytes: 0, runs: 0 },
    };
}

/** One client's session on the Host: its own members plus the generated calls. */
export type RealHost = HostSession &
  Pick<HostCallSurface, (typeof PROJECT_CALLS)[number] | (typeof CORE_CALLS)[number]>;

export const RealHost: new (source?: HostCore | RealHostOptions) => RealHost =
  HostSession as unknown as new (source?: HostCore | RealHostOptions) => RealHost;

/** The shipping Host implements every named call, including optional capabilities in Host. */
type Assert<T extends true> = T;
type _RealHostIsAHost = Assert<RealHost extends Host & HostCallSurface ? true : false>;
