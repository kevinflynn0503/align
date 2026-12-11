import type { WorkAssignee, ProjectPerson } from "@align/contracts";
import type { ProjectTemplateOptions, Project } from "@align/contracts";
import type {
  AgentPatch,
  Annotation as HostAnnotation,
  AppChannelBinding,
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardEntryKind,
  BoardPostInput,
  BoardReadQuery,
  BoardReadResult,
  BoardScopeType,
  ChannelPin,
  ChannelPinInput,
  ContextResource,
  GlobalMemoryItem,
  Host,
  ImportDshPluginResult,
  InboxItem,
  PersonalAppBridgeContext,
  PersonalAppBridgeRequest,
  PersonalAppBridgeResponse,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
  TurnAttachment,
  TurnOptions,
  UnderstandingSection,
} from "@align/contracts";
import type { QueryClient } from "@tanstack/react-query";

import type { TurnOverride } from "../shell/turn-override.js";
import type {
  Agent,
  Annotation,
  Attention,
  Item,
  ItemTable,
  RecentProject,
  Runtime,
  Task,
  TaskStatus,
  TreeNode,
  WorkspaceUsage,
} from "../data/model.js";

import type {
  Location,
  Nav,
  NavigateOptions,
  Panel,
  TaskView,
  UiNavigation,
  UiPatch,
  UiState,
  WindowMode,
  WorkbenchRoute,
} from "./ui.js";

export type {
  Location,
  Nav,
  NavigateOptions,
  Panel,
  Tab,
  TaskView,
  UiState,
  WindowMode,
  WorkbenchRoute,
} from "./ui.js";
export type {
  AppChannelBinding,
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardEntryKind,
  BoardPostInput,
  BoardReadQuery,
  BoardReadResult,
  BoardScopeType,
  ChannelPin,
  ChannelPinInput,
  ContextResource,
  GlobalMemoryItem,
  PersonalAppPermission,
  PersonalAppSlot,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
} from "@align/contracts";

export const TABLE_FOR: { [K in "reqs" | "bugs"]: string } = { reqs: "requirements", bugs: "bugs" };

export interface Data {
  people: readonly ProjectPerson[];
  ready: boolean;
  /** True until the project query answers; the shell shows nothing at all before that. */
  booting: boolean;
  /** Last message the Host failed with, for screen-level error states. */
  lastError: string | null;
  /** Task ids in the order the current screen shows them, for j/k. */
  order: string[];
  project: {
    id: string;
    name: string;
    repoRoot: string;
    /** The `.work` definition: which kinds of work exist, their states, and what may hang where. */
    workTypes?: readonly import("../data/model.js").WorkType[];
    checks: string[];
    defaultProvider: string;
    coordinatorId: string | null;
    /** Language of everything the Host authors for agents and people. */
    language: "zh" | "en";
    /** Execution knobs of 32 §10.1; absent = the Host's defaults. */
    turnIdleTimeoutMin?: number;
    runMaxHours?: number;
    maxParallelRuns?: number;
    baseBranch?: string;
    mergeStrategy?: "ff" | "merge" | "squash";
    /** Commands run once in every new worktree before the first turn (32 §10.1). */
    setup?: string[];
    /** The `planning:` block of project.yaml; read it through `resolvePlanning`. */
    planning?: import("@align/contracts").PlanningPatch;
    /** `git remote get-url origin`; `null` when there is none, absent before it is known. */
    remoteUrl?: string | null;
  } | null;
  /**
   * What the window shows: `none` (no project), `guide` or `workbench`. Only an
   * explicit action changes it — adding a new project, leaving or restarting the
   * guide — never what a project's data happens to look like (flow-audit §2).
   */
  windowMode: WindowMode;
  /** `windowMode === "guide"`: the guided flow owns the whole window (32 §12.1). */
  onboarding: boolean;
  /** The open project has no Agent yet; the workbench offers to configure it. */
  unconfigured: boolean;
  /** Repositories opened before, newest first (32 §9). */
  recents: RecentProject[];
  /** Whether the platform can show a folder picker; the browser build cannot. */
  canPickDirectory: boolean;
  agents: Agent[];
  /** The machine's runtimes with their last probe (32 §5.3). */
  runtimes: Runtime[];
  nodes: TreeNode[];
  tasks: Task[];
  tables: ItemTable[];
  reqs: Item[];
  bugs: Item[];
  attention: Attention[];
  annotations: Annotation[];
  contextResources: readonly ContextResource[];
  /** Every registered resource's path, for `@` references and file links. */
  filePaths: string[];
  /** Pinned docs, links, and apps on each channel's Feishu-style top bar. */
  channelPins: readonly ChannelPin[];
  /** User-global personal apps and their channel tags. */
  personalApps: readonly PersonalAppView[];
  /** User-global and project-tagged memory items. */
  globalMemories: readonly GlobalMemoryItem[];
  /** Structured blackboard entries for the active project. */
  boardEntries: readonly BoardEntry[];
  /** Active file/path claims reported by live Runs on the blackboard. */
  boardClaims: readonly BoardClaim[];
}

export interface Actions {
  runtimeMcp(runtimeId: string): Promise<import("@align/contracts").RuntimeMcpDiscovery>;
  agentMcp(agentId: string): Promise<import("@align/contracts").AgentMcpView>;
  setAgentMcp(
    agentId: string,
    config: import("@align/contracts").AgentMcpConfig,
    revision: string,
  ): Promise<import("@align/contracts").AgentMcpView>;
  mcpServers(): Promise<readonly import("@align/contracts").McpServerRegistration[]>;
  saveMcpServer(
    input: import("@align/contracts").McpServerInput,
  ): Promise<readonly import("@align/contracts").McpServerRegistration[]>;
  removeMcpServer(
    serverId: string,
    revision: string,
  ): Promise<readonly import("@align/contracts").McpServerRegistration[]>;
  checkMcpServer(
    target: import("@align/contracts").McpTarget,
  ): Promise<import("@align/contracts").McpCheckResult>;
  /**
   * A screen, view, or file changes the current tab by default; callers can
   * explicitly reuse an existing place or open a new tab with `tab`/`newTab`.
   * A drawer opens in the current tab.
   */
  go(nav: Nav, options?: NavigateOptions): void;
  setView(v: TaskView): void;
  openView(v: TaskView, options?: NavigateOptions): void;
  open(panel: Panel, options?: NavigateOptions): void;
  close(): void;
  /**
   * Jump to any location, e.g. from the tab strip or a search result. The
   * function form is read against the tab the move lands in, so "keep the
   * view unless it is the tree" holds in a reused tab too.
   */
  navigate(
    location: Partial<Location> | ((current: Location) => Partial<Location>),
    options?: NavigateOptions,
  ): void;
  select(id: string | null): void;
  /** Screens publish the task ids they render, top to bottom, so j/k can walk them. */
  setOrder(ids: string[]): void;
  /** Re-fetch everything after a Host failure. */
  retry(): void;
  openFile(path: string, options?: NavigateOptions): void;
  openNewTask(node?: string, draft?: string, assignee?: string | null): void;
  closeNewTask(): void;
  /** Persist the project's guide dismissal and leave the guide for the workbench. */
  finishOnboarding(): Promise<void>;
  /** Set the unsent text of one conversation (`draftKeys`); it survives reloads, per window. */
  setDraft(key: string, text: string): void;
  /** Re-enter the guided first-run flow without deleting project files or Agents. */
  restartOnboarding(): Promise<void>;
  /**
   * `expectedContent` is the bytes this editor last saw on disk. The Host
   * compares them under its write lock and answers `FILE_CONTENT_CONFLICT`
   * instead of dropping a concurrent edit, so leaving it out is a
   * last-writer-wins write — correct only for a file this caller just created.
   */
  writeFile(path: string, content: string, expectedContent?: string): Promise<void>;
  readFile(path: string): Promise<string>;
  readContextAsset(path: string): Promise<string>;
  addAnnotation(file: string, quote: string, comment: string): void;
  removeAnnotation(id: string): void;
  annotationToTask(id: string): void;
  dispatch(taskId: string, agentId?: string, options?: TurnOverride): Promise<boolean>;
  /**
   * Ask for one of the five execution statuses. It is sent to the Host as
   * `status`, which the Host translates into the state this project declares
   * for it — the UI does not hold the declaration and does not translate.
   */
  setStatus(taskId: string, status: TaskStatus): void;
  stop(taskId: string): void;
  /** Stop any live Run directly by its Run id (coordinator, channel, or task). */
  stopRun(runId: string): void;
  merge(taskId: string): Promise<boolean>;
  reject(taskId: string, reason: string): Promise<boolean>;
  assign(taskId: string, agentId: string | null): void;
  updateTask(
    taskId: string,
    patch: Partial<
      Pick<
        Task,
        | "title"
        | "goal"
        | "acceptance"
        | "node"
        | "parent"
        | "assignee"
        | "workState"
        | "ownerLabel"
      >
    >,
  ): Promise<boolean>;
  /** Drag a task onto another node in the tree: it changes which node owns it. */
  moveTask(taskId: string, nodeId: string): void;
  /** `withContents` takes the task's subtasks along; without it a task with subtasks is refused. */
  deleteTask(taskId: string, options?: { withContents?: boolean }): void;
  addSubtask(parentId: string, title: string): void;
  /** Opens the task's git worktree in the platform terminal (desktop only). */
  openTerminal(taskId: string): void;
  copy(text: string): void;
  updateItem(list: "reqs" | "bugs" | string, id: string, patch: { [key: string]: string }): void;
  addItem(list: "reqs" | "bugs" | string, values?: { [key: string]: string }): void;
  deleteItem(list: "reqs" | "bugs" | string, id: string): void;
  itemToTask(list: "reqs" | "bugs" | string, id: string): void;
  /** Change a record table's title or columns; the Host rewrites the CSV/YAML. */
  saveTableSchema(
    tableId: string,
    title: string,
    columns: ItemTable["columns"],
    renames?: { [oldKey: string]: string },
  ): void;
  say(taskId: string, text: string, options?: TurnOverride): void;
  /** Send one coordinator turn; false means the Host rejected it before a Run was opened. */
  askCoordinator(
    text: string,
    options?: TurnOverride,
    onError?: (message: string) => void,
  ): Promise<boolean>;
  acceptPlan(inboxId: string): Promise<boolean>;
  /** Answer a pending item; an `assign` item takes an agent id. */
  resolve(attentionId: string, answer: string): Promise<boolean>;
  /** Undo one write the coordinator made in this conversation (32 §8.2). */
  revertChange(changeId: string): Promise<boolean>;
  /** The person rewrites one section of 共同理解; the front desk re-aligns to it. */
  updateUnderstanding(areaId: string | null, section: UnderstandingSection, text: string): void;
  /** Continue the task's interrupted run (32 §11.4). */
  resumeRun(taskId: string): void;
  /**
   * One write for a new task. `node` is where it hangs — a node, or a task it
   * becomes a subtask of. When the new task was opened from a margin note, the
   * note is linked to it. Resolves to the new task's id, or `null` when the
   * Host refused (the failure is already toasted).
   */
  createTask(input: {
    title: string;
    node: string;
    goal?: string;
    acceptance?: string;
    /** The Agent that owns it; `null` leaves it to the node's owner. */
    assignee?: WorkAssignee | null;
    workType?: string;
    workState?: string;
    ownerLabel?: string;
  }): Promise<string | null>;
  /**
   * Create or rewrite a node. Resolves to the node's id, or `null` when the
   * Host refused (the failure is already toasted).
   */
  saveNode(input: {
    id?: string;
    title: string;
    parent: string | null;
    owner: WorkAssignee | null;
    replaceOwner?: true;
    summary: string;
    paths?: string[];
    /** Registered documents; what is passed replaces what was stored. */
    docs?: string[];
    workType?: string;
    workState?: string;
    ownerLabel?: string;
    /** Acceptance lines, newline-joined; what is passed replaces what was stored. */
    acceptance?: string;
    /** Persisted channel execution switches. */
    policy?: import("@align/contracts").ChannelExecutionPolicy;
  }): Promise<string | null>;
  /** Deletes the node with everything under it (sub-nodes, tasks); true once the Host did. */
  deleteNode(id: string): Promise<boolean>;
  /**
   * `runtime` is the truth about what drives the Agent; when given, `provider`
   * is derived from it (32 §6.1). Callers that only know `provider` keep the
   * Agent's stored runtime. Resolves after saving and reading back the Agent
   * and project binding; a refused write returns null and retains lastError.
   */
  saveAgent(
    input: {
      id?: string;
      name: string;
      description?: string;
      avatar?: import("@align/contracts").AgentAvatarConfig | null;
      envRefs?: Readonly<Record<string, string>>;
      /** Left out when `runtime` is given: the runtime decides the provider word. */
      provider?: Agent["provider"];
      runtime?: string;
      role?: Agent["role"];
      mcp?: import("@align/contracts").AgentMcpConfig;
      disabledRuntimeSkills?: readonly import("@align/contracts").NativeSkillRef[];
      skills?: string[];
      model: string;
      instructions?: string;
      isolation?: "worktree" | "shared";
      effort?: Agent["effort"];
      serviceTier?: string;
      maxConcurrent?: number;
      archived?: boolean;
    },
    options?: { coordinator?: boolean; expectedRepoRoot?: string },
  ): Promise<string | null>;
  /**
   * Saves each member as a worktree-isolated Agent and makes it the owner of the channels
   * listed in `channelIds`. Resolves with the saved Agents after reading them back; a refused
   * write returns an empty list and retains lastError.
   */
  createChannelAgents(
    members: {
      id?: string;
      name: string;
      role: "worker" | "reviewer";
      runtime: string;
      model: string;
      effort: string;
      channelIds: string[];
    }[],
  ): Promise<import("@align/contracts").Agent[]>;
  /**
   * Shows the listed built-in apps in this project's sidebar and hides the other two.
   * Resolves once the saved navigation reads back; false when the Host cannot save it.
   */
  setAppsVisible(ids: ("notes" | "memories" | "ui-kit")[]): Promise<boolean>;
  /** Change some fields of one Agent; the Host merges them onto the file as it is now. */
  updateAgent(id: string, patch: AgentPatch): Promise<void>;
  updateProject(patch: {
    name?: string;
    checks?: string[];
    defaultProvider?: string;
    coordinatorId?: string | null;
    language?: "zh" | "en";
    turnIdleTimeoutMin?: number;
    runMaxHours?: number;
    maxParallelRuns?: number;
    baseBranch?: string;
    mergeStrategy?: "ff" | "merge" | "squash";
    setup?: string[];
    planning?: import("@align/contracts").PlanningPatch;
  }): Promise<boolean>;
  /**
   * Really run the CLIs' probes (all, or the given runtime ids); resolves when
   * the list is fresh. `silent` leaves the toast out, for a screen that probes
   * on its own rather than because someone asked.
   */
  probeRuntimes(ids?: string[], options?: { silent?: boolean }): Promise<Runtime[] | null>;
  /** The user's own path for a runtime's binary; `null` clears it. */
  setRuntimeBinary(id: string, path: string | null): void;
  /** The user's environment variables for a runtime's CLI, replaced whole; `null` clears them. */
  setRuntimeEnv(id: string, env: { [name: string]: string } | null): void;
  pickAndOpenProject(): void;
  /** The native folder picker; `null` when it was cancelled or there is none. */
  pickDirectory(): Promise<string | null>;
  openProject(repoRoot: string, options?: ProjectTemplateOptions): void;
  /** Takes a repository off the recent list (files stay); forgetting the open one closes it. */
  forgetProject(repoRoot: string): Promise<boolean>;
  /**
   * `git init` a plain directory and open it. What the first-run screen and
   * the switcher offer when `openProject` said "not a Git repository".
   */
  initAndOpenProject(dir: string, options?: ProjectTemplateOptions): void;
  /** Clone `url` into `dir` and open the checkout that appears. */
  cloneAndOpenProject(url: string, dir: string, options?: ProjectTemplateOptions): void;
  /** Second desktop window on another repository; no-op outside Electron. */
  openProjectWindow(repoRoot: string): void;
  /**
   * Pick a directory and open it. Answers with the directory and whether the
   * open failed, so the caller can offer `git init` on a plain folder.
   */
  openPickedProject(
    options?: ProjectTemplateOptions,
    directory?: string,
  ): Promise<{ dir: string; failed: boolean } | null>;
  /** Dispatch every `todo` task under a node, subtree included, one after another. */
  dispatchNode(nodeId: string): Promise<void>;
  /** The `todo` tasks `dispatchNode` would send, so a row can count them. */
  pendingUnder(nodeId: string): Task[];
  /** What the worktrees and Run directories cost; `null` where the Host cannot say. */
  workspaceUsage(): Promise<WorkspaceUsage | null>;
  /** Remove integrated checkouts while retaining work records and execution history. */
  cleanWorkspaces(): Promise<void>;
  restoreWorkspace(workspaceId: string, expectedCommit: string): Promise<boolean>;
  setRoute(route: WorkbenchRoute, options?: NavigateOptions): void;
  saveChannelPin(input: ChannelPinInput): Promise<ChannelPin | null>;
  removeChannelPin(pinId: string): Promise<void>;
  savePersonalApp(input: SavePersonalAppInput): Promise<PersonalAppView | null>;
  importDshPlugin(sourceDir: string): Promise<ImportDshPluginResult | null>;
  removePersonalApp(appId: string): Promise<boolean>;
  setPersonalAppChannels(
    appId: string,
    projectId: string,
    channelIds: readonly string[],
  ): Promise<AppChannelBinding | null>;
  setPersonalAppChannels(
    appId: string,
    channelIds: readonly string[],
  ): Promise<AppChannelBinding | null>;
  pluginApiCatalog(): Promise<PluginRuntimeApiCatalog | null>;
  /**
   * One `window.alignApp` call from a mounted app, answered by the Host, which
   * enforces the app's permissions; a Host without the bridge refuses it.
   */
  personalAppRequest(
    appId: string,
    request: PersonalAppBridgeRequest,
    context?: PersonalAppBridgeContext,
  ): Promise<PersonalAppBridgeResponse>;
  /**
   * Ask the coordinator to build or change a personal app through the
   * `app_inspect` → `app_save` → `app_pin` commands; `app` is the one being edited.
   */
  askCreatorAgent(prompt: string, app: PersonalAppView | null): Promise<boolean>;
  saveGlobalMemory(input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem | null>;
  removeGlobalMemory(memoryId: string): Promise<void>;
  /** The first visit to memories leaves one example card, once; later calls do nothing. */
  seedStarterMemory(card: { title: string; body: string }): Promise<void>;
  postBoardEntry(input: BoardPostInput): Promise<BoardEntry | null>;
  claimBoardPaths(input: BoardClaimInput): Promise<BoardClaim | null>;
  releaseBoardClaim(runId: string): Promise<void>;
  toast(msg: string): void;
}

export interface Helpers {
  agentById(id: string | WorkAssignee | null | undefined): Agent | undefined;
  nodeById(id: string): TreeNode | undefined;
  ownerOf(t: { assignee?: WorkAssignee | null | undefined; node: string }): {
    assignment: WorkAssignee | null;
    label: string;
    agent: Agent | undefined;
    inherited: boolean;
  };
  nodePath(id: string): string[];
  taskById(id: string): Task | undefined;
  /** Files the Host hands the Agent along with a task in this node, root first. */
  contextFiles(nodeId: string): string[];
}

export type Store = UiState &
  Data &
  Actions & {
    route: WorkbenchRoute;
    helpers: Helpers;
    navigation: UiNavigation;
    viewMemory: import("./view-state.js").ViewMemory;
    /** The draft of the conversation this window is showing: the guide's in the guide, else the coordinator's. */
    chatDraft: string;
    /** Writes `chatDraft`'s conversation. */
    setChatDraft(text: string): void;
  };

/**
 * What every action factory is handed. `raw` is the small part of the Host's
 * own shape that no view model carries: a proposal to accept verbatim and an
 * annotation to write back unchanged.
 */
export interface ActionCtx {
  host: Host;
  client: QueryClient;
  /** Makes another project current (see `ProjectScope.switchProject`); every open goes through it. */
  switchProject<T extends Project>(open: () => Promise<T>): Promise<T>;
  ui: UiState;
  data: Omit<Data, "order">;
  helpers: Helpers;
  raw: { inbox: readonly InboxItem[]; annotations: readonly HostAnnotation[] };
  patch(p: UiPatch, options?: NavigateOptions): void;
  /** Runs one Host command, clears or records `lastError`, and toasts `ok` on success. */
  run(work: () => Promise<unknown>, ok?: string): Promise<void>;
  /**
   * The one step after something was deleted: a standalone detail tab closes
   * the way `close()` does, anything else drops the open panel. `landing`
   * replaces both when the deleted thing was the screen itself.
   */
  afterDelete(landing?: UiPatch): void;
  toast(message: string): void;
}

/** A composer override becomes Host TurnOptions; nothing is sent when nothing was chosen. */
export function turn(o?: TurnOverride): TurnOptions | undefined {
  if (!o || (o.model === undefined && o.effort === undefined && !o.attachments?.length))
    return undefined;
  const out: { model?: string; effort?: string; attachments?: readonly TurnAttachment[] } = {};
  if (o.model !== undefined) out.model = o.model;
  if (o.effort !== undefined) out.effort = o.effort;
  if (o.attachments?.length) out.attachments = o.attachments;
  return out;
}
