import { DaemonHub } from "../daemon/hub.js";
import { assertTemplateSelection, templateSeed } from "../work/project-templates.js";
import type { ProjectTemplateOptions } from "@align/contracts";
import type {
  Agent,
  ProjectChannel,
  AppChannelBinding,
  Change,
  GlobalMemoryItem,
  ImportDshPluginResult,
  PersonalAppBridgeContext,
  PersonalAppBridgeRequest,
  PersonalAppBridgeResponse,
  PersonalAppView,
  PlatformDiagnostics,
  PluginRuntimeApiCatalog,
  FrontDeskConfig,
  RecentProject,
  Run,
  RuntimeInfo,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
  SuggestedRepository,
} from "@align/contracts";
import { PROTOCOL_VERSION } from "./rpc/protocol.js";
import { homedir, hostname, platform, arch } from "node:os";
import { join } from "node:path";

import { PersonalAppsHost, type PersonalAppHostManager } from "../plugins/index.js";
import { appWorkHandlers, type AppWorkSource } from "../plugins/work-bridge.js";
import { canonicalRoot } from "../work/store/project-registry.js";
import * as registry from "../work/store/project-registry.js";
import { readFrontDesk, writeFrontDesk } from "./front-desk.js";
import {
  DESK_AGENT_ID,
  deskAgent,
  deskRoot,
  ensureDeskRepository,
  writeDeskProjects,
} from "./desk.js";
import { mkdirSync } from "node:fs";
import { WorkflowFiles } from "../work/workflow.js";
import { channelOutline } from "../work/top-channels.js";
import { suggestRepositories } from "../workspace/suggested-repositories.js";
import * as projects from "../workspace/projects.js";
import { ProjectHost } from "./project-host.js";
import { RuntimeInfoStore } from "../runtime/info.js";
import { RuntimeRegistry } from "../runtime/index.js";
import { daemonDriver } from "../daemon/runtime.js";
import type { MaterialNetwork } from "../work/material-import.js";

/**
 * One Host, several open repositories (docs/product/32 §4.4 rule 6). The core
 * owns everything that is not a project — the runtime registry and its probe
 * results, the recent list, cloning and initialising — plus a `ProjectHost`
 * per repository root. Sessions come and go against it; a project nobody is
 * attached to and that is running nothing is closed again after
 * `idleProjectMs`.
 */

const IDLE_PROJECT_MS = 10 * 60_000;
const IDLE_CHECK_MS = 30_000;

export interface HostCoreOptions {
  /** The home directory whose CLI histories are read for suggestions; defaults to the user's. */
  readonly home?: string;
  /** Where runtime state lives; defaults to ~/.align. */
  readonly stateDir?: string;
  /** Compiled `mcp-stdio.js`; defaults to the one next to this module. */
  readonly mcpShimPath?: string;
  /**
   * Compiled `packages/cli/dist/main.js`. The `<stateDir>/bin/align` shim
   * execs it; defaults to the build next to this package.
   */
  readonly cliEntryPath?: string;
  /** How long an unattached, idle project is kept open; ten minutes by default. */
  readonly idleProjectMs?: number;
  /** How often idleness is checked; thirty seconds by default. */
  readonly idleCheckMs?: number;
  readonly materialNetwork?: MaterialNetwork;
  readonly personalAppsManager?: PersonalAppHostManager;
  /**
   * The agent runtime, which runs the CLIs: its log, and the `align-runtime`
   * executable (default: ALIGN_RUNTIME_BIN, then the desktop build). It starts
   * the first time a CLI is asked about or run.
   */
  readonly daemon?: { readonly log?: (line: string) => void; readonly binary?: string };
}

export class HostCore {
  readonly stateDir: string;
  readonly startedAt = new Date().toISOString();
  readonly #options: HostCoreOptions;
  readonly #projects = new Map<string, ProjectHost>();
  readonly #opening = new Map<string, Promise<ProjectHost>>();
  readonly #idleSince = new Map<string, number>();
  readonly #daemon: DaemonHub;
  /** One instance per runtime for the whole Host (32 §5.2). */
  readonly #runtimes: RuntimeRegistry;
  /** What the daemon reported for the settings page; asked only on request (32 §5.3). */
  readonly #runtimeInfo: RuntimeInfoStore;
  readonly #plugins: PersonalAppsHost;
  /** The state directory is migrated to the current layout once, before any project is read. */
  readonly #layout: Promise<void>;
  readonly #listeners = new Set<(change: Change) => void>();
  #sweeper: ReturnType<typeof setInterval> | null = null;
  #closed = false;
  #shutdownSealed = false;

  constructor(options: HostCoreOptions = {}) {
    this.#options = options;
    this.stateDir = options.stateDir ?? join(homedir(), ".align");
    this.#layout = registry.migrateStateLayout(this.stateDir);
    this.#layout.catch(() => undefined);
    this.#daemon = new DaemonHub({
      stateDir: this.stateDir,
      ...(options.daemon?.log ? { log: options.daemon.log } : {}),
      ...(options.daemon?.binary ? { binary: options.daemon.binary } : {}),
    });
    this.#runtimes = new RuntimeRegistry(daemonDriver(this.#daemon));
    this.#runtimeInfo = new RuntimeInfoStore(this.#runtimes, this.stateDir);
    this.#plugins = new PersonalAppsHost({
      stateDir: this.stateDir,
      onChanged: (collection) => this.#emit({ collection }),
      ...(options.personalAppsManager ? { manager: options.personalAppsManager } : {}),
    });
  }

  // ── projects ─────────────────────────────────────────────────────────
  /**
   * The project for `repoRoot`, opening it if this is the first caller. A
   * second window or CLI client asking for a repository that is already open
   * joins it; rebuilding the store and engine here would sweep every live Run
   * as an orphan (32 §4.2).
   */
  async open(
    repoRoot: string,
    template?: ProjectTemplateOptions,
    listed = true,
  ): Promise<ProjectHost> {
    if (this.#closed || this.#shutdownSealed) throw new Error("Host core is closed");
    if (template?.templateId) await templateSeed(template);
    if (this.#closed || this.#shutdownSealed) throw new Error("Host core is closed");
    await this.#layout;
    const root = canonicalRoot(repoRoot);
    const already = this.#projects.get(root);
    if (already) {
      await already.refresh();
      assertTemplateSelection((await already.projectConfiguration(root)).template ?? {}, template);
      return already;
    }
    const pending = this.#opening.get(root);
    if (pending) {
      const project = await pending;
      assertTemplateSelection((await project.projectConfiguration(root)).template ?? {}, template);
      return project;
    }
    const opening = ProjectHost.open(root, {
      ...(template ? { template } : {}),
      ...(listed ? {} : { listed: false }),
      stateDir: this.stateDir,
      mcpShimPath: this.#options.mcpShimPath,
      cliEntryPath: this.#options.cliEntryPath,
      runtimes: this.#runtimes,
      runtimeStatus: () => this.#runtimeInfo.list(),
      pluginApiCatalog: () => this.pluginApiCatalog(),
      personalAppCallbacks: {
        personalApps: (projectId) => this.personalApps(projectId),
        savePersonalApp: (input) => this.savePersonalApp(input),
        removePersonalApp: (appId) => this.removePersonalApp(appId),
        setPersonalAppChannels: (appId, projectId, channelIds) =>
          this.setPersonalAppChannels(appId, projectId, channelIds),
      },
      globalMemories: (projectId) => this.globalMemories(projectId),
      saveGlobalMemory: (input) => this.saveGlobalMemory(input),
      knownSkillRoots: async () => [
        ...new Set([
          ...this.#projects.keys(),
          ...this.#opening.keys(),
          ...(await registry.knownProjectRoots(this.stateDir)),
        ]),
      ],
      ...(this.#options.materialNetwork ? { materialNetwork: this.#options.materialNetwork } : {}),
    })
      .then((project) => {
        this.#projects.set(root, project);
        this.#arm();
        return project;
      })
      .finally(() => this.#opening.delete(root));
    this.#opening.set(root, opening);
    return opening;
  }

  /** The repositories this Host is serving right now. */
  get openProjects(): readonly ProjectHost[] {
    return [...this.#projects.values()];
  }

  /** Runs that are executing or parked, across every open repository. */
  liveRuns(): readonly Run[] {
    return this.openProjects.flatMap((p) => [...p.liveRuns()]);
  }

  diagnostics(project: ProjectHost | null): PlatformDiagnostics {
    return {
      status: "ready",
      protocolVersion: PROTOCOL_VERSION,
      machine: { hostname: hostname(), platform: platform(), arch: arch() },
      process: {
        pid: process.pid,
        version: process.env.ALIGN_HOST_VERSION ?? "development",
        startedAt: this.startedAt,
        mode: process.env.ALIGN_HOST_MODE === "inproc" ? "embedded" : "standalone",
      },
      project: project
        ? {
            id: project.info.id,
            name: project.info.name,
            repoRoot: project.repoRoot,
            sessions: project.sessions,
            liveRuns: project.liveRuns().length,
          }
        : null,
      openProjects: this.#projects.size,
      liveRuns: this.liveRuns().length,
      logRef: "host.log",
    };
  }

  get admissionBusy(): boolean {
    return this.#opening.size > 0 || this.openProjects.some((project) => project.admissionBusy);
  }

  /** No await between the global check and sealing every execution admission. */
  requestIdleShutdown(rpcBusy = false): { status: "busy" | "accepted"; liveRuns: number } {
    const liveRuns = this.liveRuns().length;
    if (this.#shutdownSealed) return { status: "accepted", liveRuns: 0 };
    if (rpcBusy || this.admissionBusy) return { status: "busy", liveRuns };
    this.#shutdownSealed = true;
    for (const project of this.openProjects) project.sealAdmission();
    return { status: "accepted", liveRuns: 0 };
  }

  /** Closes every project. What the Host process does on its way out. */
  async close(graceMs = 5000): Promise<void> {
    this.#closed = true;
    await Promise.allSettled(this.#opening.values());
    this.#disarm();
    const open = this.openProjects;
    this.#projects.clear();
    this.#idleSince.clear();
    await Promise.all(open.map((p) => p.close(graceMs).catch(() => undefined)));
    await this.#plugins.dispose().catch(() => undefined);
    await this.#daemon.close().catch(() => undefined);
  }

  #arm(): void {
    if (this.#sweeper) return;
    this.#sweeper = setInterval(() => this.#sweep(), this.#options.idleCheckMs ?? IDLE_CHECK_MS);
    this.#sweeper.unref?.();
  }

  #disarm(): void {
    if (this.#sweeper) clearInterval(this.#sweeper);
    this.#sweeper = null;
  }

  /** Drops a project nobody is attached to and that has nothing running. */
  #sweep(): void {
    const limit = this.#options.idleProjectMs ?? IDLE_PROJECT_MS;
    for (const [root, project] of [...this.#projects]) {
      if (project.sessions > 0 || project.admissionBusy) {
        this.#idleSince.delete(root);
        continue;
      }
      const since = this.#idleSince.get(root) ?? Date.now();
      this.#idleSince.set(root, since);
      if (Date.now() - since < limit) continue;
      this.#projects.delete(root);
      this.#idleSince.delete(root);
      void project.close().catch(() => undefined);
    }
    if (this.#projects.size === 0) this.#disarm();
  }

  // ── everything that is not a project ─────────────────────────────────
  /** Changes the whole Host makes, `runtimes` today; a project has its own. */
  subscribe(listener: (change: Change) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(change: Change): void {
    for (const l of this.#listeners) l(change);
  }

  runtimes = (): Promise<readonly RuntimeInfo[]> => this.#runtimeInfo.list();

  async probeRuntimes(ids?: readonly string[]): Promise<readonly RuntimeInfo[]> {
    const probed = await this.#runtimeInfo.probe(ids);
    this.#emit({ collection: "runtimes", ids: probed.map((r) => r.id) });
    return probed;
  }

  async setRuntimeBinary(id: string, path: string | null): Promise<void> {
    await this.#runtimeInfo.setBinary(id, path);
    this.#emit({ collection: "runtimes", ids: [id] });
  }

  async setRuntimeEnv(id: string, env: Record<string, string> | null): Promise<void> {
    await this.#runtimeInfo.setEnv(id, env);
    this.#emit({ collection: "runtimes", ids: [id] });
  }

  recentProjects = async (): Promise<readonly RecentProject[]> => {
    await this.#layout;
    return registry.readRecents(this.stateDir);
  };
  suggestedRepositories = (limit?: number): Promise<readonly SuggestedRepository[]> =>
    suggestRepositories(this.stateDir, limit, this.#options.home);
  frontDesk = async (): Promise<FrontDeskConfig | null> => {
    await this.#layout;
    return readFrontDesk(this.stateDir);
  };
  saveFrontDesk = async (config: FrontDeskConfig): Promise<FrontDeskConfig> => {
    await this.#layout;
    const saved = await writeFrontDesk(this.stateDir, config);
    // an open desk takes the new choice for its next turn
    if (this.#projects.has(this.deskRoot)) await this.desk();
    return saved;
  };

  /** Readers for projects the sidebar lists but no window has open; reads only, starts nothing. */
  readonly #channelReaders = new Map<string, WorkflowFiles>();
  projectChannels = async (repoRoot: string): Promise<readonly ProjectChannel[]> => {
    const root = canonicalRoot(repoRoot);
    const open = this.#projects.get(root);
    let files = this.#channelReaders.get(root);
    if (!open && !files) {
      if (!(await WorkflowFiles.exists(root))) return [];
      files = new WorkflowFiles(root);
      this.#channelReaders.set(root, files);
    }
    const [areas, tasks, project] = open
      ? await Promise.all([open.areas(), open.tasks(), Promise.resolve(open.info)])
      : await Promise.all([files!.readAreas(), files!.readTasks(), files!.readProject()]);
    return channelOutline(areas, tasks, project.workTypes ?? []);
  };

  // ── the front desk (architecture.md §1.2) ────────────────────────────
  frontDeskConversation = async (): Promise<{ root: string; agent: Agent } | null> => {
    const desk = await this.desk();
    if (!desk) return null;
    const agent = (await desk.agents()).find((a) => a.id === DESK_AGENT_ID);
    return agent ? { root: desk.repoRoot, agent } : null;
  };
  /** Where the front desk's own project lives; a window's call naming this root goes there. */
  get deskRoot(): string {
    const root = deskRoot(this.stateDir);
    mkdirSync(root, { recursive: true });
    return canonicalRoot(root);
  }

  /**
   * The front desk's project, opened on first use: its Agent follows the person's front-desk
   * choice and its list of projects is refreshed. Null until a front desk has been chosen.
   */
  desk = async (): Promise<ProjectHost | null> => {
    await this.#layout;
    const config = await readFrontDesk(this.stateDir);
    if (!config) return null;
    const root = await ensureDeskRepository(this.stateDir);
    await writeDeskProjects(root, await registry.readRecents(this.stateDir));
    const fresh = !this.#projects.has(canonicalRoot(root));
    const project = await this.open(root, undefined, false);
    if (fresh) project.subscribe((change) => this.#emit(change));
    const agent = deskAgent(config);
    const known = (await project.agents()).find((a) => a.id === agent.id);
    if (
      !known ||
      known.name !== agent.name ||
      known.runtime !== agent.runtime ||
      known.model !== agent.model ||
      known.effort !== agent.effort ||
      known.instructions !== agent.instructions
    )
      await project.saveAgent(agent);
    if (project.info.coordinatorId !== agent.id)
      await project.updateProject({ coordinatorId: agent.id });
    return project;
  };
  /** Forgets a repository; one nobody is attached to and nothing runs in is closed now. */
  forgetProject = async (repoRoot: string): Promise<readonly RecentProject[]> => {
    const root = canonicalRoot(repoRoot);
    const open = this.#projects.get(root);
    if (open && open.sessions === 0 && !open.admissionBusy && open.liveRuns().length === 0) {
      this.#projects.delete(root);
      this.#idleSince.delete(root);
      void open.close().catch(() => undefined);
      if (this.#projects.size === 0) this.#disarm();
    }
    await this.#layout;
    return registry
      .unlistProject(this.stateDir, root)
      .then(() => registry.readRecents(this.stateDir));
  };
  initRepository = (dir: string): Promise<void> => projects.initRepository(dir);
  cloneRepository = (url: string, into: string): Promise<string> =>
    projects.cloneRepository(url, into);

  personalApps = async (projectId?: string): Promise<readonly PersonalAppView[]> => {
    return this.#plugins.personalApps(projectId);
  };
  savePersonalApp = async (input: SavePersonalAppInput): Promise<PersonalAppView> => {
    const saved = await this.#plugins.savePersonalApp(input);
    this.#emit({ collection: "personalApps", ids: [saved.manifest.id] });
    return saved;
  };
  importDshPlugin = async (sourceDir: string): Promise<ImportDshPluginResult> => {
    const imported = await this.#plugins.importDshPlugin(sourceDir);
    this.#emit({ collection: "personalApps", ids: [imported.app.manifest.id] });
    return imported;
  };
  removePersonalApp = async (appId: string): Promise<void> => {
    await this.#plugins.removePersonalApp(appId);
    this.#emit({ collection: "personalApps", ids: [appId] });
  };
  setPersonalAppChannels = async (
    appId: string,
    projectId: string,
    channelIds: readonly string[],
  ): Promise<AppChannelBinding> => {
    const binding = await this.#plugins.setPersonalAppChannels(appId, projectId, channelIds);
    this.#emit({ collection: "personalApps", ids: [appId] });
    return binding;
  };
  pluginApiCatalog = (): Promise<PluginRuntimeApiCatalog> => this.#plugins.pluginApiCatalog();
  /** Work reads and task creation go to `project`, the one the calling session is on. */
  personalAppRequest = (
    appId: string,
    request: PersonalAppBridgeRequest,
    context: PersonalAppBridgeContext | undefined,
    project: AppWorkSource | null,
  ): Promise<PersonalAppBridgeResponse> =>
    this.#plugins.personalAppRequest(appId, request, appWorkHandlers(project, context));
  globalMemories = (projectId?: string): Promise<readonly GlobalMemoryItem[]> =>
    this.#plugins.globalMemories(projectId);
  saveGlobalMemory = async (input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem> => {
    const saved = await this.#plugins.saveGlobalMemory(input);
    this.#emit({ collection: "memories", ids: [saved.id] });
    return saved;
  };
  seedStarterMemory = async (input: {
    readonly title: string;
    readonly body: string;
  }): Promise<GlobalMemoryItem | null> => {
    const seeded = await this.#plugins.seedStarterMemory(input);
    if (seeded) this.#emit({ collection: "memories", ids: [seeded.id] });
    return seeded;
  };
  removeGlobalMemory = async (memoryId: string): Promise<void> => {
    await this.#plugins.removeGlobalMemory(memoryId);
    this.#emit({ collection: "memories", ids: [memoryId] });
  };
}
