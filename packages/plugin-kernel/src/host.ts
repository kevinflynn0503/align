/**
 * Node.js Host Personal App & Memory Manager (`@align/plugin-kernel/host`).
 *
 * Derived from MIT-licensed `deepseek-ai/deepseek-harness` @ `da0d9842537f4ce472691d53ad9467eaa5a0b0a8`:
 * - `vendor/hmr/src/index.ts` (debounced watcher & atomic plugin reload)
 * - `packages/extensions/cordis-host-runner/src/{guard.ts,lifecycle.ts}` (host capability gate & tool registration)
 * See `third_party/dsh/README.md` and `third_party/dsh/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/ORIGIN.json`.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  watch,
  writeFileSync,
  type FSWatcher,
} from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type {
  AppChannelBinding,
  GlobalMemoryItem,
  ImportDshPluginResult,
  PersonalAppManifest,
  PersonalAppPermission,
  PersonalAppSlot,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  PluginToolDescriptor,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
} from "@align/contracts";
import { STARTER_MEMORY_ID } from "@align/contracts";
import {
  AlignPluginKernel,
  PERSONAL_APP_PERMISSIONS,
  PERSONAL_APP_SLOTS,
  buildRuntimeApiCatalog,
  hasAppPermission,
  isAlignSandboxAction,
  type AlignSandboxAction,
  type AlignSandboxResponse,
} from "./kernel.js";

export interface SandboxHostHandlers {
  readonly onReadWork?: (
    appId: string,
    query?: Readonly<Record<string, unknown>>,
  ) => Promise<unknown> | unknown;
  readonly onCreateTask?: (
    appId: string,
    input: { readonly title: string; readonly body?: string; readonly channelId?: string },
  ) => Promise<unknown> | unknown;
  readonly onNetworkFetch?: (
    appId: string,
    request: {
      readonly url: string;
      readonly method?: string;
      readonly headers?: Readonly<Record<string, string>>;
      readonly body?: string;
    },
  ) => Promise<unknown> | unknown;
}

export interface PersonalAppHostOptions {
  readonly stateDir: string;
  readonly seedDefaults?: boolean;
  readonly hmrDebounceMs?: number;
  readonly watchApps?: boolean;
  readonly kernel?: AlignPluginKernel;
  readonly sandboxHandlers?: SandboxHostHandlers;
  readonly onChanged?: (collection: "personalApps" | "memories") => void;
}

export interface PersonalAppHostManager {
  listApps(projectId?: string): Promise<readonly PersonalAppView[]>;
  saveApp(input: SavePersonalAppInput): Promise<PersonalAppView>;
  importDshPlugin(sourceDir: string): Promise<ImportDshPluginResult>;
  removeApp(appId: string): Promise<void>;
  setAppChannels(
    appId: string,
    projectId: string,
    channelIds: readonly string[],
  ): Promise<AppChannelBinding>;
  listAppBindings(projectId?: string): Promise<readonly AppChannelBinding[]>;
  /**
   * `handlers`, when given, answer this one call instead of the ones the
   * manager was built with — a Host serving several projects binds work reads
   * and task creation to the project the caller is on.
   */
  handleSandboxMessage(
    appId: string,
    payload: unknown,
    handlers?: SandboxHostHandlers,
  ): Promise<AlignSandboxResponse>;
  apiCatalog(): PluginRuntimeApiCatalog;
  activePluginTools(): readonly PluginToolDescriptor[];
  listMemories(projectId?: string): Promise<readonly GlobalMemoryItem[]>;
  saveMemory(input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem>;
  removeMemory(memoryId: string): Promise<void>;
  /** Writes the example memory the first time only; see `Host.seedStarterMemory`. */
  seedStarterMemory(card: { title: string; body: string }): Promise<GlobalMemoryItem | null>;
  dispose(): Promise<void>;
}

interface StoredAppRecord {
  readonly manifest: PersonalAppManifest;
  readonly enabled: boolean;
  readonly entryUrl: string;
  readonly sourceCode?: string;
  readonly updatedAt: string;
  readonly digest: string;
}

interface DiskManifestFile {
  readonly id?: unknown;
  readonly title?: unknown;
  readonly subtitle?: unknown;
  readonly version?: unknown;
  readonly entry?: unknown;
  readonly slots?: unknown;
  readonly permissions?: unknown;
  readonly tools?: unknown;
  readonly enabled?: unknown;
  readonly entryUrl?: unknown;
  readonly updatedAt?: unknown;
}

const DEFAULT_HMR_DEBOUNCE_MS = 200;
const MANIFEST_FILENAME = "align-app.json";
const STORAGE_FILENAME = "storage.json";
const BINDINGS_FILENAME = "app-bindings.yaml";
const MEMORIES_FILENAME = "memories.yaml";
/** Present once the example memory has been offered, whether or not it was kept. */
const STARTER_MARKER_FILENAME = "memories.starter";

const STARTER_APPS: ReadonlyArray<{
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly slots: readonly PersonalAppSlot[];
  readonly permissions: readonly PersonalAppPermission[];
  readonly tools: readonly PluginToolDescriptor[];
  readonly sourceCode: string;
}> = [
  {
    id: "channel-checklist",
    title: "频道速记清单",
    subtitle: "随手记录当前 #频道 待办并一键转为工作任务",
    slots: ["channel-pinned-tab", "channel-inspector"],
    permissions: ["read-work", "write-work", "storage"],
    tools: [
      {
        name: "personal_checklist_read",
        description: "Read quick checklist items saved inside the user's personal checklist app",
      },
    ],
    sourceCode: `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>频道速记清单</title>
  </head>
  <body>
    <main style="padding:16px;display:flex;flex-direction:column;gap:12px;">
      <header style="display:flex;align-items:center;justify-content:space-between;">
        <strong>频道速记清单</strong>
        <span id="ctx-badge" style="font-size:12px;color:var(--align-muted);"></span>
      </header>
      <form id="add-form" style="display:flex;gap:8px;">
        <input id="note-input" placeholder="输入待办事项…" style="flex:1;height:32px;padding:0 10px;border:1px solid var(--align-border);background:var(--align-surface);color:var(--align-fg);border-radius:6px;" />
        <button type="submit" style="height:32px;padding:0 12px;border:1px solid var(--align-border);background:var(--align-accent-tint);color:var(--align-fg);border-radius:6px;cursor:pointer;">转为任务</button>
      </form>
      <ul id="items" style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;"></ul>
    </main>
    <script>
      (async () => {
        if (!window.alignApp) return;
        const ctx = await window.alignApp.getContext();
        document.getElementById("ctx-badge").textContent = ctx.channelId || "全局";
        const list = (await window.alignApp.getStorage("items")) || [];
        const ul = document.getElementById("items");
        const render = () => {
          ul.innerHTML = "";
          for (const text of list) {
            const li = document.createElement("li");
            li.textContent = text;
            ul.appendChild(li);
          }
        };
        render();
        document.getElementById("add-form").addEventListener("submit", async (event) => {
          event.preventDefault();
          const input = document.getElementById("note-input");
          const title = input.value.trim();
          if (!title) return;
          list.push(title);
          input.value = "";
          await window.alignApp.setStorage("items", list);
          await window.alignApp.createTask(title);
          render();
        });
      })();
    </script>
  </body>
</html>
`,
  },
  {
    id: "focus-timer",
    title: "专注番茄钟",
    subtitle: "25 分钟个人专注节奏与完成次数统计",
    slots: ["channel-pinned-tab", "sidebar-personal-app"],
    permissions: ["storage"],
    tools: [
      {
        name: "personal_focus_sessions",
        description: "Inspect completed personal focus timer sessions",
      },
    ],
    sourceCode: `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>专注番茄钟</title>
  </head>
  <body>
    <main style="padding:16px;display:flex;flex-direction:column;gap:12px;">
      <strong>专注番茄钟</strong>
      <div id="clock" style="font-size:28px;font-family:monospace;">25:00</div>
      <div style="display:flex;gap:8px;">
        <button id="toggle" type="button" style="height:32px;padding:0 12px;border:1px solid var(--align-border);background:var(--align-surface);color:var(--align-fg);border-radius:6px;cursor:pointer;">开始专注</button>
        <span id="done-count" style="line-height:32px;font-size:12px;color:var(--align-muted);">已完成 0 次</span>
      </div>
    </main>
    <script>
      (async () => {
        if (!window.alignApp) return;
        let completed = (await window.alignApp.getStorage("completed")) || 0;
        const countEl = document.getElementById("done-count");
        countEl.textContent = "已完成 " + completed + " 次";
      })();
    </script>
  </body>
</html>
`,
  },
];

function sanitizeAppId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "." || trimmed === ".." || /[\\/]/.test(trimmed)) {
    throw new Error(`Invalid Personal App id: ${JSON.stringify(raw)}`);
  }
  const normalized = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!normalized) {
    throw new Error(`Invalid Personal App id: ${JSON.stringify(raw)}`);
  }
  return normalized;
}

function deriveAppId(input: SavePersonalAppInput): string {
  if (input.id !== undefined && input.id.trim().length > 0) {
    return sanitizeAppId(input.id);
  }
  const slug = input.title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = randomUUID().slice(0, 8);
  return slug ? `${slug}-${suffix}` : `app-${suffix}`;
}

function inferEntryFilename(sourceCode: string | undefined, previousEntry?: string): string {
  if (previousEntry === "app.tsx" || previousEntry === "index.html") {
    if (sourceCode === undefined) return previousEntry;
  }
  if (sourceCode !== undefined) {
    const trimmed = sourceCode.trimStart();
    if (
      !trimmed.startsWith("<") &&
      (/\bexport\s+default\b/.test(trimmed) || /\bimport\s+/.test(trimmed))
    ) {
      return "app.tsx";
    }
  }
  return "index.html";
}

function filterValidSlots(raw: unknown): readonly PersonalAppSlot[] {
  if (!Array.isArray(raw)) return ["channel-pinned-tab"];
  const valid = raw.filter(
    (item): item is PersonalAppSlot =>
      typeof item === "string" && (PERSONAL_APP_SLOTS as readonly string[]).includes(item),
  );
  return valid.length > 0 ? valid : ["channel-pinned-tab"];
}

function filterValidPermissions(raw: unknown): readonly PersonalAppPermission[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<PersonalAppPermission>();
  for (const item of raw) {
    if (
      typeof item === "string" &&
      (PERSONAL_APP_PERMISSIONS as readonly string[]).includes(item)
    ) {
      seen.add(item as PersonalAppPermission);
    }
  }
  return [...seen];
}

function filterValidTools(raw: unknown): readonly PluginToolDescriptor[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const tools: PluginToolDescriptor[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const candidate = item as Record<string, unknown>;
    if (typeof candidate.name !== "string" || candidate.name.trim().length === 0) continue;
    if (typeof candidate.description !== "string") continue;
    const schema =
      typeof candidate.parametersSchema === "object" &&
      candidate.parametersSchema !== null &&
      !Array.isArray(candidate.parametersSchema)
        ? (candidate.parametersSchema as Readonly<Record<string, unknown>>)
        : undefined;
    tools.push({
      name: candidate.name.trim(),
      description: candidate.description,
      ...(schema !== undefined ? { parametersSchema: schema } : {}),
    });
  }
  return tools.length > 0 ? tools : undefined;
}

function computeDigest(manifestJson: string, sourceCode: string | undefined): string {
  return createHash("sha256")
    .update(manifestJson)
    .update("\0")
    .update(sourceCode ?? "")
    .digest("hex");
}

function assertInsideDir(parentDir: string, childPath: string): void {
  const resolvedParent = resolve(parentDir);
  const resolvedChild = resolve(childPath);
  if (resolvedChild !== resolvedParent && !resolvedChild.startsWith(resolvedParent + sep)) {
    throw new Error(`Path escapes state directory: ${childPath}`);
  }
}

export function createPersonalAppHost(options: PersonalAppHostOptions): PersonalAppHostManager {
  const stateDir = resolve(options.stateDir);
  const appsDir = join(stateDir, "apps");
  const bindingsPath = join(stateDir, BINDINGS_FILENAME);
  const memoriesPath = join(stateDir, MEMORIES_FILENAME);
  const starterMarkerPath = join(stateDir, STARTER_MARKER_FILENAME);
  const debounceMs = options.hmrDebounceMs ?? DEFAULT_HMR_DEBOUNCE_MS;
  const kernel = options.kernel ?? new AlignPluginKernel();
  const ownsKernel = options.kernel === undefined;

  const appsById = new Map<string, StoredAppRecord>();
  let watcher: FSWatcher | undefined;
  let hmrTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let mutationChain: Promise<void> = Promise.resolve();

  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = mutationChain.then(operation, operation);
    mutationChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const syncKernelWithApps = (): void => {
    const currentIds = new Set<string>();
    for (const [id, record] of appsById.entries()) {
      if (!record.enabled) {
        void kernel.unloadPlugin(id);
        continue;
      }
      currentIds.add(id);
      const view: PersonalAppView = {
        manifest: record.manifest,
        enabled: record.enabled,
        entryUrl: record.entryUrl,
        pinnedChannelIds: [],
        ...(record.sourceCode !== undefined ? { sourceCode: record.sourceCode } : {}),
        updatedAt: record.updatedAt,
      };
      kernel.registerPlugin(id, (ctx) => {
        for (const slotName of record.manifest.slots) {
          ctx.slot(slotName, {
            id: `${id}:${slotName}`,
            title: record.manifest.title,
            app: view,
          });
        }
        for (const tool of record.manifest.tools ?? []) {
          ctx.tool(tool);
        }
      });
    }
    for (const loadedId of kernel.listPluginIds()) {
      if (!currentIds.has(loadedId)) {
        void kernel.unloadPlugin(loadedId);
      }
    }
  };

  const parseAppDirectorySync = (appId: string): StoredAppRecord | undefined => {
    const appDir = join(appsDir, appId);
    assertInsideDir(appsDir, appDir);
    const manifestPath = join(appDir, MANIFEST_FILENAME);
    if (!existsSync(manifestPath)) return undefined;

    let rawJson: string;
    let parsed: DiskManifestFile;
    try {
      rawJson = readFileSync(manifestPath, "utf8");
      parsed = JSON.parse(rawJson) as DiskManifestFile;
    } catch {
      return undefined;
    }

    const id = typeof parsed.id === "string" && parsed.id.trim() ? sanitizeAppId(parsed.id) : appId;
    const title = typeof parsed.title === "string" && parsed.title.trim() ? parsed.title : id;
    const subtitle =
      typeof parsed.subtitle === "string" && parsed.subtitle.length > 0
        ? parsed.subtitle
        : undefined;
    const version =
      typeof parsed.version === "string" && parsed.version.trim() ? parsed.version : "1.0.0";
    const entry =
      typeof parsed.entry === "string" && parsed.entry.trim()
        ? basename(parsed.entry)
        : "index.html";
    const slots = filterValidSlots(parsed.slots);
    const permissions = filterValidPermissions(parsed.permissions);
    const tools = filterValidTools(parsed.tools);
    const enabled = typeof parsed.enabled === "boolean" ? parsed.enabled : true;
    const entryUrl =
      typeof parsed.entryUrl === "string" && parsed.entryUrl.trim()
        ? parsed.entryUrl
        : `align-app://${id}/${entry}`;
    const updatedAt =
      typeof parsed.updatedAt === "string" && parsed.updatedAt.trim()
        ? parsed.updatedAt
        : new Date().toISOString();

    let sourceCode: string | undefined;
    const entryPath = join(appDir, entry);
    if (existsSync(entryPath)) {
      try {
        sourceCode = readFileSync(entryPath, "utf8");
      } catch {
        sourceCode = undefined;
      }
    }

    const manifest: PersonalAppManifest = {
      id,
      title,
      ...(subtitle !== undefined ? { subtitle } : {}),
      version,
      entry,
      slots,
      permissions,
      ...(tools !== undefined ? { tools } : {}),
    };

    return {
      manifest,
      enabled,
      entryUrl,
      ...(sourceCode !== undefined ? { sourceCode } : {}),
      updatedAt,
      digest: computeDigest(rawJson, sourceCode),
    };
  };

  const reloadAppsFromDiskSync = (): boolean => {
    if (!existsSync(appsDir)) return false;
    const nextMap = new Map<string, StoredAppRecord>();
    const entries = readdirSync(appsDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const dirent of entries) {
      if (!dirent.isDirectory() || dirent.name.startsWith(".")) continue;
      let safeId: string;
      try {
        safeId = sanitizeAppId(dirent.name);
      } catch {
        continue;
      }
      const record = parseAppDirectorySync(safeId);
      if (record) {
        nextMap.set(record.manifest.id, record);
      }
    }

    let changed = nextMap.size !== appsById.size;
    if (!changed) {
      for (const [id, nextRecord] of nextMap.entries()) {
        const prevRecord = appsById.get(id);
        if (!prevRecord || prevRecord.digest !== nextRecord.digest) {
          changed = true;
          break;
        }
      }
    }

    if (changed) {
      appsById.clear();
      for (const [id, record] of nextMap.entries()) {
        appsById.set(id, record);
      }
      syncKernelWithApps();
    }
    return changed;
  };

  const seedStarterAppsSync = (): void => {
    const now = new Date().toISOString();
    for (const starter of STARTER_APPS) {
      const appDir = join(appsDir, starter.id);
      mkdirSync(appDir, { recursive: true });
      const entry = "index.html";
      const entryUrl = `align-app://${starter.id}/${entry}`;
      const diskPayload = {
        id: starter.id,
        title: starter.title,
        subtitle: starter.subtitle,
        version: "1.0.0",
        entry,
        slots: starter.slots,
        permissions: starter.permissions,
        tools: starter.tools,
        enabled: true,
        entryUrl,
        updatedAt: now,
      };
      writeFileSync(join(appDir, MANIFEST_FILENAME), JSON.stringify(diskPayload, null, 2) + "\n");
      writeFileSync(join(appDir, entry), starter.sourceCode);
    }
  };

  const initializeSync = (): void => {
    const appsExisted = existsSync(appsDir);
    mkdirSync(appsDir, { recursive: true });
    if (!appsExisted && options.seedDefaults === true) {
      seedStarterAppsSync();
    }
    reloadAppsFromDiskSync();

    if (options.watchApps !== false) {
      const scheduleReload = (_eventType: string, filename: string | Buffer | null): void => {
        if (disposed) return;
        const name = typeof filename === "string" ? basename(filename) : "";
        if (name === STORAGE_FILENAME || name.startsWith(".")) return;
        if (hmrTimer !== undefined) clearTimeout(hmrTimer);
        hmrTimer = setTimeout(() => {
          hmrTimer = undefined;
          if (disposed) return;
          const didChange = reloadAppsFromDiskSync();
          if (didChange) {
            options.onChanged?.("personalApps");
          }
        }, debounceMs);
        hmrTimer.unref?.();
      };

      try {
        watcher = watch(appsDir, { recursive: true }, scheduleReload);
      } catch {
        try {
          watcher = watch(appsDir, scheduleReload);
        } catch {
          watcher = undefined;
        }
      }
      watcher?.on("error", () => undefined);
      watcher?.unref?.();
    }
  };

  initializeSync();

  const readBindings = async (): Promise<AppChannelBinding[]> => {
    if (!existsSync(bindingsPath)) return [];
    try {
      const content = await readFile(bindingsPath, "utf8");
      const parsed = parseYaml(content) as unknown;
      if (!Array.isArray(parsed)) return [];
      const bindings: AppChannelBinding[] = [];
      for (const item of parsed) {
        if (typeof item !== "object" || item === null) continue;
        const rec = item as Record<string, unknown>;
        if (typeof rec.appId !== "string" || typeof rec.projectId !== "string") continue;
        const channelIds = Array.isArray(rec.channelIds)
          ? rec.channelIds.filter(
              (ch): ch is string => typeof ch === "string" && ch.trim().length > 0,
            )
          : [];
        const updatedAt =
          typeof rec.updatedAt === "string" && rec.updatedAt.length > 0
            ? rec.updatedAt
            : new Date().toISOString();
        bindings.push({
          appId: rec.appId,
          projectId: rec.projectId,
          channelIds,
          updatedAt,
        });
      }
      return bindings;
    } catch {
      return [];
    }
  };

  const writeBindings = async (bindings: readonly AppChannelBinding[]): Promise<void> => {
    await mkdir(stateDir, { recursive: true });
    await writeFile(bindingsPath, stringifyYaml(bindings), "utf8");
  };

  const readMemories = async (): Promise<GlobalMemoryItem[]> => {
    if (!existsSync(memoriesPath)) return [];
    try {
      const content = await readFile(memoriesPath, "utf8");
      const parsed = parseYaml(content) as unknown;
      if (!Array.isArray(parsed)) return [];
      const items: GlobalMemoryItem[] = [];
      for (const raw of parsed) {
        if (typeof raw !== "object" || raw === null) continue;
        const rec = raw as Record<string, unknown>;
        if (
          typeof rec.id !== "string" ||
          typeof rec.title !== "string" ||
          typeof rec.body !== "string"
        ) {
          continue;
        }
        items.push({
          id: rec.id,
          title: rec.title,
          body: rec.body,
          ...(typeof rec.channelTag === "string" && rec.channelTag.length > 0
            ? { channelTag: rec.channelTag }
            : {}),
          ...(typeof rec.projectId === "string" && rec.projectId.length > 0
            ? { projectId: rec.projectId }
            : {}),
          updatedAt:
            typeof rec.updatedAt === "string" && rec.updatedAt.length > 0
              ? rec.updatedAt
              : new Date().toISOString(),
        });
      }
      return items;
    } catch {
      return [];
    }
  };

  const writeMemories = async (items: readonly GlobalMemoryItem[]): Promise<void> => {
    await mkdir(stateDir, { recursive: true });
    await writeFile(memoriesPath, stringifyYaml(items), "utf8");
  };

  const toView = (
    record: StoredAppRecord,
    bindings: readonly AppChannelBinding[],
    projectId?: string,
  ): PersonalAppView => {
    const channelSet = new Set<string>();
    for (const binding of bindings) {
      if (binding.appId !== record.manifest.id) continue;
      if (projectId !== undefined && binding.projectId !== projectId) continue;
      for (const ch of binding.channelIds) {
        channelSet.add(ch);
      }
    }
    return {
      manifest: record.manifest,
      enabled: record.enabled,
      entryUrl: record.entryUrl,
      pinnedChannelIds: [...channelSet],
      ...(record.sourceCode !== undefined ? { sourceCode: record.sourceCode } : {}),
      updatedAt: record.updatedAt,
    };
  };

  const readAppStorage = async (appId: string): Promise<Record<string, unknown>> => {
    const safeId = sanitizeAppId(appId);
    const storagePath = join(appsDir, safeId, STORAGE_FILENAME);
    assertInsideDir(appsDir, storagePath);
    if (!existsSync(storagePath)) return {};
    try {
      const raw = await readFile(storagePath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        return { ...(parsed as Record<string, unknown>) };
      }
      return {};
    } catch {
      return {};
    }
  };

  const writeAppStorage = async (
    appId: string,
    store: Readonly<Record<string, unknown>>,
  ): Promise<void> => {
    const safeId = sanitizeAppId(appId);
    const appDir = join(appsDir, safeId);
    assertInsideDir(appsDir, appDir);
    await mkdir(appDir, { recursive: true });
    await writeFile(join(appDir, STORAGE_FILENAME), JSON.stringify(store, null, 2) + "\n", "utf8");
  };

  const catalog = buildRuntimeApiCatalog();

  return {
    async listApps(projectId?: string): Promise<readonly PersonalAppView[]> {
      return enqueue(async () => {
        reloadAppsFromDiskSync();
        const bindings = await readBindings();
        return [...appsById.values()]
          .sort(
            (a, b) =>
              b.updatedAt.localeCompare(a.updatedAt) || a.manifest.id.localeCompare(b.manifest.id),
          )
          .map((record) => toView(record, bindings, projectId));
      });
    },

    async saveApp(input: SavePersonalAppInput): Promise<PersonalAppView> {
      return enqueue(async () => {
        const id = deriveAppId(input);
        const existing = appsById.get(id);
        const appDir = join(appsDir, id);
        assertInsideDir(appsDir, appDir);
        await mkdir(appDir, { recursive: true });

        const sourceCode = input.sourceCode ?? existing?.sourceCode;
        const entry = inferEntryFilename(sourceCode, existing?.manifest.entry);
        const slots = input.slots
          ? filterValidSlots(input.slots)
          : (existing?.manifest.slots ?? ["channel-pinned-tab"]);
        const permissions = input.permissions
          ? filterValidPermissions(input.permissions)
          : (existing?.manifest.permissions ?? []);
        const tools =
          input.tools !== undefined ? filterValidTools(input.tools) : existing?.manifest.tools;
        const subtitle =
          input.subtitle !== undefined ? input.subtitle : existing?.manifest.subtitle;
        const enabled = input.enabled ?? existing?.enabled ?? true;
        const entryUrl =
          input.entryUrl !== undefined && input.entryUrl.trim().length > 0
            ? input.entryUrl.trim()
            : (existing?.entryUrl ?? `align-app://${id}/${entry}`);
        const updatedAt = new Date().toISOString();

        const manifest: PersonalAppManifest = {
          id,
          title: input.title.trim() || id,
          ...(subtitle !== undefined && subtitle.length > 0 ? { subtitle } : {}),
          version: existing?.manifest.version ?? "1.0.0",
          entry,
          slots,
          permissions,
          ...(tools !== undefined ? { tools } : {}),
        };

        const diskPayload = {
          ...manifest,
          enabled,
          entryUrl,
          updatedAt,
        };
        const manifestJson = JSON.stringify(diskPayload, null, 2) + "\n";
        await writeFile(join(appDir, MANIFEST_FILENAME), manifestJson, "utf8");
        if (sourceCode !== undefined) {
          await writeFile(join(appDir, entry), sourceCode, "utf8");
        }

        const record: StoredAppRecord = {
          manifest,
          enabled,
          entryUrl,
          ...(sourceCode !== undefined ? { sourceCode } : {}),
          updatedAt,
          digest: computeDigest(manifestJson, sourceCode),
        };
        appsById.set(id, record);
        syncKernelWithApps();

        const bindings = await readBindings();
        options.onChanged?.("personalApps");
        return toView(record, bindings);
      });
    },

    async importDshPlugin(sourceDir: string): Promise<ImportDshPluginResult> {
      return enqueue(async () => {
        const trimmed = sourceDir.trim();
        if (!trimmed) {
          throw new Error("DSH plugin directory path is required");
        }
        const resolvedDir = resolve(trimmed);
        let dirStat;
        try {
          dirStat = await stat(resolvedDir);
        } catch {
          throw new Error(`DSH plugin directory does not exist: ${resolvedDir}`);
        }
        if (!dirStat.isDirectory()) {
          throw new Error(`DSH plugin path is not a directory: ${resolvedDir}`);
        }

        const readJsonIfPresent = async (
          filename: string,
        ): Promise<Record<string, unknown> | null> => {
          const target = join(resolvedDir, filename);
          if (!existsSync(target)) return null;
          const raw = await readFile(target, "utf8");
          const parsed = JSON.parse(raw) as unknown;
          return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
        };

        const alignManifest = await readJsonIfPresent(MANIFEST_FILENAME);
        const pkgJson = await readJsonIfPresent("package.json");
        if (!alignManifest && !pkgJson) {
          throw new Error(
            `Not a valid DSH or Align plugin directory (missing package.json or ${MANIFEST_FILENAME}): ${resolvedDir}`,
          );
        }

        const warnings: string[] = [];
        const rawName =
          (typeof alignManifest?.id === "string" && alignManifest.id.trim()) ||
          (typeof pkgJson?.name === "string" && pkgJson.name.trim()) ||
          basename(resolvedDir);
        const strippedName = rawName.replace(/^@[^/]+\//u, "");
        const id = sanitizeAppId(strippedName);
        const title =
          (typeof alignManifest?.title === "string" && alignManifest.title.trim()) ||
          (typeof pkgJson?.displayName === "string" && pkgJson.displayName.trim()) ||
          (typeof pkgJson?.name === "string" && pkgJson.name.trim()) ||
          id;
        const subtitle =
          (typeof alignManifest?.subtitle === "string" && alignManifest.subtitle.trim()) ||
          (typeof pkgJson?.description === "string" && pkgJson.description.trim()) ||
          `Imported from ${basename(resolvedDir)}`;
        const version =
          (typeof alignManifest?.version === "string" && alignManifest.version.trim()) ||
          (typeof pkgJson?.version === "string" && pkgJson.version.trim()) ||
          "1.0.0";
        const slots = Array.isArray(alignManifest?.slots)
          ? filterValidSlots(alignManifest.slots as readonly PersonalAppSlot[])
          : (["channel-pinned-tab", "sidebar-personal-app"] as const);
        const permissions = Array.isArray(alignManifest?.permissions)
          ? filterValidPermissions(alignManifest.permissions as readonly PersonalAppPermission[])
          : (["storage", "read-work"] as const);
        const tools = Array.isArray(alignManifest?.tools)
          ? filterValidTools(alignManifest.tools as readonly PluginToolDescriptor[])
          : undefined;

        const readSafeEntry = async (rel: string): Promise<string | null> => {
          const candidate = resolve(resolvedDir, rel);
          try {
            assertInsideDir(resolvedDir, candidate);
          } catch {
            return null;
          }
          if (!existsSync(candidate)) return null;
          const s = await stat(candidate);
          if (!s.isFile()) return null;
          return readFile(candidate, "utf8");
        };

        const htmlCandidates = [
          ...(typeof alignManifest?.entry === "string" && /\.html?$/iu.test(alignManifest.entry)
            ? [alignManifest.entry]
            : []),
          "index.html",
          "dist/index.html",
          "client/index.html",
          "public/index.html",
        ];
        const jsCandidates = [
          ...(typeof alignManifest?.entry === "string" && /\.[cm]?js$/iu.test(alignManifest.entry)
            ? [alignManifest.entry]
            : []),
          ...(typeof pkgJson?.browser === "string" ? [pkgJson.browser] : []),
          "dist/client.js",
          "client/index.js",
          "index.js",
          ...(typeof pkgJson?.main === "string" ? [pkgJson.main] : []),
        ];

        const escapeHtml = (value: string): string =>
          value
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");

        let sourceCode: string | null = null;
        for (const rel of htmlCandidates) {
          const content = await readSafeEntry(rel);
          if (content !== null) {
            sourceCode = content;
            break;
          }
        }

        if (sourceCode === null) {
          for (const rel of jsCandidates) {
            const script = await readSafeEntry(rel);
            if (script !== null) {
              const usesHostOnlyApi =
                /\b(?:from\s+["'](?:cordis|@deepseek-harness\/|node:|electron|fs|child_process)|require\(\s*["'](?:cordis|@deepseek-harness\/|node:|electron|fs|child_process))/u.test(
                  script,
                );
              if (usesHostOnlyApi) {
                warnings.push(
                  "This DSH plugin imports host-only Node/Cordis APIs. Align runs imported plugins inside a sandboxed UI frame with window.alignApp; backend-only hooks will not execute.",
                );
              }
              const safeScript = script.replace(/<\/script>/giu, "<\\/script>");
              sourceCode = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:16px;font-family:var(--font-sans,system-ui,sans-serif)">
  <div id="app"></div>
  <script type="module">
${safeScript}
  </script>
</body>
</html>
`;
              break;
            }
          }
        }

        if (sourceCode === null) {
          warnings.push(
            "No index.html or client JS entry was found; created a manifest card placeholder that you can extend via conversation.",
          );
          sourceCode = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:18px;font-family:var(--font-sans,system-ui,sans-serif)">
  <h2 style="margin:0 0 6px;font-size:16px">${escapeHtml(title)}</h2>
  <p style="margin:0;opacity:0.72;font-size:13px">${escapeHtml(subtitle)}</p>
</body>
</html>
`;
        }

        const appDir = join(appsDir, id);
        assertInsideDir(appsDir, appDir);
        await mkdir(appDir, { recursive: true });

        const entry = "index.html";
        const entryUrl = `align-app://${id}/${entry}`;
        const updatedAt = new Date().toISOString();
        const manifest: PersonalAppManifest = {
          id,
          title,
          ...(subtitle ? { subtitle } : {}),
          version,
          entry,
          slots,
          permissions,
          ...(tools !== undefined ? { tools } : {}),
        };
        const diskPayload = {
          ...manifest,
          enabled: true,
          entryUrl,
          updatedAt,
        };
        const manifestJson = JSON.stringify(diskPayload, null, 2) + "\n";
        await writeFile(join(appDir, MANIFEST_FILENAME), manifestJson, "utf8");
        await writeFile(join(appDir, entry), sourceCode, "utf8");

        const record: StoredAppRecord = {
          manifest,
          enabled: true,
          entryUrl,
          sourceCode,
          updatedAt,
          digest: computeDigest(manifestJson, sourceCode),
        };
        appsById.set(id, record);
        syncKernelWithApps();

        const bindings = await readBindings();
        options.onChanged?.("personalApps");
        return {
          app: toView(record, bindings),
          sourceDir: resolvedDir,
          warnings,
        };
      });
    },

    async removeApp(appId: string): Promise<void> {
      return enqueue(async () => {
        const safeId = sanitizeAppId(appId);
        const appDir = join(appsDir, safeId);
        assertInsideDir(appsDir, appDir);
        appsById.delete(safeId);
        await kernel.unloadPlugin(safeId);
        await rm(appDir, { recursive: true, force: true });

        const bindings = await readBindings();
        const remaining = bindings.filter((b) => b.appId !== safeId);
        if (remaining.length !== bindings.length) {
          await writeBindings(remaining);
        }
        options.onChanged?.("personalApps");
      });
    },

    async setAppChannels(
      appId: string,
      projectId: string,
      channelIds: readonly string[],
    ): Promise<AppChannelBinding> {
      return enqueue(async () => {
        const safeId = sanitizeAppId(appId);
        const normalizedChannels = [
          ...new Set(channelIds.map((ch) => ch.trim()).filter((ch) => ch.length > 0)),
        ];
        const updatedAt = new Date().toISOString();
        const binding: AppChannelBinding = {
          appId: safeId,
          projectId,
          channelIds: normalizedChannels,
          updatedAt,
        };

        const bindings = await readBindings();
        const others = bindings.filter(
          (item) => !(item.appId === safeId && item.projectId === projectId),
        );
        const nextBindings = normalizedChannels.length > 0 ? [...others, binding] : others;
        await writeBindings(nextBindings);
        options.onChanged?.("personalApps");
        return binding;
      });
    },

    async listAppBindings(projectId?: string): Promise<readonly AppChannelBinding[]> {
      return enqueue(async () => {
        const bindings = await readBindings();
        return projectId === undefined
          ? bindings
          : bindings.filter((item) => item.projectId === projectId);
      });
    },

    async handleSandboxMessage(
      appId: string,
      payload: unknown,
      handlers?: SandboxHostHandlers,
    ): Promise<AlignSandboxResponse> {
      const sandboxHandlers = handlers ?? options.sandboxHandlers;
      return enqueue(async () => {
        let safeId: string;
        try {
          safeId = sanitizeAppId(appId);
        } catch {
          return {
            type: "align-app:response",
            requestId: "invalid",
            appId,
            ok: false,
            error: {
              code: "INVALID_REQUEST",
              message: `Invalid Personal App id: ${appId}`,
            },
          };
        }

        const rawObj =
          typeof payload === "object" && payload !== null
            ? (payload as Record<string, unknown>)
            : undefined;
        const requestId =
          typeof rawObj?.requestId === "string" && rawObj.requestId.length > 0
            ? rawObj.requestId
            : "req-0";

        if (
          !rawObj ||
          (rawObj.type !== undefined && rawObj.type !== "align-app:request") ||
          !isAlignSandboxAction(rawObj.action)
        ) {
          return {
            type: "align-app:response",
            requestId,
            appId: safeId,
            ok: false,
            error: {
              code: "INVALID_REQUEST",
              message: "Unsupported or malformed align-app sandbox request",
            },
          };
        }

        const action: AlignSandboxAction = rawObj.action;
        const body =
          typeof rawObj.payload === "object" && rawObj.payload !== null
            ? (rawObj.payload as Readonly<Record<string, unknown>>)
            : {};

        const app = appsById.get(safeId);
        if (!app) {
          return {
            type: "align-app:response",
            requestId,
            appId: safeId,
            ok: false,
            error: {
              code: "APP_NOT_FOUND",
              message: `Personal App "${safeId}" does not exist`,
            },
          };
        }

        if (!app.enabled) {
          return {
            type: "align-app:response",
            requestId,
            appId: safeId,
            ok: false,
            error: {
              code: "APP_DISABLED",
              message: `Personal App "${safeId}" is disabled`,
            },
          };
        }

        const permCheck = hasAppPermission(app.manifest.permissions, action);
        if (!permCheck.allowed) {
          return {
            type: "align-app:response",
            requestId,
            appId: safeId,
            ok: false,
            error: {
              code: "PERMISSION_DENIED",
              requiredPermission: permCheck.required,
              message: `Personal App "${safeId}" lacks required "${permCheck.required}" permission for action "${action}"`,
            },
          };
        }

        try {
          switch (action) {
            case "getContext": {
              const bindings = await readBindings();
              const view = toView(app, bindings);
              return {
                type: "align-app:response",
                requestId,
                appId: safeId,
                ok: true,
                result: {
                  appId: safeId,
                  title: app.manifest.title,
                  permissions: app.manifest.permissions,
                  pinnedChannelIds: view.pinnedChannelIds,
                },
              };
            }
            case "readWork": {
              const items = (await sandboxHandlers?.onReadWork?.(safeId, body)) ?? [];
              return {
                type: "align-app:response",
                requestId,
                appId: safeId,
                ok: true,
                result: items,
              };
            }
            case "createTask": {
              const title = typeof body.title === "string" ? body.title.trim() : "";
              if (!title) {
                return {
                  type: "align-app:response",
                  requestId,
                  appId: safeId,
                  ok: false,
                  error: {
                    code: "INVALID_REQUEST",
                    message: "createTask requires a non-empty string title",
                  },
                };
              }
              const taskInput = {
                title,
                ...(typeof body.body === "string" ? { body: body.body } : {}),
                ...(typeof body.channelId === "string" ? { channelId: body.channelId } : {}),
              };
              if (!sandboxHandlers?.onCreateTask) {
                return {
                  type: "align-app:response",
                  requestId,
                  appId: safeId,
                  ok: false,
                  error: {
                    code: "HANDLER_ERROR",
                    message: "createTask is not available here: no project is open",
                  },
                };
              }
              const created = await sandboxHandlers.onCreateTask(safeId, taskInput);
              return {
                type: "align-app:response",
                requestId,
                appId: safeId,
                ok: true,
                result:
                  typeof created === "object" && created !== null
                    ? { ok: true, title, ...(created as Record<string, unknown>) }
                    : { ok: true, title },
              };
            }
            case "getStorage": {
              const key = typeof body.key === "string" ? body.key : "";
              if (!key) {
                return {
                  type: "align-app:response",
                  requestId,
                  appId: safeId,
                  ok: false,
                  error: {
                    code: "INVALID_REQUEST",
                    message: "getStorage requires a non-empty key",
                  },
                };
              }
              const store = await readAppStorage(safeId);
              return {
                type: "align-app:response",
                requestId,
                appId: safeId,
                ok: true,
                result: Object.hasOwn(store, key) ? store[key] : null,
              };
            }
            case "setStorage": {
              const key = typeof body.key === "string" ? body.key : "";
              if (!key) {
                return {
                  type: "align-app:response",
                  requestId,
                  appId: safeId,
                  ok: false,
                  error: {
                    code: "INVALID_REQUEST",
                    message: "setStorage requires a non-empty key",
                  },
                };
              }
              const store = await readAppStorage(safeId);
              store[key] = body.value ?? null;
              await writeAppStorage(safeId, store);
              return {
                type: "align-app:response",
                requestId,
                appId: safeId,
                ok: true,
                result: { ok: true },
              };
            }
            case "fetch": {
              const url = typeof body.url === "string" ? body.url.trim() : "";
              if (!/^https?:\/\//i.test(url)) {
                return {
                  type: "align-app:response",
                  requestId,
                  appId: safeId,
                  ok: false,
                  error: {
                    code: "INVALID_REQUEST",
                    message: "fetch requires an http:// or https:// URL",
                  },
                };
              }
              const reqInit = {
                url,
                ...(typeof body.method === "string" ? { method: body.method } : {}),
                ...(typeof body.headers === "object" && body.headers !== null
                  ? { headers: body.headers as Readonly<Record<string, string>> }
                  : {}),
                ...(typeof body.body === "string" ? { body: body.body } : {}),
              };
              if (sandboxHandlers?.onNetworkFetch) {
                const res = await sandboxHandlers.onNetworkFetch(safeId, reqInit);
                return {
                  type: "align-app:response",
                  requestId,
                  appId: safeId,
                  ok: true,
                  result: res,
                };
              }
              const res = await globalThis.fetch(url, {
                ...(reqInit.method !== undefined ? { method: reqInit.method } : {}),
                ...(reqInit.headers !== undefined ? { headers: reqInit.headers } : {}),
                ...(reqInit.body !== undefined ? { body: reqInit.body } : {}),
              });
              const bodyText = await res.text();
              return {
                type: "align-app:response",
                requestId,
                appId: safeId,
                ok: true,
                result: {
                  status: res.status,
                  ok: res.ok,
                  bodyText,
                },
              };
            }
          }
        } catch (error) {
          return {
            type: "align-app:response",
            requestId,
            appId: safeId,
            ok: false,
            error: {
              code: "HANDLER_ERROR",
              message: error instanceof Error ? error.message : String(error),
            },
          };
        }
      });
    },

    apiCatalog(): PluginRuntimeApiCatalog {
      return catalog;
    },

    activePluginTools(): readonly PluginToolDescriptor[] {
      return kernel.activeTools();
    },

    async listMemories(projectId?: string): Promise<readonly GlobalMemoryItem[]> {
      return enqueue(async () => {
        const items = await readMemories();
        const filtered =
          projectId === undefined
            ? items
            : items.filter((item) => item.projectId === undefined || item.projectId === projectId);
        return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      });
    },

    async saveMemory(input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem> {
      return enqueue(async () => {
        const items = await readMemories();
        const id =
          input.id !== undefined && input.id.trim().length > 0
            ? input.id.trim()
            : `mem-${randomUUID().slice(0, 8)}`;
        const updatedAt = new Date().toISOString();
        const saved: GlobalMemoryItem = {
          id,
          title: input.title.trim(),
          body: input.body,
          ...(input.channelTag !== undefined && input.channelTag.trim().length > 0
            ? { channelTag: input.channelTag.trim() }
            : {}),
          ...(input.projectId !== undefined && input.projectId.trim().length > 0
            ? { projectId: input.projectId.trim() }
            : {}),
          updatedAt,
        };
        const idx = items.findIndex((item) => item.id === id);
        if (idx >= 0) {
          items[idx] = saved;
        } else {
          items.push(saved);
        }
        await writeMemories(items);
        options.onChanged?.("memories");
        return saved;
      });
    },

    async seedStarterMemory(card: {
      title: string;
      body: string;
    }): Promise<GlobalMemoryItem | null> {
      return enqueue(async () => {
        if (existsSync(starterMarkerPath)) return null;
        const items = await readMemories();
        await mkdir(stateDir, { recursive: true });
        // Recorded first and for everyone: a person who already keeps memories needs no example,
        // and one who deletes it must not meet it again.
        await writeFile(starterMarkerPath, new Date().toISOString(), "utf8");
        if (items.length > 0) return null;
        const saved: GlobalMemoryItem = {
          id: STARTER_MEMORY_ID,
          title: card.title.trim(),
          body: card.body,
          updatedAt: new Date().toISOString(),
        };
        await writeMemories([saved]);
        options.onChanged?.("memories");
        return saved;
      });
    },

    async removeMemory(memoryId: string): Promise<void> {
      return enqueue(async () => {
        const items = await readMemories();
        const next = items.filter((item) => item.id !== memoryId);
        if (next.length !== items.length) {
          await writeMemories(next);
          options.onChanged?.("memories");
        }
      });
    },

    async dispose(): Promise<void> {
      if (disposed) return;
      disposed = true;
      if (hmrTimer !== undefined) {
        clearTimeout(hmrTimer);
        hmrTimer = undefined;
      }
      watcher?.close();
      watcher = undefined;
      await mutationChain;
      if (ownsKernel) {
        await kernel.dispose();
      } else {
        for (const id of appsById.keys()) {
          await kernel.unloadPlugin(id);
        }
      }
      appsById.clear();
    },
  };
}
