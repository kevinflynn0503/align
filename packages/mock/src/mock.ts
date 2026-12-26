import {
  classifyRepoFiles,
  onboardingFirstWorkValid,
  isProjectContentPath,
  workIsClosed,
  type ProjectChannel,
} from "@align/contracts";
import type {
  PreviewCloseReceipt,
  PreviewOpenInput,
  PreviewSession,
  PreviewStatus,
} from "@align/contracts";
import type { ExecutionAssignee, Host as PeopleHost } from "@align/contracts";
import { MockPeople } from "./people.js";
import { agentMcpConfig, mcpRegistration, retitleProjectNote, runtimeIdOf } from "@align/contracts";
import type { ProjectNote } from "@align/contracts";
import type {
  ApplySkillUpdateInput,
  SkillAddInput,
  SkillAddResult,
  SkillApplyUpdateResult,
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
} from "@align/contracts";
import { mockAgentActivitySnapshot, mockAgentActivityHistory } from "./agent-activity.js";
import { MockOnboarding } from "./onboarding.js";
import type {
  SaveOnboardingInput,
  ImportOnboardingInput,
  BootstrapOnboardingInput,
} from "@align/contracts";
import type { AgentActivityQuery, AgentActivityHistoryQuery } from "@align/contracts";
import { builtinSkillFile, mockSkillCatalog } from "./skills.js";
import type { ProjectTemplateOptions } from "@align/contracts";
import {
  initializeDevelopment,
  initializeResearch,
  mockTemplates,
  researchConfiguration,
} from "./project-templates.js";
import { withDependencies } from "./dependencies.js";
import { MockContentVersions } from "./content-versions.js";
import { MockConversations } from "./conversations.js";
import type {
  Agent,
  AgentInput,
  AgentPatch,
  UsageRange,
  UsageSummary,
  Annotation,
  AnnotationInput,
  AppChannelBinding,
  Area,
  AreaInput,
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardPostInput,
  BoardReadQuery,
  BoardReadResult,
  Change,
  ChannelPin,
  ChannelPinInput,
  ContextResource,
  FileEntry,
  FileHistoryEntry,
  RepoKind,
  RepoConversations,
  GlobalMemoryItem,
  Host,
  ImportDshPluginResult,
  InboxItem,
  PersonalAppBridgeContext,
  PersonalAppBridgeRequest,
  PersonalAppBridgeResponse,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  Project,
  ProjectPatch,
  RecentProject,
  FrontDeskConfig,
  SuggestedRepository,
  Review,
  RowInput,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
  TableInput,
  Run,
  TimelineEvent,
  RuntimeInfo,
  Table,
  TableRow,
  Task,
  TaskInput,
  TaskPatch,
  TreeProposal,
  TurnAttachment,
  TurnOptions,
  Workspace,
  WorkspaceUsage,
  Understanding,
  UnderstandingSection,
  ImportedProjectMaterial,
  ProjectMaterialImportInput,
  ProjectMaterialSource,
  ProjectConfiguration,
  ProjectNavigationId,
  SaveProjectNavigationInput,
} from "@align/contracts";
import {
  assertPlanningPatch,
  contextResourcesForAreas,
  mergePlanning,
  hostText,
  materialSourceMarker,
  mergeAgentPatch,
  PROJECT_NAVIGATION_IDS,
  summarizeUsage,
} from "@align/contracts";

import * as board from "./board.js";
import { acceptProposal, coordinatorWrite, mirrorTasks, revertChange } from "./changes.js";
import * as exec from "./execution.js";
import { demoBranches, demoHistory, demoCommitChanges } from "./git-history.js";
import { FakeAgentRuntime } from "./fake-agent.js";
import { buildTree, fakeHistory } from "./file-tree.js";
import {
  mcpToolList,
  nativeInventoryId,
  nativeMcpEntries,
  nativeScopeId,
  nativeSkillItems,
  pdfExcerpt,
  supportsNativeExclusion,
  webExcerpt,
  demoMcpServers,
  type Lang,
} from "./native-inventory.js";
import * as projects from "./projects.js";
import * as records from "./records.js";
import {
  canonicalRuntimeId,
  probedRuntime,
  withBinaryOverride,
  withEnvOverride,
} from "./runtimes.js";
import { Scheduler } from "./scheduler.js";
import { scriptedText } from "./strings.js";
import { parseUnderstanding, renderUnderstanding } from "./understanding.js";
import { CONTEXT_META, FEEDBACK_PATH, FEEDBACK_RESOURCE, seed, seedFeedbackAsset } from "./seed.js";
import { MockProjectContent } from "./project-content.js";
import { MockConversationResults } from "./conversation-results.js";
import { localizeSeedToEnglish } from "./seed-en.js";
import { SEED_DOCUMENTS } from "./seed-docs/index.js";

const DOC_TITLES = Object.fromEntries(SEED_DOCUMENTS.map((d) => [d.path, d.title]));
import { Bus, emptyState, type MockState, nextId, now } from "./state.js";
import { seedCoordinatorChat } from "./seed-chat.js";
import { seedRuns } from "./seed-runs.js";
import { seedStress } from "./seed-stress.js";
import { mockSupervision } from "./supervision.js";
import { MockSkillLibrary, seedSkillLibrary } from "./skills-library.js";
import * as streams from "./streams.js";
import * as tree from "./tree.js";
import * as workbenchExt from "./workbench-extensions.js";

/** What a canvas holds before anyone draws: the scene Excalidraw opens as blank. */
const EMPTY_SCENE = JSON.stringify({
  type: "excalidraw",
  version: 2,
  source: "align",
  elements: [],
  appState: {},
  files: {},
});

export interface MockHostOptions {
  /** Real-time pace of scripted agents. 0 = microtask pace for tests. */
  readonly tickMs?: number;
  /** Start from the demo project (default) or from nothing (first-run flow). */
  readonly seeded?: boolean;
  /**
   * Layer the oversized fixtures of `seed-stress.ts` on the demo project: long
   * titles, 25 sessions, a six-level file tree, a 2,000-event Run. Off by
   * default, and ignored when `seeded` is false.
   */
  readonly stress?: boolean;
  /** Language of the demo project's sample content. Default "zh"; "en" for the English site. */
  readonly locale?: "zh" | "en";
  /**
   * The front-desk agent the person already chose. Omitted: Claude Code is chosen, so a
   * window opens past the guide's first step; `null` is a person who has not chosen yet.
   */
  readonly frontDesk?: FrontDeskConfig | null;
}

export class MockHost implements Host {
  #projectSnapshots = new Map<
    string,
    Pick<
      MockState,
      | "project"
      | "areas"
      | "tasks"
      | "tables"
      | "files"
      | "canvases"
      | "channelPins"
      | "boardEntries"
      | "boardSeq"
      | "boardClaims"
    >
  >();
  #templateIds = new Map<string, string>();
  projectTemplates = async () => structuredClone(mockTemplates);
  #projectNavigations = new Map<string, { id: ProjectNavigationId; visible: boolean }[]>();
  #projectNavigation(root: string) {
    let items = this.#projectNavigations.get(root);
    if (!items) {
      items = (
        this.#templateIds.get(root) === "research"
          ? ([
              "chat",
              "notes",
              "memories",
              "ui-kit",
              "space",
              "work",
              ...[...this.state.tables.keys()].map((id) => `view:${id}` as const),
              "context",
            ] as ProjectNavigationId[])
          : [...PROJECT_NAVIGATION_IDS]
      ).map((id) => ({ id, visible: true }));
      this.#projectNavigations.set(root, items);
    }
    return items;
  }
  async #navigationRevision(items: readonly { id: ProjectNavigationId; visible: boolean }[]) {
    const bytes = new TextEncoder().encode(JSON.stringify(items));
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map((value) => value.toString(16).padStart(2, "0"))
      .join("");
  }
  async projectConfiguration(root: string): Promise<ProjectConfiguration> {
    if (root !== this.state.project?.repoRoot) throw new Error("Project changed");
    const items = this.#projectNavigation(root);
    const templateId = this.#templateIds.get(root);
    const research = templateId === "research";
    return {
      ...(templateId ? { template: { id: templateId, version: "1" } } : {}),
      definition: research
        ? researchConfiguration(this.state)
        : {
            path: ".work/definition.yaml",
            name: "产品设计开发",
            description: "一个人与 AI 持续完成设计、开发、验证和交付。",
            scenario: "product-development",
            typeIds: (this.state.project.workTypes ?? []).map((type) => type.id),
            views: [
              {
                id: "work",
                label: "工作",
                purpose: "查看工作",
                source: "nodes",
                renderer: "work",
                roles: ["work", "task"],
                workModes: ["tree", "board", "list", "table"],
                sidebarNavigationId: "work",
              },
              {
                id: "requirements",
                label: "需求",
                purpose: "查看需求",
                source: "nodes",
                sidebarNavigationId: "requirements",
              },
              {
                id: "bugs",
                label: "缺陷",
                purpose: "查看缺陷",
                source: "nodes",
                sidebarNavigationId: "bugs",
              },
              {
                id: "context",
                label: "资料",
                purpose: "查看资料",
                source: "context",
                sidebarNavigationId: "context",
              },
            ],
          },
      navigation: {
        revision: await this.#navigationRevision(items),
        items: structuredClone(items).map((item) => ({
          ...item,
          ...(research
            ? {
                label:
                  researchConfiguration(this.state).views.find(
                    (view) => view.sidebarNavigationId === item.id,
                  )?.label ?? item.id,
              }
            : {}),
        })),
      },
    };
  }
  async saveProjectNavigation(
    input: SaveProjectNavigationInput,
    root: string,
  ): Promise<ProjectConfiguration> {
    const current = await this.projectConfiguration(root);
    if (input.expectedRevision !== current.navigation.revision)
      throw new Error("PROJECT_NAVIGATION_CONFLICT");
    if (
      input.items.length !== current.navigation.items.length ||
      new Set(input.items.map((item) => item.id)).size !== current.navigation.items.length ||
      input.items.some(
        (item) =>
          !current.navigation.items.some((entry) => entry.id === item.id) ||
          typeof item.visible !== "boolean",
      )
    )
      throw new Error("Invalid project navigation");
    this.#projectNavigations.set(
      root,
      input.items.map((item) => ({ id: item.id as ProjectNavigationId, visible: item.visible })),
    );
    this.bus.emit("project");
    return this.projectConfiguration(root);
  }
  readContentVersion = (...args: Parameters<MockContentVersions["read"]>) =>
    this.#versions.read(...args);
  captureContentVersion = (...args: Parameters<MockContentVersions["capture"]>) =>
    this.#versions.capture(...args);
  listContentVersions = (...args: Parameters<MockContentVersions["list"]>) =>
    this.#versions.list(...args);
  workMaterials = (...args: Parameters<MockContentVersions["materials"]>) =>
    this.#versions.materials(...args);
  adoptContentVersion = (...args: Parameters<MockContentVersions["adopt"]>) =>
    this.#versions.adopt(...args);
  readonly state: MockState = emptyState();
  readonly #onboarding = new MockOnboarding({
    state: this.state,
    beginRun: ({ runId, agentId, brief, options, intent }) => {
      const agent = this.state.agents.get(agentId);
      if (!agent) throw new Error("Coordinator is unavailable");
      const run = exec.openChatRun(this.#exec, agent, "", options, runId);
      this.agentsRuntime.propose(run, brief, intent);
      return run;
    },
  });
  readOnboarding = (root: string) => this.#onboarding.read(root);
  saveOnboarding = (input: SaveOnboardingInput, root: string) => this.#onboarding.save(input, root);
  importOnboarding = (input: ImportOnboardingInput, root: string) =>
    this.#onboarding.importLegacy(input, root);
  bootstrapOnboarding = (input: BootstrapOnboardingInput, root: string) =>
    this.#onboarding.bootstrap(input, root);
  refreshOnboarding = (root: string) => this.#onboarding.refresh(root);
  readonly #skillLibrary = new MockSkillLibrary(this.state);
  /** The files as they were committed, for `readFileAt`; the seed is the last commit. */
  readonly #head = new Map<string, string>();
  readonly #gitSeeded: boolean;
  readonly bus = new Bus();
  readonly #versions = new MockContentVersions(this.state, this, () => this.bus.emit("files"));
  readonly #content = new MockProjectContent(this.state, () => this.bus.emit("files"));
  readonly #conversations = new MockConversations(
    this,
    (root) => this.#content.conversationFiles(root),
    (input, options) => {
      const run = exec.openConversationRun(this.#exec, input, options);
      this.#recordFiles(run.id, options?.attachments);
      return run;
    },
  );
  listConversations = (...args: Parameters<MockConversations["list"]>) =>
    this.#conversations.list(...args);
  saveConversation = (...args: Parameters<MockConversations["save"]>) =>
    this.#conversations.save(...args);
  archiveConversation = (id: string, archived: boolean, root: string) =>
    this.#conversations.archive(id, archived, root);
  sendConversation = (...args: Parameters<MockConversations["send"]>) =>
    this.#conversations.send(...args);
  conversationTimeline = (...args: Parameters<MockConversations["timeline"]>) =>
    this.#conversations.timeline(...args);
  conversationTurnInput = (...args: Parameters<MockConversations["turnInput"]>) =>
    this.#conversations.turnInput(...args);
  readonly #results = new MockConversationResults(this, this.#versions, () =>
    this.bus.emit("files"),
  );
  publishConversationResult = (...args: Parameters<MockConversationResults["publish"]>) =>
    this.#results.publish(...args);
  listConversationResults = (...args: Parameters<MockConversationResults["list"]>) =>
    this.#results.list(...args);
  readonly clock: Scheduler;
  readonly agentsRuntime: FakeAgentRuntime;

  constructor(options: MockHostOptions = {}) {
    this.#gitSeeded = options.seeded ?? true;
    this.#frontDesk =
      options.frontDesk === undefined
        ? { runtime: "claude", model: "", effort: "" }
        : options.frontDesk;
    this.clock = new Scheduler(options.tickMs ?? 700);
    this.agentsRuntime = new FakeAgentRuntime(this.state, this.bus, this.clock, (run) =>
      exec.onRunEnded(this.#exec, run),
    );
    if (options.seeded ?? true) {
      seed(this.state);
      seedRuns(this.state, this.agentsRuntime);
      seedCoordinatorChat(this.state, options.locale === "en" ? "en" : "zh");
      // A checkout left behind by a task that is already done: what the
      // 工作区 settings page cleans up (32 §9).
      this.state.workspaces.set("ws-window-bounds", {
        id: "ws-window-bounds",
        kind: "worktree",
        path: ".align-worktrees/window-bounds",
        branch: "agent/window-bounds",
        baseCommit: "a1b2c3d",
        dirty: false,
        taskId: "t-window-bounds",
      });
      if (options.stress) seedStress(this.state);
    }
    records.mirrorDefinition(this.state);
    mirrorTasks(this.state);
    if ((options.seeded ?? true) && options.locale === "en") localizeSeedToEnglish(this.state);
    for (const [path, content] of this.state.files) this.#head.set(path, content);
    if (this.state.project && (options.seeded ?? true)) this.#seedIntegrations();
  }

  /** The MCP servers and installed Skills a team that has used the product for a while would have. */
  #seedIntegrations(): void {
    const rows = this.#mcpProject(this.state.project!.repoRoot);
    for (const server of demoMcpServers) {
      const id = `ws-${server.name}`;
      rows.set(id, mcpRegistration({ ...server, id, revision: `seed-${server.name}` }));
    }
    seedSkillLibrary(this.#skillLibrary, this.state);
  }

  /** Test helper: wait for every scheduled agent step (tickMs must be 0). Releases a `hold()`. */
  settle(): Promise<void> {
    return this.clock.settle();
  }

  /**
   * Test helper: freeze the scripted agents at their next step, so a Run stays
   * `running` for as long as the test needs to look at it; `release()` lets
   * them carry on.
   */
  hold(): void {
    this.clock.hold();
  }

  release(): void {
    this.clock.release();
  }

  dispose(): void {
    this.clock.dispose();
  }

  /**
   * What a Host restart does to a live Run (32 §4.5): it becomes `interrupted`
   * and can be resumed. The mock never restarts, so this is how a caller asks
   * for that state.
   */
  interrupt(runId: string): void {
    exec.interruptRun(this.#exec, runId);
  }

  /**
   * What a merge that hit a conflict leaves behind (32 §9). There is no git
   * here, so a caller that wants that state asks for it; the Review stays
   * pending, which is what 查看改动 on the item opens.
   */
  conflict(runId: string, files: readonly string[]): string {
    return exec.conflictOnRun(this.#exec, runId, files);
  }

  /** The Host's own sentences in the project's language (Chinese before a project is open). */
  get #text() {
    return hostText(this.state.project?.language);
  }

  get #exec(): exec.Exec {
    return { state: this.state, bus: this.bus, agents: this.agentsRuntime };
  }

  #expectRepoRoot(expectedRepoRoot?: string): void {
    if (expectedRepoRoot !== undefined && expectedRepoRoot !== this.state.project?.repoRoot)
      throw new Error("The annotation belongs to a different project");
  }

  // ── reads ────────────────────────────────────────────────────────────
  readonly #peopleStore = new MockPeople(this.state, this.bus);
  projectPeople: PeopleHost["projectPeople"] = async (root) => {
    this.#peopleStore.check(root);
    return this.#peopleStore.people();
  };
  createProjectPerson: PeopleHost["createProjectPerson"] = async (input, root) => {
    this.#peopleStore.check(root);
    return this.#peopleStore.createPerson(input);
  };
  updateProjectPerson: PeopleHost["updateProjectPerson"] = async (input, root) => {
    this.#peopleStore.check(root);
    return this.#peopleStore.updatePerson(input);
  };
  project = async (): Promise<Project | null> => this.state.project;
  areas = async (): Promise<readonly Area[]> => [...this.state.areas.values()];
  tasks = async (): Promise<readonly Task[]> =>
    [...this.state.tasks.values()].map((task) => withDependencies(this.state, task));
  agents = async (): Promise<readonly Agent[]> => [...this.state.agents.values()];
  runs = async (): Promise<readonly Run[]> => [...this.state.runs.values()];
  workspaces = async (): Promise<readonly Workspace[]> => [...this.state.workspaces.values()];
  inbox = async (): Promise<readonly InboxItem[]> => [...this.state.inbox.values()];
  reviews = async (): Promise<readonly Review[]> => [...this.state.reviews.values()];
  tables = async (): Promise<readonly Table[]> => [...this.state.tables.values()];
  annotations = async (expectedRepoRoot?: string): Promise<readonly Annotation[]> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return [...this.state.annotations.values()];
  };
  contextResources = async (): Promise<readonly ContextResource[]> => {
    return [
      ...contextResourcesForAreas(
        [...this.state.areas.values()],
        this.state.project?.language === "en" ? "en" : "zh",
      )
        .filter(
          (resource) =>
            this.state.files.has(resource.path) && !this.state.unregisteredContext.has(resource.id),
        )
        .map((resource) => ({
          ...resource,
          ...CONTEXT_META[resource.path],
          ...(DOC_TITLES[resource.path]
            ? {
                title:
                  DOC_TITLES[resource.path]![this.state.project?.language === "en" ? "en" : "zh"],
              }
            : {}),
        })),
      ...(this.state.files.has(FEEDBACK_PATH) ? [FEEDBACK_RESOURCE] : []),
      ...this.state.canvases.values(),
    ];
  };
  /*
   * Isolated page preview for registered HTML. The real Host serves the entry
   * directory on a loopback origin; the demo hands the page over as a data URL
   * with the same one-line readiness bridge, inside the same sandboxed frame.
   */
  openPreview = async (input: PreviewOpenInput, repoRoot: string): Promise<PreviewSession> => {
    const resource = (await this.contextResources()).find((r) => r.id === input.resourceId);
    const html = resource ? this.state.files.get(resource.path) : undefined;
    if (!resource || typeof html !== "string") throw new Error("preview resource not found");
    const id = nextId("preview");
    const channel = `demo-${id}`;
    const bridge = `<script>parent.postMessage({scope:"align-preview",channel:${JSON.stringify(channel)},type:"ready"},"*")</script>`;
    const page = html.includes("</body>")
      ? html.replace("</body>", `${bridge}</body>`)
      : html + bridge;
    return {
      id,
      url: `data:text/html;charset=utf-8,${encodeURIComponent(page)}`,
      channel,
      status: "ready",
      source: {
        resourceId: resource.id,
        title: resource.title,
        path: resource.path,
        kind: resource.kind,
        binding: {
          mode: "project",
          service: "loopback",
          repoRoot,
          workspaceId: null,
          runId: null,
          workId: null,
          openedAt: now(),
          version: {
            kind: "working-tree",
            branch: "main",
            head: "a1b2c3d4e5f6",
            tree: "f6e5d4c3b2a1",
            state: "clean",
            dirtyPaths: [],
          },
        },
      },
      permissions: {
        scripts: true,
        projectFiles: "entry-directory",
        network: "external-subresources-blocked",
        navigation: "local-or-exit",
        managementBridge: "blocked",
      },
    };
  };
  previewStatus = async (sessionId: string): Promise<PreviewStatus> => ({
    id: sessionId,
    status: "ready",
    checkedAt: now(),
  });
  closePreview = async (sessionId: string): Promise<PreviewCloseReceipt> => ({
    id: sessionId,
    status: "closed",
  });
  readContextAsset = async (path: string): Promise<string> => {
    const seeded = this.state.files.has(FEEDBACK_PATH) ? seedFeedbackAsset(path) : undefined;
    if (seeded) return seeded;
    const root = this.state.project?.repoRoot;
    if (root && path.startsWith(".work/assets/")) {
      for (const collection of (await this.contextResources()).filter(
        (resource) => resource.kind === "feedback",
      )) {
        const raw = JSON.parse(this.state.files.get(collection.path) ?? "{}") as {
          assets?: { path: string; mime_type?: string; sha256?: string; size?: number }[];
        };
        const matches = raw.assets?.filter((asset) => asset.path === path) ?? [];
        if (matches.length !== 1) continue;
        const asset = matches[0]!;
        const data = await this.#content.readImage(path, root);
        if (
          !data.startsWith(`data:${asset.mime_type};base64,`) ||
          !path.includes(`/${asset.sha256}.`)
        )
          throw new Error("Invalid registered image metadata");
        if (asset.size !== undefined && atob(data.split(",")[1]!).length !== asset.size)
          throw new Error("Image size changed");
        return data;
      }
    }
    throw new Error("No registered image asset in this project");
  };

  subscribe(listener: (change: Change) => void): () => void {
    return this.bus.subscribe((change) => {
      listener(change);
      if (change.collection === "areas") listener({ collection: "files" });
    });
  }

  runStream = (runId: string): AsyncIterable<TimelineEvent> =>
    streams.runStream(this.state, this.bus, runId);

  taskTimeline = async (taskId: string): Promise<readonly (TimelineEvent & { runId: string })[]> =>
    streams.taskTimeline(this.state, taskId);
  supervisionSnapshot = async (workId: string, root: string) => {
    this.#expectRepoRoot(root);
    const task = (await this.tasks()).find((item) => item.id === workId);
    if (!task) throw new Error(`Unknown supervised work: ${workId}`);
    return mockSupervision(this.state, task);
  };

  // ── bootstrap ────────────────────────────────────────────────────────
  /** What the next folder picker answers; tests point it at a plain directory. */
  nextSkillArchive: string | null = null;
  pickSkillArchive = async (): Promise<string | null> => this.nextSkillArchive;
  nextDirectory = "/Users/me/my-project";

  async pickDirectory(): Promise<string | null> {
    return this.nextDirectory;
  }

  async openProject(repoRoot: string, options?: ProjectTemplateOptions): Promise<Project> {
    const requested = options?.templateId;
    if (requested !== undefined && !mockTemplates.some((entry) => entry.id === requested))
      throw new Error("Unknown project template");
    const existing = this.#templateIds.get(repoRoot);
    if (
      requested &&
      (existing ||
        this.#projectSnapshots.has(repoRoot) ||
        this.state.project?.repoRoot === repoRoot) &&
      existing !== requested
    )
      throw new Error("PROJECT_TEMPLATE_MISMATCH");
    if (this.state.project?.repoRoot === repoRoot) return this.state.project;
    const previousRoot = this.state.project?.repoRoot;
    const saved = this.#projectSnapshots.get(repoRoot);
    if (previousRoot)
      this.#projectSnapshots.set(
        previousRoot,
        structuredClone({
          project: this.state.project,
          areas: this.state.areas,
          tasks: this.state.tasks,
          tables: this.state.tables,
          files: this.state.files,
          canvases: this.state.canvases,
          channelPins: this.state.channelPins,
          boardEntries: this.state.boardEntries,
          boardSeq: this.state.boardSeq,
          boardClaims: this.state.boardClaims,
        }),
      );
    const project = projects.openProject(
      this.state,
      this.#projects,
      this.#text,
      repoRoot,
      options?.language,
    );
    const templateId = existing ?? requested ?? "work-default";
    if (saved) Object.assign(this.state, saved);
    else if (templateId) {
      this.state.channelPins = new Map();
      this.state.boardEntries = [];
      this.state.boardSeq = 0;
      this.state.boardClaims = new Map();
      this.#templateIds.set(repoRoot, templateId);
      if (templateId === "research") initializeResearch(this.state);
      else initializeDevelopment(this.state);
      // The demo's recent "storefront" is an existing codebase, so the guide offers to set it up.
      if (project.name === "storefront")
        for (const [path, body] of Object.entries(projects.STOREFRONT_FILES))
          this.state.files.set(path, body);
    }
    this.bus.emit("project");
    this.bus.emit("areas");
    this.bus.emit("tasks");
    this.bus.emit("tables");
    this.bus.emit("files");
    this.bus.emit("channelPins");
    this.bus.emit("personalApps");
    this.bus.emit("board");
    return this.state.project ?? project;
  }

  /** The planning turn is a chat Run of the agent, so the UI can watch it think. */
  async proposeTree(agentId: string, brief: string, options?: TurnOptions): Promise<void> {
    const agent = this.state.agents.get(agentId);
    if (!agent) throw new Error(this.#text.errors.unknownAgent(agentId));
    const run = exec.openChatRun(this.#exec, agent, "", options);
    this.agentsRuntime.propose(run, brief);
  }

  async acceptProposal(inboxItemId: string, proposal: TreeProposal): Promise<void> {
    const item = this.state.inbox.get(inboxItemId);
    if (!item || item.kind !== "proposal") throw new Error("Proposal is no longer available");
    const root = this.state.project!.repoRoot;
    const request = (await this.#onboarding.read(root)).state?.requests.find(
      (entry) => entry.runId === item.runId,
    );
    if (
      request?.intent === "first_work" &&
      !onboardingFirstWorkValid(proposal, [...this.state.areas.values()])
    )
      throw new Error("ONBOARDING_FIRST_WORK_INVALID");
    await this.#onboarding.refresh(root);
    acceptProposal(this.state, this.bus, inboxItemId, proposal);
    await this.#onboarding.accepted(root, item, proposal);
  }

  async updateProject(patch: ProjectPatch): Promise<Project> {
    if (!this.state.project) throw new Error("no project");
    const { planning, ...rest } = tree.stripUndefined(patch);
    this.state.project = {
      ...this.state.project,
      ...rest,
      // Merged one level deep, as the real Host writes it, so one number can change alone.
      ...(planning
        ? { planning: mergePlanning(this.state.project.planning, assertPlanningPatch(planning)) }
        : {}),
    };
    this.bus.emit("project");
    return this.state.project;
  }

  // ── tasks & areas ────────────────────────────────────────────────────
  createTask = async (input: TaskInput): Promise<Task> => this.#createTask(input);
  updateTask = async (id: string, patch: TaskPatch, expectedRepoRoot?: string): Promise<Task> => {
    if (expectedRepoRoot != null && expectedRepoRoot !== this.state.project?.repoRoot)
      throw new Error("The task belongs to a different project");
    return tree.updateTask(this.state, this.bus, this.#text, id, patch);
  };
  deleteTask = async (id: string, options?: { readonly withContents?: boolean }): Promise<void> =>
    tree.deleteTask(this.state, this.bus, id, options);
  deleteArea = async (id: string, options?: { readonly withContents?: boolean }): Promise<void> =>
    tree.deleteArea(this.state, this.bus, this.#text, id, options);
  saveArea = async (input: AreaInput, expectedRepoRoot?: string): Promise<Area> => {
    if (expectedRepoRoot != null && expectedRepoRoot !== this.state.project?.repoRoot)
      throw new Error("The node belongs to a different project");
    return tree.saveArea(this.state, this.bus, input);
  };
  readonly #mcp = new Map<string, Map<string, import("@align/contracts").McpServerRegistration>>();
  #mcpProject(root: string) {
    if (root !== this.state.project?.repoRoot) throw new Error("Project changed");
    let rows = this.#mcp.get(root);
    if (!rows) {
      rows = new Map();
      this.#mcp.set(root, rows);
    }
    return rows;
  }
  get #lang(): Lang {
    return this.state.project?.language === "en" ? "en" : "zh";
  }
  runtimeMcp = async (
    input: import("@align/contracts").RuntimeMcpInput,
  ): Promise<import("@align/contracts").RuntimeMcpDiscovery> => {
    if (input.expectedRepoRoot !== this.state.project?.repoRoot) throw new Error("Project changed");
    return {
      runtimeId: input.runtimeId,
      capturedAt: new Date().toISOString(),
      scope: "complete",
      warnings: [],
      items: nativeMcpEntries(input.runtimeId),
    };
  };
  mcpServers = async () => [...this.#mcpProject(this.state.project!.repoRoot).values()];
  saveMcpServer = async (input: import("@align/contracts").McpServerInput, root: string) => {
    const rows = this.#mcpProject(root),
      id = input.id ?? crypto.randomUUID();
    const before = rows.get(id);
    if (input.id && (!before || before.revision !== input.revision))
      throw new Error("MCP configuration changed");
    if ([...rows.values()].some((row) => row.name === input.name && row.id !== id))
      throw new Error("Duplicate MCP name");
    const saved = mcpRegistration({ ...input, id, revision: crypto.randomUUID() });
    rows.set(id, structuredClone(saved));
    return saved;
  };
  removeMcpServer = async (id: string, root: string, revision: string) => {
    const rows = this.#mcpProject(root),
      server = rows.get(id);
    if (!server || server.revision !== revision) throw new Error("MCP configuration changed");
    if (
      [...this.state.agents.values()].some((agent) =>
        agent.mcp?.bindings.some((b) => b.serverId === id),
      )
    )
      throw new Error("MCP is still bound to agents");
    rows.delete(id);
  };
  agentMcp = async (
    agentId: string,
    root: string,
  ): Promise<import("@align/contracts").AgentMcpView> => {
    const library = [...this.#mcpProject(root).values()],
      agent = this.state.agents.get(agentId);
    if (!agent) throw new Error("Unknown Agent");
    const config = agentMcpConfig(agent.mcp);
    const runtimeId = runtimeIdOf(agent);
    const nativeExclusion = supportsNativeExclusion(runtimeId);
    const natives = nativeExclusion ? nativeMcpEntries(runtimeId) : [];
    const inventory: import("@align/contracts").McpInventoryEntry[] = library.map((server) => {
      const bound = config.bindings.find((b) => b.serverId === server.id),
        own = config.managed.some((item) => item.name === server.name);
      return {
        id: server.id,
        name: server.name,
        source: "workspace",
        sourceLabel: "workspace",
        transport: server.definition.transport,
        enabled: Boolean(bound?.enabled),
        effective: Boolean(bound?.enabled && server.enabled && !own),
        ...(!bound
          ? { reason: "unbound" as const }
          : own
            ? { reason: "overridden" as const, overriddenBy: "agent" as const }
            : !bound.enabled || !server.enabled
              ? { reason: "disabled" as const }
              : {}),
      };
    });
    for (const server of config.managed)
      inventory.push({
        id: server.id,
        name: server.name,
        source: "agent",
        sourceLabel: "agent",
        transport: server.definition.transport,
        enabled: server.enabled,
        effective: server.enabled,
        ...(!server.enabled ? { reason: "disabled" as const } : {}),
      });
    for (const item of natives) {
      const excluded = !config.native.inherit || config.native.excluded.includes(item.name),
        overlay = inventory.find((row) => row.name === item.name && row.effective);
      const selected = item.enabled && !excluded && !overlay;
      inventory.unshift({
        ...item,
        source: "native",
        effective: selected,
        ...(excluded
          ? { reason: "excluded" as const }
          : overlay
            ? { reason: "overridden" as const, overriddenBy: overlay.source }
            : {}),
      });
    }
    inventory.push({
      id: "align",
      name: "align",
      source: "align",
      sourceLabel: "align",
      transport: "stdio",
      enabled: true,
      effective: true,
    });
    const supported = !agent.runtime?.startsWith("oneshot:");
    return {
      agentId,
      repoRoot: root,
      revision: JSON.stringify([agent.mcp, library, runtimeId]),
      config,
      inventory,
      nativeScope: nativeExclusion ? "complete" : "unsupported",
      warnings: [],
      capabilities: {
        stdio: supported,
        http: supported ? "negotiated" : "unsupported",
        nativeExclusion,
      },
    };
  };
  setAgentMcp = async (
    agentId: string,
    input: import("@align/contracts").AgentMcpConfig,
    root: string,
    revision: string,
  ) => {
    const current = await this.agentMcp(agentId, root);
    if (current.revision !== revision) throw new Error("MCP configuration changed");
    const config = agentMcpConfig(input),
      agent = this.state.agents.get(agentId)!;
    if (config.bindings.some((binding) => !this.#mcpProject(root).has(binding.serverId)))
      throw new Error("Missing MCP server");
    if (
      (!config.native.inherit || config.native.excluded.length) &&
      !current.capabilities.nativeExclusion
    )
      throw new Error(
        "This runtime cannot exclude inherited MCP servers without changing its global configuration",
      );
    this.state.agents.set(agentId, { ...agent, mcp: structuredClone(config) });
    this.bus.emit("agents", [agentId]);
    return this.agentMcp(agentId, root);
  };
  checkMcpServer = async (
    target: import("@align/contracts").McpTarget,
    root: string,
  ): Promise<import("@align/contracts").McpCheckResult> => {
    let name: string;
    if (target.source === "workspace") {
      const server = this.#mcpProject(root).get(target.serverId);
      if (!server || server.revision !== target.revision)
        throw new Error("MCP configuration changed");
      name = server.name;
    } else {
      const view = await this.agentMcp(target.agentId, root);
      if (
        view.revision !== target.revision ||
        !view.inventory.some((row) => row.name === target.name && row.effective)
      )
        throw new Error("MCP configuration changed");
      name = target.name;
    }
    const tools = mcpToolList(name, this.#lang);
    return {
      name,
      status: "ready",
      checkedAt: new Date().toISOString(),
      toolCount: tools.length,
      tools,
    };
  };

  skillCatalog = async (input: SkillCatalogInput) => {
    const catalog = mockSkillCatalog(this.state, input);
    const library = this.#skillLibrary.list().items;
    const selected = [
      ...new Set([
        ...(input.selected ?? []),
        ...[...this.state.agents.values()].flatMap((agent) => agent.skills ?? []),
      ]),
    ];
    const missing = selected.filter(
      (ref) =>
        ref.startsWith("lib:") &&
        !library.some(
          (item) => ref === `lib:${item.name}` || ref === `lib:${item.name}@${item.lock.sha}`,
        ),
    );
    return {
      items: [
        ...catalog.items.filter((item) => !item.path.startsWith("lib:")),
        ...library.map((item) => ({
          id: `lib:${item.name}@${item.lock.sha}`,
          path: `lib:${item.name}@${item.lock.sha}`,
          name: item.name,
          description: item.description,
          aliases: [`lib:${item.name}`, `lib:${item.name}@${item.lock.sha}`],
          sources: ["library"],
          status: item.status === "ready" ? ("ready" as const) : ("missing" as const),
        })),
        ...missing.map((ref) => ({
          id: ref,
          path: ref,
          name: ref.slice(4).split("@")[0]!,
          description: "",
          aliases: [ref],
          sources: ["library", "Agent.skills"],
          status: "missing" as const,
          reason: "Pinned Skill revision is not installed; rebind or rollback",
        })),
      ],
    };
  };
  runtimeSkills = async (
    input: import("@align/contracts").RuntimeSkillsInput,
  ): Promise<import("@align/contracts").RuntimeSkills> => {
    if (input.expectedRepoRoot !== this.state.project?.repoRoot) throw new Error("Project changed");
    return {
      inventoryId: nativeInventoryId(input.runtimeId),
      runtimeId: input.runtimeId,
      scopeId: nativeScopeId(input.runtimeId),
      capturedAt: new Date().toISOString(),
      status: "ready",
      warnings: [],
      items: nativeSkillItems(input.runtimeId, this.#lang),
    };
  };
  skillLibrary = async (): Promise<SkillLibrary> => this.#skillLibrary.list();
  addSkill = async (source: SkillAddInput): Promise<SkillAddResult> =>
    this.#skillLibrary.add(source);
  previewSkillUpdate = async (input: SkillUpdatePreviewInput): Promise<SkillUpdatePreview> =>
    this.#skillLibrary.preview(input.name, input.source, input);
  applySkillUpdate = async (input: ApplySkillUpdateInput): Promise<SkillApplyUpdateResult> =>
    this.#skillLibrary.apply(input);
  rollbackSkill = async (input: SkillRollbackInput): Promise<SkillRollbackResult> =>
    this.#skillLibrary.rollback(input);
  removeSkill = async (input: SkillRemoveInput): Promise<SkillRemoveResult> =>
    this.#skillLibrary.remove(input);
  skillFile = async (input: SkillFileInput): Promise<SkillFile> => {
    const builtin =
      !input.revision && !input.previewId ? builtinSkillFile(input.name, input.path) : undefined;
    if (builtin !== undefined)
      return {
        name: input.name,
        path: input.path,
        content: builtin,
        encoding: "utf8",
        byteLength: new TextEncoder().encode(builtin).length,
        contentHash: `builtin:${input.name}:${input.path}`,
      };
    return this.#skillLibrary.file(input);
  };
  saveAgent = async (input: AgentInput, expectedRepoRoot?: string): Promise<Agent> => {
    if ("mcpServers" in input) throw new Error("Use canonical Agent MCP configuration");
    if (expectedRepoRoot !== undefined && expectedRepoRoot !== this.state.project?.repoRoot)
      throw new Error("Project changed");
    if (input.runtime !== undefined)
      input = { ...input, runtime: canonicalRuntimeId(input.runtime, this.state.runtimes) };
    if (
      input.archived &&
      [...this.state.runs.values()].some(
        (run) =>
          run.agentId === input.id &&
          (run.outcome === "running" || run.outcome === "waiting_human"),
      )
    )
      throw new Error("Agent has an active execution; stop it before archiving");
    // Mirror the real Host: a non-archived Agent cannot persist a runtime id
    // that the current catalog cannot dispatch.
    if (
      !input.archived &&
      input.runtime !== undefined &&
      !this.state.runtimes.has(input.runtime.trim())
    )
      throw new Error(`unknown runtime ${input.runtime}`);
    if (!input.archived && input.skills?.length) {
      const catalog = mockSkillCatalog(this.state, {
        expectedRepoRoot: this.state.project!.repoRoot,
        selected: input.skills.filter((skill) => !skill.startsWith("lib:")),
      });
      const library = this.#skillLibrary.list();
      for (const path of input.skills)
        if (
          path.startsWith("lib:")
            ? !library.items.some(
                (item) => `lib:${item.name}@${item.lock.sha}` === path && item.status === "ready",
              )
            : !catalog.items.some((item) => item.path === path && item.status === "ready")
        )
          throw new Error("Skill is unavailable or conflicting");
    }
    const saved = tree.saveAgent(this.state, this.bus, input);
    exec.drainAgentQueue(this.#exec, saved.id);
    return saved;
  };
  updateAgent = async (
    id: string,
    patch: AgentPatch,
    expectedRepoRoot?: string,
  ): Promise<Agent> => {
    const current = this.state.agents.get(id);
    if (!current) throw new Error(`Unknown agent ${id}`);
    return this.saveAgent(
      mergeAgentPatch(current, patch, [...this.state.runtimes.values()]),
      expectedRepoRoot,
    );
  };
  usageSummary = async (range: UsageRange): Promise<UsageSummary> =>
    summarizeUsage(this.state.runs.values(), (id) => this.state.events.get(id) ?? [], range);

  agentActivitySnapshot = async (query: AgentActivityQuery, expectedRepoRoot: string) => {
    this.#expectRepoRoot(expectedRepoRoot);
    const result = mockAgentActivitySnapshot(this.state, query, expectedRepoRoot);
    this.#expectRepoRoot(expectedRepoRoot);
    return result;
  };
  agentActivityHistory = async (query: AgentActivityHistoryQuery, expectedRepoRoot: string) => {
    this.#expectRepoRoot(expectedRepoRoot);
    const result = mockAgentActivityHistory(this.state, query, expectedRepoRoot);
    this.#expectRepoRoot(expectedRepoRoot);
    return result;
  };

  #createTask(input: TaskInput): Task {
    return tree.createTask(this.state, this.bus, input);
  }

  /** Undo one write the coordinator made in this conversation (32 §8.2). */
  async revertAlignChange(changeId: string): Promise<void> {
    revertChange(this.state, this.bus, changeId);
  }

  // ── record tables & annotations ──────────────────────────────────────
  saveTable = async (input: TableInput): Promise<Table> =>
    records.saveTable(this.state, this.bus, input);
  saveRow = async (tableId: string, row: RowInput): Promise<TableRow> =>
    records.saveRow(this.state, this.bus, tableId, row);
  deleteRow = async (tableId: string, rowId: string): Promise<void> =>
    records.deleteRow(this.state, this.bus, tableId, rowId);
  rowToTask = (tableId: string, rowId: string): Promise<Task> =>
    records.rowToTask(this.state, this.bus, tableId, rowId, (input) => this.createTask(input));
  saveAnnotation = async (
    input: AnnotationInput,
    expectedRepoRoot?: string,
  ): Promise<Annotation> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return records.saveAnnotation(this.state, this.bus, input);
  };
  deleteAnnotation = async (id: string, expectedRepoRoot?: string): Promise<void> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return records.deleteAnnotation(this.state, this.bus, id);
  };

  // ── canvases (自由画布) ──────────────────────────────────────────────
  /** An empty Excalidraw scene under `.work/canvas/`, registered as a `canvas` resource. */
  async createCanvas(input: { title: string; owner?: string }): Promise<ContextResource> {
    const title = input.title.trim() || "canvas";
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
        .replace(/^-|-$/g, "") || "canvas";
    let path = `.work/canvas/${slug}.excalidraw.json`;
    for (let n = 2; this.state.files.has(path); n += 1)
      path = `.work/canvas/${slug}-${n}.excalidraw.json`;
    const resource: ContextResource = {
      id: path,
      title,
      path,
      kind: "canvas",
      ownerId: input.owner ?? this.state.project?.id ?? null,
      state: "draft",
    };
    this.state.files.set(path, EMPTY_SCENE);
    this.state.canvases.set(path, resource);
    this.bus.emit("files");
    return resource;
  }

  renameCanvas = async (id: string, title: string): Promise<ContextResource> => {
    const canvas = this.state.canvases.get(id);
    const next = title.trim();
    if (!canvas || !next) throw new Error(`Unknown canvas: ${id}`);
    const renamed = { ...canvas, title: next };
    this.state.canvases.set(id, renamed);
    this.bus.emit("files");
    return renamed;
  };
  deleteCanvas = async (id: string): Promise<void> => {
    const canvas = this.state.canvases.get(id);
    if (!canvas) throw new Error(`Unknown canvas: ${id}`);
    this.state.canvases.delete(id);
    this.state.files.delete(canvas.path);
    this.bus.emit("files");
  };
  /** Registered entries share the map canvases live in; both are keyed by id and dropped together. */
  registerContext = async (
    input: { path: string; title: string; kind?: string; owner?: string; status?: string },
    expectedRepoRoot?: string,
  ): Promise<ContextResource> => {
    this.#expectRepoRoot(expectedRepoRoot);
    if (!this.state.files.has(input.path)) throw new Error(`File does not exist: ${input.path}`);
    const status = input.status === "adopted" ? "adopted" : "draft";
    const resource: ContextResource = {
      id: `ctx-${input.path}`,
      title: input.title.trim(),
      path: input.path,
      kind: input.kind ?? "document",
      ownerId: input.owner ?? this.state.project?.id ?? null,
      state: status,
      status,
    };
    this.state.unregisteredContext.delete(resource.id);
    this.state.canvases.set(resource.id, resource);
    this.bus.emit("files");
    return resource;
  };
  repoFilePaths = async (root: string): Promise<readonly string[]> => {
    this.#expectRepoRoot(root);
    return [...this.state.files.keys()].filter((path) => !path.startsWith(".work/")).sort();
  };
  unregisterContext = async (id: string): Promise<void> => {
    const known = (await this.contextResources()).some((resource) => resource.id === id);
    if (!known) throw new Error(`Unknown context entry: ${id}`);
    this.state.canvases.delete(id);
    this.state.unregisteredContext.add(id);
    this.bus.emit("files");
  };

  // ── execution ────────────────────────────────────────────────────────
  dispatch = (
    taskId: string,
    target?: ExecutionAssignee,
    options?: TurnOptions,
    root?: string,
  ): Promise<Run> => {
    this.#expectRepoRoot(root);
    return exec.dispatch(this.#exec, taskId, target, options);
  };

  resumeRun = (runId: string): Promise<Run> => exec.resumeRun(this.#exec, runId);

  async stopRun(runId: string): Promise<void> {
    exec.stopRun(this.#exec, runId);
  }

  /**
   * `options` are recorded on the Run the message lands on: a chat Run picks
   * them up for this exchange, a live task Run for the turn after the current
   * one — the same rule as the real Host. A sentence to the coordinator is its
   * ordinary conversation, and it writes the tree itself (32 §8.2).
   */
  async say(
    target: { runId: string } | { agentId: string; taskId?: string },
    text: string,
    options?: TurnOptions,
  ): Promise<Run> {
    const { attachments, ...settings } = options ?? {};
    return exec.say(
      this.#exec,
      target,
      text,
      Object.keys(settings).length ? settings : undefined,
      (run) => {
        this.#recordFiles(run.id, attachments);
        if (!run.taskId && run.agentId === this.state.project?.coordinatorId)
          coordinatorWrite(this.state, this.bus, run.id, text, (input) => this.#createTask(input));
      },
    );
  }

  readonly #runFiles = new Map<string, string>();
  /** The person's files follow their message, kept in memory as data URLs. */
  #recordFiles(runId: string, attachments: readonly TurnAttachment[] = []) {
    for (const [index, { name, dataUrl }] of attachments.entries()) {
      const path = `/mock/runs/${runId}/attachments/${index}-${name}`;
      this.#runFiles.set(path, dataUrl);
      this.agentsRuntime.record(runId, {
        kind: "file",
        at: new Date().toISOString(),
        role: "human",
        name,
        path,
        contentType: /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? "application/octet-stream",
        size: Math.floor((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75),
      });
    }
  }
  readRunFile = async (runId: string, path: string): Promise<string> => {
    const named = (this.state.events.get(runId) ?? []).some(
      (e) => e.kind === "file" && e.path === path,
    );
    const data = this.#runFiles.get(path);
    if (!named || !data) throw new Error("This file is not part of the Run");
    return data;
  };

  async resolveInbox(itemId: string, answer: string): Promise<void> {
    const item = this.state.inbox.get(itemId);
    if (!item) throw new Error(this.#text.errors.unknownInboxItem(itemId));
    // An `assign` item is answered with the Agent that takes the task, and
    // stays in the Inbox until that Agent's Run has really started.
    if (item.kind === "assign") {
      if (answer) await this.dispatch(item.taskId, { kind: "agent", id: answer });
      this.state.inbox.delete(itemId);
      this.bus.emit("inbox", [itemId]);
      return;
    }
    this.state.inbox.delete(itemId);
    this.bus.emit("inbox", [itemId]);
    // A report is read, not answered: nothing is waiting on the other side.
    if (item.kind === "report") return;
    if (item.runId) this.agentsRuntime.resume(item.runId, item, answer);
  }

  // ── review ───────────────────────────────────────────────────────────
  merge = (runId: string, root?: string): Promise<Review> => {
    if (root && this.state.project?.repoRoot !== root)
      return Promise.reject(new Error("Project changed"));
    return exec.merge(this.#exec, runId);
  };
  recheckReview = async (runId: string, root: string): Promise<Review> => {
    if (this.state.project?.repoRoot !== root) throw new Error("Project changed");
    const review = this.state.reviews.get(runId);
    if (!review || review.decision !== "pending") throw new Error("No pending review");
    this.bus.emit("reviews", [runId]);
    return review;
  };
  reject = (runId: string, reason: string): Promise<Review> =>
    exec.reject(this.#exec, runId, reason);

  // ── files ────────────────────────────────────────────────────────────
  async listFiles(): Promise<readonly FileEntry[]> {
    return buildTree([...this.state.files.keys()]);
  }
  async repoKind(): Promise<RepoKind> {
    return classifyRepoFiles(this.state.files.keys());
  }
  /** The CLIs that kept conversations in the open repository; a test sets this to change what onboarding offers. */
  repoConversationList: readonly RepoConversations[] = [
    { tool: "claude", count: 3, lastAt: "2026-12-09T10:00:00.000Z" },
    { tool: "codex", count: 1, lastAt: "2026-12-08T10:00:00.000Z" },
  ];
  async repoConversations(): Promise<readonly RepoConversations[]> {
    return this.repoConversationList;
  }
  async readFile(path: string, expectedRepoRoot?: string): Promise<string> {
    if (expectedRepoRoot != null && expectedRepoRoot !== this.state.project?.repoRoot)
      throw new Error("The file belongs to a different project");
    const content = this.state.files.get(path);
    if (content === undefined) throw new Error(`no such file ${path}`);
    return content;
  }
  async writeFile(
    path: string,
    content: string,
    expectedRepoRoot?: string,
    expectedContent?: string,
  ): Promise<void> {
    if (expectedRepoRoot != null && expectedRepoRoot !== this.state.project?.repoRoot)
      throw new Error("The file belongs to a different project");
    if (expectedContent !== undefined && this.state.files.get(path) !== expectedContent)
      throw new Error("FILE_CONTENT_CONFLICT");
    if (isProjectContentPath(path))
      return this.#content.write(
        path,
        content,
        this.state.project?.repoRoot ?? "",
        expectedContent ?? this.state.files.get(path) ?? null,
      );
    this.state.files.set(path, content);
    this.bus.emit("files");
  }
  readProjectContent = this.#content.read;
  writeProjectContent = this.#content.write;
  listProjectNotes = async (root: string): Promise<readonly ProjectNote[]> => {
    await this.#content.ensureStarter(root, this.#lang);
    return this.#content.notes(root);
  };
  createProjectCanvas = (title: string, root: string): Promise<ProjectNote> =>
    this.#content.createCanvas(title, root);
  renameProjectNote = async (id: string, title: string, root: string): Promise<ProjectNote> => {
    if (
      (await this.#content.notes(root)).some((note) => note.id === id && note.kind === "canvas")
    ) {
      this.#content.renameCanvas(id, title, root);
      return (await this.#content.notes(root)).find((note) => note.id === id)!;
    }
    const path = `.work/notes/${id}.md`;
    const old = await this.#content.read(path, root);
    if (old === null) throw new Error("Source note is unavailable");
    await this.#content.write(path, retitleProjectNote(old, title), root, old);
    return (await this.#content.notes(root)).find((note) => note.id === id)!;
  };
  deleteProjectNote = async (id: string, root: string): Promise<void> => {
    if (
      (await this.#content.notes(root)).some((note) => note.id === id && note.kind === "canvas")
    ) {
      this.#content.removeCanvas(id, root);
      return;
    }
    const path = `.work/notes/${id}.md`;
    if ((await this.#content.read(path, root)) === null)
      throw new Error("Source note is unavailable");
    await this.#versions.preserve(await this.#versions.read({ kind: "note", id }, root), root);
    this.#content.remove(path, root);
  };
  importProjectMaterial = async (
    input: ProjectMaterialImportInput,
    root: string,
  ): Promise<ImportedProjectMaterial> => {
    if (root !== this.state.project?.repoRoot) throw new Error("Project changed");
    const lang = this.#lang;
    const bytes =
      input.kind === "web"
        ? new TextEncoder().encode(`imported page ${input.url}`)
        : Uint8Array.from(atob(input.dataBase64), (value) => value.charCodeAt(0));
    if (input.kind === "pdf" && new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-")
      throw new Error("MATERIAL_PDF_INVALID");
    const sourceHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map((value) => value.toString(16).padStart(2, "0"))
      .join("");
    const existing = (await this.#content.notes(root)).find(
      (note) => note.material?.sourceHash === sourceHash,
    );
    if (existing?.material) {
      const current = await this.#versions.read({ kind: "note", id: existing.id }, root);
      return {
        note: existing,
        source: existing.material,
        version: await this.#versions.capture(current.ref, current.revision, root),
      };
    }
    const importedAt = new Date().toISOString();
    let source: ProjectMaterialSource;
    let title: string;
    let importedBody: string;
    let pageCount = 1;
    if (input.kind === "web") {
      const url = new URL(input.url);
      source = {
        schema: 1,
        kind: "web",
        source: url.href,
        finalUrl: url.href,
        importedAt,
        sourceHash,
      };
      ({ title, body: importedBody } = webExcerpt(url, lang));
    } else {
      pageCount = Math.max(
        1,
        new TextDecoder("latin1").decode(bytes).match(/\/Type\s*\/Page(?![s\w])/g)?.length ?? 0,
      );
      source = {
        schema: 1,
        kind: "pdf",
        source: input.name,
        importedAt,
        sourceHash,
        attachmentPath: `.work/materials/${sourceHash}.pdf`,
        pageCount,
      };
      this.#content.addMaterialPdf(source.attachmentPath, input.dataBase64, root);
      title = input.name.replace(/\.pdf$/i, "");
      importedBody = pdfExcerpt(title, pageCount, lang);
    }
    const sourceLabel = lang === "en" ? "Source: " : "来源：";
    const id = crypto.randomUUID();
    const path = `.work/notes/${id}.md`;
    const body = [
      `# ${title}`,
      "",
      materialSourceMarker(source),
      "",
      source.kind === "web"
        ? `> ${sourceLabel}<${source.finalUrl}>`
        : `> ${sourceLabel}${source.source} · ${lang === "en" ? `${pageCount} pages` : `${pageCount} 页`}`,
      "",
      importedBody,
      "",
    ].join("\n");
    await this.#content.write(path, body, root, null);
    const note = (await this.#content.notes(root)).find((value) => value.id === id)!;
    const current = await this.#versions.read({ kind: "note", id }, root);
    return {
      note,
      source,
      version: await this.#versions.capture(current.ref, current.revision, root),
    };
  };
  addProjectImage = this.#content.addImage;
  readProjectImage = this.#content.readImage;
  gitBranches = async () => (this.#gitSeeded && this.state.project ? demoBranches : []);
  gitCommits = async (limit = 200, head?: string) =>
    this.#gitSeeded && this.state.project ? demoHistory(limit, head) : [];
  gitCommitChanges = async (hash: string) =>
    this.#gitSeeded && this.state.project ? demoCommitChanges(hash) : [];
  async fileHistory(path: string): Promise<readonly FileHistoryEntry[]> {
    return this.state.files.has(path) ? fakeHistory(path, this.#lang) : [];
  }
  /**
   * What git would answer for an older `ref`. `HEAD` is the file as the seed
   * left it, so anything written since reads as an uncommitted change; an
   * older commit is that text with one line the version no longer has.
   */
  // ── 共同理解 (36 §3.3): the same markdown file the real Host keeps ──────
  async understanding(areaId: string | null): Promise<Understanding> {
    return parseUnderstanding(
      this.state.files.get(await this.#understandingPath(areaId)) ?? "",
      areaId,
    );
  }

  async updateUnderstanding(
    areaId: string | null,
    section: UnderstandingSection,
    text: string,
    source: "human" | "agent",
  ): Promise<Understanding> {
    const path = await this.#understandingPath(areaId);
    const current = await this.understanding(areaId);
    const next: Understanding = {
      ...current,
      [section]: { text: text.trim(), source, updatedAt: now() },
    };
    this.state.files.set(path, renderUnderstanding(next));
    this.bus.emit("understanding", [areaId ?? "project"]);
    // The front desk re-aligns to a person's edit: in the mock, it answers at once.
    if (source === "human" && section !== "current") {
      const echo: Understanding = {
        ...next,
        current: {
          text: scriptedText(this.state.project?.language).realigned(text.trim()),
          source: "agent",
          updatedAt: now(),
        },
      };
      this.state.files.set(path, renderUnderstanding(echo));
      this.bus.emit("understanding", [areaId ?? "project"]);
      return echo;
    }
    return next;
  }

  async #understandingPath(areaId: string | null): Promise<string> {
    if (!areaId) return ".work/understanding/project.md";
    if (!this.state.areas.has(areaId)) throw new Error(this.#text.errors.unknownArea(areaId));
    return `.work/understanding/${areaId}.md`;
  }

  async readFileAt(path: string, ref: string): Promise<string> {
    const committed = this.#head.get(path);
    if (committed === undefined) return "";
    return ref === "HEAD" ? committed : olderVersion(committed, ref, path);
  }
  async openInTerminal(): Promise<void> {
    throw new Error(
      this.#lang === "en"
        ? "Opening a terminal is only available in the desktop app."
        : "演示环境无法打开终端，请在桌面版中使用。",
    );
  }

  // ── runtimes ─────────────────────────────────────────────────────────
  runtimes = async (): Promise<readonly RuntimeInfo[]> => [...this.state.runtimes.values()];

  /** One scheduler tick long, so the page's loading state is real but short. */
  async probeRuntimes(ids?: readonly string[]): Promise<readonly RuntimeInfo[]> {
    const wanted = ids?.length
      ? [...new Set(ids.map((id) => canonicalRuntimeId(id, this.state.runtimes)))].filter((id) =>
          this.state.runtimes.has(id),
        )
      : [...this.state.runtimes.keys()];
    await new Promise<void>((r) => this.clock.after(1, r));
    const at = now();
    for (const id of wanted)
      this.state.runtimes.set(id, probedRuntime(this.state.runtimes.get(id)!, at));
    this.bus.emit("runtimes", wanted);
    return wanted.map((id) => this.state.runtimes.get(id)!);
  }

  async setRuntimeBinary(id: string, path: string | null): Promise<void> {
    const canonical = canonicalRuntimeId(id, this.state.runtimes);
    const info = this.state.runtimes.get(canonical);
    if (!info) throw new Error(`unknown runtime ${id}`);
    this.state.runtimes.set(canonical, withBinaryOverride(info, path));
    this.bus.emit("runtimes", [canonical]);
  }

  async setRuntimeEnv(id: string, env: Record<string, string> | null): Promise<void> {
    const canonical = canonicalRuntimeId(id, this.state.runtimes);
    const info = this.state.runtimes.get(canonical);
    if (!info) throw new Error(`unknown runtime ${id}`);
    this.state.runtimes.set(canonical, withEnvOverride(info, env));
    this.bus.emit("runtimes", [canonical]);
  }

  // ── projects & workspaces (32 §9) ────────────────────────────────────
  /** Repositories opened before this one, and which directories are not repositories yet. */
  readonly #projects = projects.mockProjects();

  recentProjects = async (): Promise<readonly RecentProject[]> => this.#projects.recents;

  /** Off the list, files untouched; forgetting the open project closes it. */
  forgetProject = async (repoRoot: string): Promise<readonly RecentProject[]> => {
    this.#projects.recents = this.#projects.recents.filter((r) => r.repoRoot !== repoRoot);
    this.#projectSnapshots.delete(repoRoot);
    if (this.state.project?.repoRoot === repoRoot) {
      this.state.project = null;
      this.bus.emit("project");
      this.bus.emit("areas");
    }
    return this.#projects.recents;
  };

  /** A directory that was not a repository becomes one; opening it then works. */
  async initRepository(dir: string): Promise<void> {
    this.#projects.plainDirs.delete(dir);
  }

  #frontDesk: FrontDeskConfig | null;
  frontDesk = async (): Promise<FrontDeskConfig | null> => this.#frontDesk;
  /** Channels of a listed project, as last read while it was open (the mock holds one tree). */
  readonly #channelsByRoot = new Map<string, readonly ProjectChannel[]>([
    [
      "/Users/me/work/storefront",
      [
        { id: "sf-checkout", title: "结账", openTasks: 2 },
        { id: "sf-catalog", title: "商品目录", openTasks: 0 },
      ],
    ],
  ]);
  projectChannels = async (repoRoot: string): Promise<readonly ProjectChannel[]> => {
    const project = this.state.project;
    if (repoRoot !== project?.repoRoot) return this.#channelsByRoot.get(repoRoot) ?? [];
    const [areas, tasks] = await Promise.all([this.areas(), this.tasks()]);
    const types = project.workTypes ?? [];
    const role = (id: string | undefined) => types.find((t) => t.id === id)?.role;
    const roots = new Set(
      areas.filter((a) => a.parentId === null && role(a.workType) === "project").map((a) => a.id),
    );
    const top = areas.filter((a) =>
      roots.size
        ? a.parentId !== null && roots.has(a.parentId) && role(a.workType) !== "project"
        : a.parentId === null,
    );
    const under = (id: string): Set<string> => {
      const all = new Set([id]);
      for (let grew = true; grew;) {
        grew = false;
        for (const a of areas)
          if (a.parentId && all.has(a.parentId) && !all.has(a.id)) {
            all.add(a.id);
            grew = true;
          }
      }
      return all;
    };
    const channels = top.map((a) => {
      const ids = under(a.id);
      const openTasks = tasks.filter(
        (t) => t.areaId !== null && ids.has(t.areaId) && !workIsClosed(types, t),
      ).length;
      return { id: a.id, title: a.title, openTasks };
    });
    this.#channelsByRoot.set(repoRoot, channels);
    return channels;
  };

  saveFrontDesk = async (config: FrontDeskConfig): Promise<FrontDeskConfig> => {
    this.#frontDesk = config;
    return config;
  };
  suggestedRepositories = async (limit = 5): Promise<readonly SuggestedRepository[]> =>
    projects.suggestedRepositories(this.#projects, limit);

  cloneRepository = async (url: string, into: string): Promise<string> =>
    projects.cloneRepository(url, into);

  remoteUrl = async (): Promise<string | null> =>
    this.state.project ? "git@github.com:align/align.git" : null;

  workspaceUsage = async (expectedRepoRoot?: string): Promise<WorkspaceUsage> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return projects.workspaceUsage(this.state);
  };

  cleanWorkspaces = async (expectedRepoRoot?: string): Promise<{ removed: string[] }> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return projects.cleanWorkspaces(this.state, this.bus);
  };

  /** Where a second window was asked to open; there is no window to make here. */
  windowRequests: string[] = [];

  async openProjectWindow(repoRoot: string): Promise<void> {
    this.windowRequests.push(repoRoot);
  }

  // ── channel pins, personal apps & global memories ────────────────────
  channelPins = async (
    channelId?: string,
    expectedRepoRoot?: string,
  ): Promise<readonly ChannelPin[]> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return workbenchExt.listChannelPins(this.state, channelId);
  };

  saveChannelPin = async (
    input: ChannelPinInput,
    expectedRepoRoot?: string,
  ): Promise<ChannelPin> => {
    this.#expectRepoRoot(expectedRepoRoot);
    return workbenchExt.saveChannelPin(this.state, this.bus, input);
  };

  removeChannelPin = async (pinId: string, expectedRepoRoot?: string): Promise<void> => {
    this.#expectRepoRoot(expectedRepoRoot);
    workbenchExt.removeChannelPin(this.state, this.bus, pinId);
  };

  personalApps = async (projectId?: string): Promise<readonly PersonalAppView[]> =>
    workbenchExt.listPersonalApps(this.state, projectId);

  savePersonalApp = async (input: SavePersonalAppInput): Promise<PersonalAppView> =>
    workbenchExt.savePersonalApp(this.state, this.bus, input);

  importDshPlugin = async (sourceDir: string): Promise<ImportDshPluginResult> =>
    workbenchExt.importDshPlugin(this.state, this.bus, sourceDir);

  removePersonalApp = async (appId: string): Promise<void> => {
    workbenchExt.removePersonalApp(this.state, this.bus, appId);
  };

  setPersonalAppChannels = async (
    appId: string,
    projectId: string,
    channelIds: readonly string[],
  ): Promise<AppChannelBinding> =>
    workbenchExt.setPersonalAppChannels(this.state, this.bus, appId, projectId, channelIds);

  pluginApiCatalog = async (): Promise<PluginRuntimeApiCatalog> => workbenchExt.pluginApiCatalog();

  personalAppRequest = async (
    appId: string,
    request: PersonalAppBridgeRequest,
    context?: PersonalAppBridgeContext,
  ): Promise<PersonalAppBridgeResponse> =>
    workbenchExt.personalAppRequest(this.state, appId, request, context, (input) =>
      this.createTask(input),
    );

  globalMemories = async (projectId?: string): Promise<readonly GlobalMemoryItem[]> =>
    workbenchExt.listGlobalMemories(this.state, projectId);

  saveGlobalMemory = async (input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem> =>
    workbenchExt.saveGlobalMemory(this.state, this.bus, input);

  seedStarterMemory = async (card: {
    readonly title: string;
    readonly body: string;
  }): Promise<GlobalMemoryItem | null> =>
    workbenchExt.seedStarterMemory(this.state, this.bus, card);

  removeGlobalMemory = async (memoryId: string): Promise<void> => {
    workbenchExt.removeGlobalMemory(this.state, this.bus, memoryId);
  };

  // ── lightweight tree blackboard ──────────────────────────────────────
  boardEntries = async (query?: BoardReadQuery): Promise<BoardReadResult> =>
    board.readBoardEntries(this.state, query);

  postBoardEntry = async (input: BoardPostInput): Promise<BoardEntry> =>
    board.postBoardEntry(this.state, this.bus, input);

  boardClaims = async (channelId?: string): Promise<readonly BoardClaim[]> =>
    board.listBoardClaims(this.state, channelId);

  claimBoardPaths = async (input: BoardClaimInput): Promise<BoardClaim> =>
    board.claimBoardPaths(this.state, this.bus, input);

  releaseBoardClaim = async (runId: string): Promise<void> => {
    board.releaseBoardClaim(this.state, this.bus, runId);
  };
}

/**
 * A believable earlier draft of a text. Prose loses its last paragraph and one
 * sentence reads shorter; structured files (JSON, YAML) keep their shape and
 * only lose their last entry. Same `ref` in, same text out, so a diff the
 * screen draws twice does not move.
 */
function olderVersion(content: string, ref: string, path = ""): string {
  if (/\.json$/.test(path)) return content;
  const lines = content.split("\n");
  const prose = /\.(md|txt)$/.test(path);
  const last = lines.findLastIndex((l) => l.trim().length > 0);
  if (last < 0) return content;
  // The last paragraph (or, outside prose, the last line) was added later.
  let start = last;
  if (prose) while (start > 0 && lines[start - 1]!.trim().length > 0) start -= 1;
  const kept = lines.slice(0, start > 0 ? start : last);
  const seed = [...ref].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const long = kept
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.length > 24 && !line.startsWith("#") && !line.startsWith("---"));
  const pick = prose ? long[seed % Math.max(long.length, 1)] : undefined;
  if (pick) {
    const cut = pick.line.lastIndexOf(" ", Math.floor(pick.line.length * 0.7));
    kept[pick.index] = pick.line
      .slice(0, cut > 8 ? cut : Math.floor(pick.line.length * 0.7))
      .trimEnd();
  }
  return [...kept, ""].join("\n").replace(/\n{2,}$/, "\n");
}
