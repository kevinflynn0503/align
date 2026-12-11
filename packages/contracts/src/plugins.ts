/**
 * Personal App & Cordis Plugin Kernel contracts (`@align/plugin-kernel`).
 * Personal Apps live under `~/.align/apps/<id>/` (owned by the user) and are
 * tagged onto projects and `#频道` via `~/.align/app-bindings.yaml`.
 */
export type PersonalAppSlot =
  "channel-pinned-tab" | "channel-inspector" | "sidebar-personal-app" | "global-page";

export type PersonalAppPermission = "read-work" | "write-work" | "storage" | "network";

export interface PluginToolDescriptor {
  readonly name: string;
  readonly description: string;
  readonly parametersSchema?: Readonly<Record<string, unknown>>;
}

export interface PersonalAppManifest {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly version: string;
  readonly entry: string;
  readonly slots: readonly PersonalAppSlot[];
  readonly permissions: readonly PersonalAppPermission[];
  readonly tools?: readonly PluginToolDescriptor[];
}

export interface AppChannelBinding {
  readonly appId: string;
  readonly projectId: string;
  readonly channelIds: readonly string[];
  readonly updatedAt: string;
}

export interface PersonalAppView {
  readonly manifest: PersonalAppManifest;
  readonly enabled: boolean;
  readonly entryUrl: string;
  readonly pinnedChannelIds: readonly string[];
  readonly sourceCode?: string;
  readonly updatedAt: string;
}

export interface SavePersonalAppInput {
  readonly id?: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly sourceCode?: string;
  readonly entryUrl?: string;
  readonly enabled?: boolean;
  readonly slots?: readonly PersonalAppSlot[];
  readonly permissions?: readonly PersonalAppPermission[];
  readonly tools?: readonly PluginToolDescriptor[];
}

export interface ImportDshPluginResult {
  readonly app: PersonalAppView;
  readonly sourceDir: string;
  readonly warnings: readonly string[];
}

/**
 * One `window.alignApp` call from a sandboxed app, carried to the Host so the
 * Host — not the renderer — enforces the manifest permissions and owns
 * storage, work reads/writes and network.
 */
export interface PersonalAppBridgeRequest {
  readonly requestId?: string;
  readonly action: string;
  readonly payload?: Readonly<Record<string, unknown>>;
}

/** Where the app is mounted; the channel a task is created in by default. */
export interface PersonalAppBridgeContext {
  readonly channelId?: string;
}

export interface PersonalAppBridgeResponse {
  readonly type: "align-app:response";
  readonly requestId: string;
  readonly appId: string;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: {
    readonly code: string;
    readonly message: string;
    readonly requiredPermission?: PersonalAppPermission;
  };
}

export interface GlobalMemoryItem {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly channelTag?: string;
  readonly projectId?: string;
  readonly updatedAt: string;
}

export interface SaveGlobalMemoryInput {
  readonly id?: string;
  readonly title: string;
  readonly body: string;
  readonly channelTag?: string;
  readonly projectId?: string;
}

export interface PluginRuntimeApiCatalog {
  readonly version: string;
  readonly slots: readonly PersonalAppSlot[];
  readonly hostMethods: readonly string[];
  readonly guestGlobal: "window.alignApp";
  readonly typesDts: string;
}
