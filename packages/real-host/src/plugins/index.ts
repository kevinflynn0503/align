import type {
  AppChannelBinding,
  GlobalMemoryItem,
  ImportDshPluginResult,
  PersonalAppBridgeRequest,
  PersonalAppBridgeResponse,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
} from "@align/contracts";
import {
  createPersonalAppHost,
  type PersonalAppHostManager,
  type SandboxHostHandlers,
} from "@align/plugin-kernel/host";

export type { PersonalAppHostManager, SandboxHostHandlers };

export interface PersonalAppsHostOptions {
  readonly stateDir: string;
  readonly seedDefaults?: boolean;
  readonly watchApps?: boolean;
  readonly sandboxHandlers?: SandboxHostHandlers;
  readonly onChanged?: (collection: "personalApps" | "memories") => void;
  readonly manager?: PersonalAppHostManager;
}

/** Lazy Host adapter over `@align/plugin-kernel/host` for personal apps and global memories (`~/.align/`). */
export class PersonalAppsHost {
  #manager: PersonalAppHostManager | null;

  constructor(private readonly options: PersonalAppsHostOptions) {
    this.#manager = options.manager ?? null;
  }

  #ensure(): PersonalAppHostManager {
    if (!this.#manager) {
      this.#manager = createPersonalAppHost({
        stateDir: this.options.stateDir,
        ...(this.options.seedDefaults !== undefined
          ? { seedDefaults: this.options.seedDefaults }
          : {}),
        ...(this.options.watchApps !== undefined ? { watchApps: this.options.watchApps } : {}),
        ...(this.options.sandboxHandlers ? { sandboxHandlers: this.options.sandboxHandlers } : {}),
        ...(this.options.onChanged ? { onChanged: this.options.onChanged } : {}),
      });
    }
    return this.#manager;
  }

  personalApps(projectId?: string): Promise<readonly PersonalAppView[]> {
    return this.#ensure().listApps(projectId);
  }

  savePersonalApp(input: SavePersonalAppInput): Promise<PersonalAppView> {
    return this.#ensure().saveApp(input);
  }

  importDshPlugin(sourceDir: string): Promise<ImportDshPluginResult> {
    return this.#ensure().importDshPlugin(sourceDir);
  }

  removePersonalApp(appId: string): Promise<void> {
    return this.#ensure().removeApp(appId);
  }

  setPersonalAppChannels(
    appId: string,
    projectId: string,
    channelIds: readonly string[],
  ): Promise<AppChannelBinding> {
    return this.#ensure().setAppChannels(appId, projectId, channelIds);
  }

  async pluginApiCatalog(): Promise<PluginRuntimeApiCatalog> {
    return this.#ensure().apiCatalog();
  }

  /** One `window.alignApp` call; the kernel enforces the manifest permissions. */
  personalAppRequest(
    appId: string,
    request: PersonalAppBridgeRequest,
    handlers?: SandboxHostHandlers,
  ): Promise<PersonalAppBridgeResponse> {
    return this.#ensure().handleSandboxMessage(
      appId,
      { ...request, type: "align-app:request" },
      handlers,
    );
  }

  globalMemories(projectId?: string): Promise<readonly GlobalMemoryItem[]> {
    return this.#ensure().listMemories(projectId);
  }

  saveGlobalMemory(input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem> {
    return this.#ensure().saveMemory(input);
  }

  seedStarterMemory(input: {
    readonly title: string;
    readonly body: string;
  }): Promise<GlobalMemoryItem | null> {
    return this.#ensure().seedStarterMemory(input);
  }

  removeGlobalMemory(memoryId: string): Promise<void> {
    return this.#ensure().removeMemory(memoryId);
  }

  async dispose(): Promise<void> {
    const active = this.#manager;
    this.#manager = null;
    if (active) await active.dispose();
  }
}
