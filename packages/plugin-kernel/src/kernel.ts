/**
 * Isomorphic Cordis-inspired reversible plugin microkernel & runtime API catalog (`@align/plugin-kernel`).
 *
 * Derived from MIT-licensed `deepseek-ai/deepseek-harness` @ `da0d9842537f4ce472691d53ad9467eaa5a0b0a8`:
 * - `vendor/cordis/src/{context.ts,fiber.ts,registry.ts}` (Copyright (c) 2026 DeepSeek / Cordis contributors)
 * - `packages/client/ui-slots/src/client/renderer.ts` (monotonic slot ledger & snapshot caching)
 * - `packages/extensions/tool-cordis/src/index.ts` & `cordis-*-runner/src/*api-catalog.ts` (runtime API catalog)
 * See `third_party/dsh/README.md` and `third_party/dsh/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/ORIGIN.json`.
 *
 * Browser-safe: ZERO `node:*`, `electron`, or `@align/real-host` imports.
 */
import type {
  PersonalAppPermission,
  PersonalAppSlot,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  PluginToolDescriptor,
} from "@align/contracts";

export const ALIGN_PLUGIN_KERNEL_VERSION = "1.0.0";

export const PERSONAL_APP_SLOTS: readonly PersonalAppSlot[] = [
  "channel-pinned-tab",
  "channel-inspector",
  "sidebar-personal-app",
  "global-page",
] as const;

export const PERSONAL_APP_PERMISSIONS: readonly PersonalAppPermission[] = [
  "read-work",
  "write-work",
  "storage",
  "network",
] as const;

export type AlignSandboxAction =
  "getContext" | "readWork" | "createTask" | "getStorage" | "setStorage" | "fetch";

export const ALIGN_SANDBOX_ACTIONS: readonly AlignSandboxAction[] = [
  "getContext",
  "readWork",
  "createTask",
  "getStorage",
  "setStorage",
  "fetch",
] as const;

export interface AlignSandboxRequest {
  readonly type: "align-app:request";
  readonly requestId: string;
  readonly appId?: string;
  readonly action: AlignSandboxAction;
  readonly payload?: Readonly<Record<string, unknown>>;
}

export type AlignSandboxErrorCode =
  "PERMISSION_DENIED" | "APP_NOT_FOUND" | "APP_DISABLED" | "INVALID_REQUEST" | "HANDLER_ERROR";

export interface AlignSandboxError {
  readonly code: AlignSandboxErrorCode;
  readonly message: string;
  readonly requiredPermission?: PersonalAppPermission;
}

export interface AlignSandboxResponse {
  readonly type: "align-app:response";
  readonly requestId: string;
  readonly appId: string;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: AlignSandboxError;
}

const ACTION_PERMISSION_MAP: Readonly<
  Record<AlignSandboxAction, PersonalAppPermission | undefined>
> = {
  getContext: undefined,
  readWork: "read-work",
  createTask: "write-work",
  getStorage: "storage",
  setStorage: "storage",
  fetch: "network",
};

export function isAlignSandboxAction(value: unknown): value is AlignSandboxAction {
  return typeof value === "string" && (ALIGN_SANDBOX_ACTIONS as readonly string[]).includes(value);
}

export function requiredPermissionForAction(
  action: AlignSandboxAction,
): PersonalAppPermission | undefined {
  return ACTION_PERMISSION_MAP[action];
}

export function hasAppPermission(
  permissions: readonly PersonalAppPermission[],
  action: AlignSandboxAction,
):
  | { readonly allowed: true }
  | { readonly allowed: false; readonly required: PersonalAppPermission } {
  const required = requiredPermissionForAction(action);
  if (required === undefined || permissions.includes(required)) {
    return { allowed: true };
  }
  return { allowed: false, required };
}

export type PluginDisposer = () => void | Promise<void>;
export type PluginEffectSetup = () => void | PluginDisposer;

export interface SlotContribution<P = Readonly<Record<string, unknown>>> {
  readonly id: string;
  readonly slot: PersonalAppSlot;
  readonly pluginId: string;
  readonly title?: string;
  readonly order?: number;
  readonly app?: PersonalAppView;
  readonly render?: (props: P) => unknown;
}

export interface SlotContributionInput<P = Readonly<Record<string, unknown>>> {
  readonly id: string;
  readonly pluginId?: string;
  readonly title?: string;
  readonly order?: number;
  readonly app?: PersonalAppView;
  readonly render?: (props: P) => unknown;
}

export interface RegisteredPluginTool {
  readonly pluginId: string;
  readonly descriptor: PluginToolDescriptor;
  readonly execute?: (args: Readonly<Record<string, unknown>>) => unknown | Promise<unknown>;
}

export interface AlignPluginContext {
  readonly pluginId: string;
  provide<T = unknown>(name: string, value: T): () => void;
  inject<T = unknown>(name: string): T | undefined;
  inject(
    deps: string | readonly string[],
    callback: (ctx: AlignPluginContext) => void | PluginDisposer,
  ): () => void;
  effect(setup: PluginEffectSetup): () => Promise<void>;
  slot<P = Readonly<Record<string, unknown>>>(
    slotName: PersonalAppSlot,
    entry: SlotContributionInput<P>,
  ): () => void;
  tool(
    descriptor: PluginToolDescriptor,
    execute?: (args: Readonly<Record<string, unknown>>) => unknown | Promise<unknown>,
  ): () => void;
}

export type AlignPluginFunction<C = undefined> = (
  ctx: AlignPluginContext,
  config: C,
) => void | PluginDisposer | Promise<void | PluginDisposer>;

export interface AlignPluginObject<C = undefined> {
  readonly id?: string;
  readonly name?: string;
  readonly inject?: readonly string[];
  apply(ctx: AlignPluginContext, config: C): void | PluginDisposer | Promise<void | PluginDisposer>;
}

export type AlignPluginDefinition<C = undefined> = AlignPluginFunction<C> | AlignPluginObject<C>;

export interface AlignPluginHandle {
  readonly id: string;
  readonly isDisposed: boolean;
  dispose(): Promise<void>;
}

interface InternalSlotRecord {
  readonly seq: number;
  readonly contribution: SlotContribution<Readonly<Record<string, unknown>>>;
}

interface ServiceProviderRecord {
  readonly token: symbol;
  readonly pluginId: string;
  readonly value: unknown;
}

const EMPTY_SLOT_ENTRIES: readonly SlotContribution[] = Object.freeze([]);

/**
 * Reversible plugin microkernel inspired by Cordis fibers and DeepSeek Harness `ui-slots`.
 * Every side-effect (`provide`, `slot`, `tool`, `effect`, reactive `inject`) registered within
 * a plugin's context is bound to its fiber and torn down in LIFO order on unload.
 */
export class AlignPluginKernel {
  private readonly services = new Map<string, ServiceProviderRecord>();
  private readonly serviceListeners = new Set<() => void>();
  private readonly slots = new Map<PersonalAppSlot, InternalSlotRecord[]>();
  private readonly slotSnapshots = new Map<PersonalAppSlot, readonly SlotContribution[]>();
  private readonly slotVersions = new Map<PersonalAppSlot, number>();
  private readonly slotListeners = new Map<PersonalAppSlot, Set<() => void>>();
  private readonly globalListeners = new Set<() => void>();
  private readonly tools = new Map<symbol, RegisteredPluginTool>();
  private readonly fibers = new Map<string, AlignPluginHandle>();
  private readonly rootEffects: Array<() => Promise<void>> = [];
  private seqCounter = 0;
  private pluginCounter = 0;
  private disposed = false;

  provide<T = unknown>(name: string, value: T, ownerPluginId = "root"): () => void {
    this.assertActive();
    const token = Symbol(name);
    this.services.set(name, { token, pluginId: ownerPluginId, value });
    this.notifyServiceChange();
    this.notifyGlobalChange();

    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const current = this.services.get(name);
      if (current?.token === token) {
        this.services.delete(name);
        this.notifyServiceChange();
        this.notifyGlobalChange();
      }
    };
  }

  getService<T = unknown>(name: string): T | undefined {
    return this.services.get(name)?.value as T | undefined;
  }

  inject<T = unknown>(name: string): T | undefined;
  inject(
    deps: string | readonly string[],
    callback: (ctx: AlignPluginContext) => void | PluginDisposer,
  ): () => void;
  inject<T = unknown>(
    depsOrName: string | readonly string[],
    callback?: (ctx: AlignPluginContext) => void | PluginDisposer,
  ): (T | undefined) | (() => void) {
    if (callback === undefined) {
      if (typeof depsOrName !== "string") {
        throw new TypeError("Synchronous inject(name) requires a single service name");
      }
      return this.getService<T>(depsOrName);
    }
    return this.watchDependencies("root", depsOrName, callback);
  }

  effect(setup: PluginEffectSetup): () => Promise<void> {
    this.assertActive();
    const disposeEffect = this.runEffectSetup(setup);
    this.rootEffects.push(disposeEffect);
    return disposeEffect;
  }

  slot<P = Readonly<Record<string, unknown>>>(
    slotName: PersonalAppSlot,
    entry: SlotContributionInput<P>,
  ): () => void {
    this.assertActive();
    const seq = ++this.seqCounter;
    const contribution: SlotContribution<Readonly<Record<string, unknown>>> = {
      id: entry.id,
      slot: slotName,
      pluginId: entry.pluginId ?? "root",
      ...(entry.title !== undefined ? { title: entry.title } : {}),
      ...(entry.order !== undefined ? { order: entry.order } : {}),
      ...(entry.app !== undefined ? { app: entry.app } : {}),
      ...(entry.render !== undefined
        ? { render: entry.render as (props: Readonly<Record<string, unknown>>) => unknown }
        : {}),
    };

    const existing = (this.slots.get(slotName) ?? []).filter(
      (item) => item.contribution.id !== contribution.id,
    );
    existing.push({ seq, contribution });
    existing.sort(
      (a, b) => (a.contribution.order ?? 0) - (b.contribution.order ?? 0) || a.seq - b.seq,
    );
    this.slots.set(slotName, existing);
    this.bumpSlot(slotName);

    let removed = false;
    return () => {
      if (removed) return;
      removed = true;
      const list = this.slots.get(slotName);
      if (!list) return;
      const next = list.filter((item) => item.seq !== seq);
      if (next.length === list.length) return;
      if (next.length === 0) {
        this.slots.delete(slotName);
      } else {
        this.slots.set(slotName, next);
      }
      this.bumpSlot(slotName);
    };
  }

  entriesOfSlot(slotName: PersonalAppSlot): readonly SlotContribution[] {
    const cached = this.slotSnapshots.get(slotName);
    if (cached !== undefined) return cached;
    const records = this.slots.get(slotName);
    if (!records || records.length === 0) {
      this.slotSnapshots.set(slotName, EMPTY_SLOT_ENTRIES);
      return EMPTY_SLOT_ENTRIES;
    }
    const snapshot = Object.freeze(records.map((item) => item.contribution));
    this.slotSnapshots.set(slotName, snapshot);
    return snapshot;
  }

  getSlotVersion(slotName: PersonalAppSlot): number {
    return this.slotVersions.get(slotName) ?? 0;
  }

  subscribeSlot(slotName: PersonalAppSlot, listener: () => void): () => void {
    let listeners = this.slotListeners.get(slotName);
    if (!listeners) {
      listeners = new Set();
      this.slotListeners.set(slotName, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners?.delete(listener);
    };
  }

  subscribe(listener: () => void): () => void {
    this.globalListeners.add(listener);
    return () => {
      this.globalListeners.delete(listener);
    };
  }

  tool(
    descriptor: PluginToolDescriptor,
    execute?: (args: Readonly<Record<string, unknown>>) => unknown | Promise<unknown>,
    pluginId = "root",
  ): () => void {
    this.assertActive();
    const token = Symbol(descriptor.name);
    this.tools.set(token, {
      pluginId,
      descriptor,
      ...(execute !== undefined ? { execute } : {}),
    });
    this.notifyGlobalChange();

    let removed = false;
    return () => {
      if (removed) return;
      removed = true;
      if (this.tools.delete(token)) {
        this.notifyGlobalChange();
      }
    };
  }

  activeTools(): readonly PluginToolDescriptor[] {
    const seen = new Set<string>();
    const result: PluginToolDescriptor[] = [];
    for (const entry of this.tools.values()) {
      if (seen.has(entry.descriptor.name)) continue;
      seen.add(entry.descriptor.name);
      result.push(entry.descriptor);
    }
    return result;
  }

  registeredTools(): readonly RegisteredPluginTool[] {
    return [...this.tools.values()];
  }

  registerPlugin<C = undefined>(plugin: AlignPluginDefinition<C>, config?: C): AlignPluginHandle;
  registerPlugin<C = undefined>(
    id: string,
    plugin: AlignPluginDefinition<C>,
    config?: C,
  ): AlignPluginHandle;
  registerPlugin<C = undefined>(
    idOrPlugin: string | AlignPluginDefinition<C>,
    pluginOrConfig?: AlignPluginDefinition<C> | C,
    maybeConfig?: C,
  ): AlignPluginHandle {
    this.assertActive();

    let id: string;
    let definition: AlignPluginDefinition<C>;
    let config: C;

    if (typeof idOrPlugin === "string") {
      id = idOrPlugin;
      definition = pluginOrConfig as AlignPluginDefinition<C>;
      config = maybeConfig as C;
    } else {
      definition = idOrPlugin;
      config = pluginOrConfig as C;
      const inferred =
        typeof definition === "function"
          ? definition.name
          : (definition.id ?? definition.name ?? "");
      id = inferred.trim().length > 0 ? inferred.trim() : `plugin-${++this.pluginCounter}`;
    }

    const previous = this.fibers.get(id);
    if (previous !== undefined) {
      void previous.dispose();
    }

    const cleanups: Array<() => void | Promise<void>> = [];
    let fiberDisposed = false;

    const recordCleanup = (fn: () => void | Promise<void>): void => {
      if (fiberDisposed) {
        void fn();
        return;
      }
      cleanups.push(fn);
    };

    const ctx = this.createScopedContext(id, recordCleanup, () => fiberDisposed);

    const invokeApply = (): void => {
      const outcome =
        typeof definition === "function" ? definition(ctx, config) : definition.apply(ctx, config);
      if (typeof outcome === "function") {
        recordCleanup(outcome);
      } else if (
        outcome !== undefined &&
        typeof (outcome as PromiseLike<unknown>).then === "function"
      ) {
        void Promise.resolve(outcome).then((resolved) => {
          if (typeof resolved === "function") {
            recordCleanup(resolved);
          }
        });
      }
    };

    const requiredDeps =
      typeof definition === "object" && definition !== null && definition.inject?.length
        ? definition.inject
        : undefined;

    if (requiredDeps !== undefined) {
      const stopWatch = this.watchDependencies(id, requiredDeps, () => {
        invokeApply();
        return undefined;
      });
      recordCleanup(stopWatch);
    } else {
      invokeApply();
    }

    let disposalPromise: Promise<void> | undefined;
    const handle: AlignPluginHandle = {
      id,
      get isDisposed() {
        return fiberDisposed;
      },
      dispose: () => {
        if (disposalPromise !== undefined) return disposalPromise;
        fiberDisposed = true;
        if (this.fibers.get(id) === handle) {
          this.fibers.delete(id);
        }
        const pendingAsync: PromiseLike<unknown>[] = [];
        for (let idx = cleanups.length - 1; idx >= 0; idx--) {
          const fn = cleanups[idx];
          if (!fn) continue;
          const res = fn();
          if (res !== undefined && typeof (res as PromiseLike<unknown>).then === "function") {
            pendingAsync.push(res);
          }
        }
        cleanups.length = 0;
        this.notifyGlobalChange();
        disposalPromise =
          pendingAsync.length > 0
            ? Promise.all(pendingAsync).then(() => undefined)
            : Promise.resolve();
        return disposalPromise;
      },
    };

    this.fibers.set(id, handle);
    this.notifyGlobalChange();
    return handle;
  }

  hasPlugin(id: string): boolean {
    return this.fibers.has(id);
  }

  listPluginIds(): readonly string[] {
    return [...this.fibers.keys()];
  }

  async unloadPlugin(id: string): Promise<boolean> {
    const handle = this.fibers.get(id);
    if (!handle) return false;
    await handle.dispose();
    return true;
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;

    const handles = [...this.fibers.values()].reverse();
    this.fibers.clear();
    for (const handle of handles) {
      await handle.dispose();
    }

    for (let idx = this.rootEffects.length - 1; idx >= 0; idx--) {
      const disposeRoot = this.rootEffects[idx];
      if (disposeRoot) await disposeRoot();
    }
    this.rootEffects.length = 0;

    this.services.clear();
    this.slots.clear();
    this.slotSnapshots.clear();
    this.tools.clear();
    this.serviceListeners.clear();
    this.slotListeners.clear();
    this.globalListeners.clear();
  }

  private createScopedContext(
    pluginId: string,
    recordCleanup: (fn: () => void | Promise<void>) => void,
    isDisposed: () => boolean,
  ): AlignPluginContext {
    const injectImpl = (<T = unknown>(
      depsOrName: string | readonly string[],
      callback?: (ctx: AlignPluginContext) => void | PluginDisposer,
    ): (T | undefined) | (() => void) => {
      if (callback === undefined) {
        if (typeof depsOrName !== "string") {
          throw new TypeError("Synchronous inject(name) requires a single service name");
        }
        return this.getService<T>(depsOrName);
      }
      const stop = this.watchDependencies(pluginId, depsOrName, callback, isDisposed);
      recordCleanup(stop);
      return stop;
    }) as AlignPluginContext["inject"];

    const ctx: AlignPluginContext = {
      pluginId,
      provide: <T = unknown>(name: string, value: T) => {
        const removeService = this.provide(name, value, pluginId);
        recordCleanup(removeService);
        return removeService;
      },
      inject: injectImpl,
      effect: (setup: PluginEffectSetup) => {
        const stopEffect = this.runEffectSetup(setup);
        recordCleanup(stopEffect);
        return stopEffect;
      },
      slot: <P = Readonly<Record<string, unknown>>>(
        slotName: PersonalAppSlot,
        entry: SlotContributionInput<P>,
      ) => {
        const removeSlot = this.slot(slotName, {
          ...entry,
          pluginId: entry.pluginId ?? pluginId,
        });
        recordCleanup(removeSlot);
        return removeSlot;
      },
      tool: (descriptor, execute) => {
        const removeTool = this.tool(descriptor, execute, pluginId);
        recordCleanup(removeTool);
        return removeTool;
      },
    };
    return ctx;
  }

  private watchDependencies(
    pluginId: string,
    deps: string | readonly string[],
    callback: (ctx: AlignPluginContext) => void | PluginDisposer,
    parentDisposed: () => boolean = () => this.disposed,
  ): () => void {
    const names = typeof deps === "string" ? [deps] : [...deps];
    let activeTokens: symbol[] | undefined;
    let innerCleanups: Array<() => void | Promise<void>> = [];
    let stopped = false;

    const teardownActive = (): void => {
      if (!activeTokens) return;
      activeTokens = undefined;
      const toRun = innerCleanups;
      innerCleanups = [];
      for (let idx = toRun.length - 1; idx >= 0; idx--) {
        const fn = toRun[idx];
        if (fn) void fn();
      }
    };

    const evaluate = (): void => {
      if (stopped || parentDisposed() || this.disposed) {
        teardownActive();
        return;
      }
      const currentTokens: symbol[] = [];
      for (const dep of names) {
        const record = this.services.get(dep);
        if (!record) {
          teardownActive();
          return;
        }
        currentTokens.push(record.token);
      }

      if (
        activeTokens !== undefined &&
        activeTokens.length === currentTokens.length &&
        activeTokens.every((tok, idx) => tok === currentTokens[idx])
      ) {
        return;
      }

      teardownActive();
      activeTokens = currentTokens;
      const scopedCtx = this.createScopedContext(
        pluginId,
        (fn) => innerCleanups.push(fn),
        () => stopped || parentDisposed() || activeTokens !== currentTokens,
      );
      const cleanup = callback(scopedCtx);
      if (typeof cleanup === "function") {
        innerCleanups.push(cleanup);
      }
    };

    this.serviceListeners.add(evaluate);
    evaluate();

    return () => {
      if (stopped) return;
      stopped = true;
      this.serviceListeners.delete(evaluate);
      teardownActive();
    };
  }

  private runEffectSetup(setup: PluginEffectSetup): () => Promise<void> {
    const cleanup = setup();
    let ran = false;
    return async () => {
      if (ran) return;
      ran = true;
      if (typeof cleanup === "function") {
        await cleanup();
      }
    };
  }

  private bumpSlot(slotName: PersonalAppSlot): void {
    this.slotSnapshots.delete(slotName);
    this.slotVersions.set(slotName, (this.slotVersions.get(slotName) ?? 0) + 1);
    const listeners = this.slotListeners.get(slotName);
    if (listeners) {
      for (const listener of [...listeners]) {
        listener();
      }
    }
    this.notifyGlobalChange();
  }

  private notifyServiceChange(): void {
    for (const listener of [...this.serviceListeners]) {
      listener();
    }
  }

  private notifyGlobalChange(): void {
    for (const listener of [...this.globalListeners]) {
      listener();
    }
  }

  private assertActive(): void {
    if (this.disposed) {
      throw new Error("AlignPluginKernel has been disposed");
    }
  }
}

export const ALIGN_GUEST_TYPES_DTS = `/**
 * Align Personal App Runtime Contract (\`window.alignApp\`)
 * Manifest location: \`~/.align/apps/<appId>/align-app.json\`
 * Entry URL scheme: \`align-app://<appId>/<entry>\`
 * Theme CSS tokens: \`--align-bg\`, \`--align-surface\`, \`--align-fg\`, \`--align-muted\`, \`--align-border\`, \`--align-accent\`
 */
export type PersonalAppSlot =
  | "channel-pinned-tab"
  | "channel-inspector"
  | "sidebar-personal-app"
  | "global-page";

export type PersonalAppPermission = "read-work" | "write-work" | "storage" | "network";

export interface AlignAppContext {
  readonly appId: string;
  readonly title: string;
  readonly channelId?: string;
  readonly projectId?: string;
  readonly theme: "light" | "dark";
  readonly permissions: readonly PersonalAppPermission[];
}

export interface AlignAppWorkItem {
  readonly id: string;
  readonly title: string;
  readonly status?: string;
  readonly channelId?: string;
}

export interface AlignAppCreateTaskInput {
  readonly title: string;
  readonly body?: string;
  readonly channelId?: string;
}

export interface AlignAppNetworkInit {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

export interface AlignAppNetworkResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly bodyText: string;
}

export interface AlignAppBridge {
  /** Read current mount context (project, #频道, theme, granted permissions). */
  getContext(): Promise<AlignAppContext>;
  /** Read work items in the active project/#频道. Requires \`"read-work"\` permission. */
  readWork(query?: { readonly channelId?: string; readonly status?: string }): Promise<readonly AlignAppWorkItem[]>;
  /** Create a task in Align. Requires \`"write-work"\` permission. */
  createTask(input: string | AlignAppCreateTaskInput): Promise<{ readonly ok: true; readonly title: string; readonly taskId?: string }>;
  /** Read private per-app KV storage (\`storage.json\`). Requires \`"storage"\` permission. */
  getStorage<T = unknown>(key: string): Promise<T | null>;
  /** Write private per-app KV storage (\`storage.json\`). Requires \`"storage"\` permission. */
  setStorage(key: string, value: unknown): Promise<{ readonly ok: true }>;
  /** Perform host-mediated HTTP fetch. Requires \`"network"\` permission. */
  fetch(url: string, init?: AlignAppNetworkInit): Promise<AlignAppNetworkResponse>;
  /** Subscribe to live theme / #频道 context updates pushed by Align. */
  onContextChange(listener: (context: AlignAppContext) => void): () => void;
}

declare global {
  interface Window {
    readonly alignApp: AlignAppBridge;
  }
}
`;

/**
 * Machine-readable runtime API catalog inspired by `tool-cordis` (`cordis_inspect`),
 * giving Creator Mode agents the exact `window.alignApp` `.d.ts` contract, supported
 * `PersonalAppSlot`s, and allowed bridge methods to author Personal Apps on the first try.
 */
export function buildRuntimeApiCatalog(): PluginRuntimeApiCatalog {
  return {
    version: ALIGN_PLUGIN_KERNEL_VERSION,
    slots: PERSONAL_APP_SLOTS,
    hostMethods: ALIGN_SANDBOX_ACTIONS,
    guestGlobal: "window.alignApp",
    typesDts: ALIGN_GUEST_TYPES_DTS,
  };
}
