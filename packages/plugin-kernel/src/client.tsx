/**
 * Browser Renderer Personal App Sandbox & UI Slot Composition (`@align/plugin-kernel/client`).
 *
 * Derived from MIT-licensed `deepseek-ai/deepseek-harness` @ `da0d9842537f4ce472691d53ad9467eaa5a0b0a8`:
 * - `packages/client/script-realm-iframe/src/client/iframe.ts` (isolated iframe realm & immutable global binding)
 * - `packages/client/ui-slots/src/client/renderer.ts` (`useSyncExternalStore` slot subscription & outlet rendering)
 * See `third_party/dsh/README.md` and `third_party/dsh/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/ORIGIN.json`.
 *
 * Pure browser module: ZERO `node:*`, `electron`, or `@align/real-host` imports.
 */
import type { PersonalAppBridgeResponse, PersonalAppSlot, PersonalAppView } from "@align/contracts";
import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  AlignPluginKernel,
  hasAppPermission,
  isAlignSandboxAction,
  type AlignSandboxRequest,
  type AlignSandboxResponse,
  type SlotContribution,
} from "./kernel.js";

export interface PersonalAppSandboxProps {
  readonly app: PersonalAppView;
  readonly channelId?: string;
  readonly projectId?: string;
  readonly theme?: "light" | "dark";
  readonly className?: string;
  readonly onCreateTask?: (title: string) => void;
  readonly onGetStorage?: (key: string) => unknown | Promise<unknown>;
  readonly onSetStorage?: (key: string, value: unknown) => void | Promise<void>;
  readonly onReadWork?: (query?: Readonly<Record<string, unknown>>) => unknown | Promise<unknown>;
  /** When given, every call but `getContext` is answered (and permission-checked) by the Host. */
  readonly onBridgeRequest?: (request: AlignSandboxRequest) => Promise<PersonalAppBridgeResponse>;
}

const fallbackClientStorage = new Map<string, Map<string, unknown>>();

function getClientAppStore(appId: string): Map<string, unknown> {
  let store = fallbackClientStorage.get(appId);
  if (!store) {
    store = new Map<string, unknown>();
    fallbackClientStorage.set(appId, store);
  }
  return store;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function isDirectFrameUrl(entryUrl: string): boolean {
  return /^(?:https?|align-app):\/\//i.test(entryUrl.trim());
}

export interface SandboxSrcDocOptions {
  readonly app: PersonalAppView;
  readonly channelId?: string;
  readonly projectId?: string;
  readonly theme: "light" | "dark";
}

export function buildPersonalAppSrcDoc({
  app,
  channelId,
  projectId,
  theme,
}: SandboxSrcDocOptions): string {
  const initialContext = {
    appId: app.manifest.id,
    title: app.manifest.title,
    ...(channelId !== undefined ? { channelId } : {}),
    ...(projectId !== undefined ? { projectId } : {}),
    theme,
    permissions: app.manifest.permissions,
  };

  const headPrelude = `<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style id="align-sandbox-tokens">
  :root {
    color-scheme: light;
    --row: 32px;
    --align-bg: var(--surface-0, light-dark(rgb(252 252 253), rgb(18 18 20)));
    --align-surface: var(--surface-1, light-dark(rgb(244 244 246), rgb(26 26 30)));
    --align-fg: var(--ink-1, light-dark(rgb(24 24 27), rgb(242 242 245)));
    --align-muted: var(--ink-3, light-dark(rgb(113 113 122), rgb(161 161 170)));
    --align-border: var(--line-1, light-dark(rgb(228 228 231), rgb(46 46 52)));
    --align-accent: var(--accent, light-dark(rgb(109 74 255), rgb(139 112 255)));
    --align-accent-tint: light-dark(rgb(238 233 255), rgb(44 36 78));
  }
  html[data-theme="dark"] {
    color-scheme: dark;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--align-bg);
    color: var(--align-fg);
    font-family: "Lexend", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 13px;
    line-height: 1.5;
  }
</style>
<script id="align-app-sdk">
(() => {
  let currentContext = ${safeJsonForInlineScript(initialContext)};
  let seq = 0;
  const pending = new Map();
  const contextListeners = new Set();

  function applyTheme(nextTheme) {
    if (nextTheme === "dark" || nextTheme === "light") {
      document.documentElement.setAttribute("data-theme", nextTheme);
    }
  }
  applyTheme(currentContext.theme);

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "align-app:response" && typeof msg.requestId === "string") {
      const waiter = pending.get(msg.requestId);
      if (!waiter) return;
      pending.delete(msg.requestId);
      if (msg.ok) {
        waiter.resolve(msg.result);
      } else {
        const err = new Error((msg.error && msg.error.message) || "Align sandbox bridge error");
        err.code = msg.error && msg.error.code;
        waiter.reject(err);
      }
    } else if (msg.type === "align-app:context" && msg.context) {
      currentContext = msg.context;
      applyTheme(currentContext.theme);
      for (const fn of [...contextListeners]) {
        try { fn(currentContext); } catch {}
      }
    }
  });

  function request(action, payload) {
    const requestId = "req-" + (++seq);
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
      window.parent.postMessage({
        type: "align-app:request",
        requestId,
        appId: currentContext.appId,
        action,
        payload: payload || {},
      }, "*");
    });
  }

  const createTask = (input) => request(
    "createTask",
    typeof input === "string" ? { title: input } : (input || {})
  );
  const listTasks = (channelId) => request(
    "readWork",
    channelId ? { channelId } : {}
  );
  const bridge = Object.freeze({
    version: "1.0.0",
    getContext: () => request("getContext", {}),
    readWork: (query) => request("readWork", query || {}),
    listTasks,
    createTask,
    work: Object.freeze({
      listTasks,
      createTask,
    }),
    getStorage: (key) => request("getStorage", { key }),
    setStorage: (key, value) => request("setStorage", { key, value }),
    fetch: (url, init) => request("fetch", Object.assign({ url }, init || {})),
    onContextChange: (listener) => {
      if (typeof listener !== "function") return () => {};
      contextListeners.add(listener);
      return () => { contextListeners.delete(listener); };
    },
  });

  Object.defineProperty(window, "alignApp", {
    value: bridge,
    enumerable: true,
    writable: false,
    configurable: false,
  });
})();
</script>`;

  const rawSource = app.sourceCode?.trim();
  if (rawSource && rawSource.length > 0) {
    if (/^<!doctype\s+html/i.test(rawSource) || /^<html[\s>]/i.test(rawSource)) {
      if (/<head[\s>]/i.test(rawSource)) {
        return rawSource.replace(/<head(\s[^>]*)?>/i, (match) => `${match}\n${headPrelude}`);
      }
      return `${headPrelude}\n${rawSource}`;
    }
    if (rawSource.startsWith("<")) {
      return `<!doctype html>
<html lang="zh-CN" data-theme="${theme}">
<head>${headPrelude}</head>
<body>${rawSource}</body>
</html>`;
    }
    return `<!doctype html>
<html lang="zh-CN" data-theme="${theme}">
<head>${headPrelude}</head>
<body>
  <div id="root"></div>
  <script type="module">
${rawSource.replace(/<\/script/gi, "<\\/script")}
  </script>
</body>
</html>`;
  }

  const canWriteWork = app.manifest.permissions.includes("write-work");
  return `<!doctype html>
<html lang="zh-CN" data-theme="${theme}">
<head>
  ${headPrelude}
  <title>${escapeHtml(app.manifest.title)}</title>
</head>
<body>
  <main style="padding:16px;display:flex;flex-direction:column;gap:12px;">
    <header style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
      <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(app.manifest.title)}</strong>
      <span id="align-channel-chip" style="font-size:12px;color:var(--align-muted);white-space:nowrap;">${escapeHtml(channelId ?? "全局")}</span>
    </header>
    ${
      app.manifest.subtitle
        ? `<p style="margin:0;color:var(--align-muted);">${escapeHtml(app.manifest.subtitle)}</p>`
        : ""
    }
    ${
      canWriteWork
        ? `<form id="quick-task-form" style="display:flex;gap:8px;">
      <input id="quick-task-title" placeholder="在当前频道新建任务…" style="flex:1;height:var(--row);padding:0 10px;border:1px solid var(--align-border);border-radius:6px;background:var(--align-surface);color:var(--align-fg);" />
      <button type="submit" style="height:var(--row);padding:0 12px;border:1px solid var(--align-border);border-radius:6px;background:var(--align-accent-tint);color:var(--align-fg);cursor:pointer;white-space:nowrap;">创建任务</button>
    </form>`
        : ""
    }
  </main>
  <script>
    window.alignApp.onContextChange((ctx) => {
      const chip = document.getElementById("align-channel-chip");
      if (chip) chip.textContent = ctx.channelId || "全局";
    });
    const form = document.getElementById("quick-task-form");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = document.getElementById("quick-task-title");
        const title = input && input.value ? input.value.trim() : "";
        if (!title) return;
        input.value = "";
        await window.alignApp.createTask(title);
      });
    }
  </script>
</body>
</html>`;
}

export function PersonalAppSandbox({
  app,
  channelId,
  projectId,
  theme = "light",
  className,
  onCreateTask,
  onGetStorage,
  onSetStorage,
  onReadWork,
  onBridgeRequest,
}: PersonalAppSandboxProps): ReactElement {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const handlersRef = useRef({
    app,
    channelId,
    projectId,
    theme,
    onCreateTask,
    onGetStorage,
    onSetStorage,
    onReadWork,
    onBridgeRequest,
  });
  handlersRef.current = {
    app,
    channelId,
    projectId,
    theme,
    onCreateTask,
    onGetStorage,
    onSetStorage,
    onReadWork,
    onBridgeRequest,
  };

  const useExternalSrc =
    (app.sourceCode === undefined || app.sourceCode.trim().length === 0) &&
    isDirectFrameUrl(app.entryUrl);

  const srcDoc = useMemo(() => {
    if (useExternalSrc) return undefined;
    return buildPersonalAppSrcDoc({
      app,
      ...(channelId !== undefined ? { channelId } : {}),
      ...(projectId !== undefined ? { projectId } : {}),
      theme,
    });
    // Intentionally exclude `theme`/`channelId`/`projectId` from `srcDoc` rebuilds when `sourceCode`
    // is unchanged? Re-syncing via postMessage keeps live iframe DOM state intact!
  }, [
    app.manifest.id,
    app.manifest.title,
    app.manifest.subtitle,
    app.manifest.permissions,
    app.sourceCode,
    useExternalSrc,
  ]);

  useEffect(() => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow) return;
    targetWindow.postMessage(
      {
        type: "align-app:context",
        context: {
          appId: app.manifest.id,
          title: app.manifest.title,
          ...(channelId !== undefined ? { channelId } : {}),
          ...(projectId !== undefined ? { projectId } : {}),
          theme,
          permissions: app.manifest.permissions,
        },
      },
      "*",
    );
  }, [app.manifest.id, app.manifest.title, app.manifest.permissions, channelId, projectId, theme]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const handleMessage = (event: MessageEvent<unknown>): void => {
      const frameWin = iframeRef.current?.contentWindow;
      if (!frameWin || event.source !== frameWin) return;

      const raw = event.data;
      if (typeof raw !== "object" || raw === null) return;
      const msg = raw as Record<string, unknown>;
      if (msg.type !== "align-app:request" || typeof msg.requestId !== "string") return;

      const requestId = msg.requestId;
      const current = handlersRef.current;
      const appId = current.app.manifest.id;

      const reply = (response: AlignSandboxResponse): void => {
        iframeRef.current?.contentWindow?.postMessage(response, "*");
      };

      if (!current.app.enabled) {
        reply({
          type: "align-app:response",
          requestId,
          appId,
          ok: false,
          error: {
            code: "APP_DISABLED",
            message: `Personal App "${appId}" is disabled`,
          },
        });
        return;
      }

      if (!isAlignSandboxAction(msg.action)) {
        reply({
          type: "align-app:response",
          requestId,
          appId,
          ok: false,
          error: {
            code: "INVALID_REQUEST",
            message: `Unsupported sandbox action: ${String(msg.action)}`,
          },
        });
        return;
      }

      const action = msg.action;
      const payload =
        typeof msg.payload === "object" && msg.payload !== null
          ? (msg.payload as Readonly<Record<string, unknown>>)
          : {};

      const perm = hasAppPermission(current.app.manifest.permissions, action);
      if (!perm.allowed) {
        reply({
          type: "align-app:response",
          requestId,
          appId,
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            requiredPermission: perm.required,
            message: `Personal App "${appId}" lacks "${perm.required}" permission for "${action}"`,
          },
        });
        return;
      }

      const run = async (): Promise<void> => {
        try {
          if (current.onBridgeRequest && action !== "getContext") {
            // The Host answers (and enforces) every call; nothing runs here as well.
            const delegated = await current.onBridgeRequest({
              type: "align-app:request",
              requestId,
              appId,
              action,
              payload,
            });
            reply(delegated as AlignSandboxResponse);
            return;
          }

          switch (action) {
            case "getContext": {
              reply({
                type: "align-app:response",
                requestId,
                appId,
                ok: true,
                result: {
                  appId,
                  title: current.app.manifest.title,
                  ...(current.channelId !== undefined ? { channelId: current.channelId } : {}),
                  ...(current.projectId !== undefined ? { projectId: current.projectId } : {}),
                  theme: current.theme,
                  permissions: current.app.manifest.permissions,
                },
              });
              return;
            }
            case "createTask": {
              const title = typeof payload.title === "string" ? payload.title.trim() : "";
              if (!title) {
                reply({
                  type: "align-app:response",
                  requestId,
                  appId,
                  ok: false,
                  error: {
                    code: "INVALID_REQUEST",
                    message: "createTask requires a non-empty title",
                  },
                });
                return;
              }
              current.onCreateTask?.(title);
              reply({
                type: "align-app:response",
                requestId,
                appId,
                ok: true,
                result: { ok: true, title },
              });
              return;
            }
            case "getStorage": {
              const key = typeof payload.key === "string" ? payload.key : "";
              if (!key) {
                reply({
                  type: "align-app:response",
                  requestId,
                  appId,
                  ok: false,
                  error: {
                    code: "INVALID_REQUEST",
                    message: "getStorage requires a non-empty key",
                  },
                });
                return;
              }
              const value = current.onGetStorage
                ? await current.onGetStorage(key)
                : getClientAppStore(appId).get(key);
              reply({
                type: "align-app:response",
                requestId,
                appId,
                ok: true,
                result: value ?? null,
              });
              return;
            }
            case "setStorage": {
              const key = typeof payload.key === "string" ? payload.key : "";
              if (!key) {
                reply({
                  type: "align-app:response",
                  requestId,
                  appId,
                  ok: false,
                  error: {
                    code: "INVALID_REQUEST",
                    message: "setStorage requires a non-empty key",
                  },
                });
                return;
              }
              getClientAppStore(appId).set(key, payload.value ?? null);
              if (current.onSetStorage) {
                await current.onSetStorage(key, payload.value ?? null);
              }
              reply({
                type: "align-app:response",
                requestId,
                appId,
                ok: true,
                result: { ok: true },
              });
              return;
            }
            case "readWork": {
              const items = current.onReadWork ? await current.onReadWork(payload) : [];
              reply({
                type: "align-app:response",
                requestId,
                appId,
                ok: true,
                result: items ?? [],
              });
              return;
            }
            case "fetch": {
              const url = typeof payload.url === "string" ? payload.url.trim() : "";
              if (!/^https?:\/\//i.test(url)) {
                reply({
                  type: "align-app:response",
                  requestId,
                  appId,
                  ok: false,
                  error: {
                    code: "INVALID_REQUEST",
                    message: "fetch requires an http:// or https:// URL",
                  },
                });
                return;
              }
              const res = await globalThis.fetch(url, {
                ...(typeof payload.method === "string" ? { method: payload.method } : {}),
                ...(typeof payload.headers === "object" && payload.headers !== null
                  ? { headers: payload.headers as Readonly<Record<string, string>> }
                  : {}),
                ...(typeof payload.body === "string" ? { body: payload.body } : {}),
              });
              const bodyText = await res.text();
              reply({
                type: "align-app:response",
                requestId,
                appId,
                ok: true,
                result: { status: res.status, ok: res.ok, bodyText },
              });
              return;
            }
          }
        } catch (error) {
          reply({
            type: "align-app:response",
            requestId,
            appId,
            ok: false,
            error: {
              code: "HANDLER_ERROR",
              message: error instanceof Error ? error.message : String(error),
            },
          });
        }
      };

      void run();
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, []);

  if (!app.enabled) {
    return (
      <div data-app-id={app.manifest.id} data-app-disabled="true" className={className}>
        {app.manifest.title}
      </div>
    );
  }

  return (
    <div
      data-app-id={app.manifest.id}
      className={className}
      style={{
        width: "100%",
        height: "100%",
        minHeight: "220px",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <iframe
        ref={iframeRef}
        title={app.manifest.title}
        name={`align-app-sandbox-${app.manifest.id}`}
        sandbox="allow-scripts"
        {...(useExternalSrc ? { src: app.entryUrl } : { srcDoc: srcDoc ?? "" })}
        style={{ width: "100%", flex: 1, border: 0, background: "transparent" }}
      />
    </div>
  );
}

const defaultClientKernel = new AlignPluginKernel();
const PluginKernelContext = createContext<AlignPluginKernel>(defaultClientKernel);

export interface PluginKernelProviderProps {
  readonly kernel: AlignPluginKernel;
  readonly children: ReactNode;
}

export function PluginKernelProvider({
  kernel,
  children,
}: PluginKernelProviderProps): ReactElement {
  return <PluginKernelContext.Provider value={kernel}>{children}</PluginKernelContext.Provider>;
}

export function usePluginKernel(): AlignPluginKernel {
  return useContext(PluginKernelContext);
}

export function useSlotEntries(
  slot: PersonalAppSlot,
  kernelOverride?: AlignPluginKernel,
): readonly SlotContribution[] {
  const contextKernel = usePluginKernel();
  const activeKernel = kernelOverride ?? contextKernel;
  return useSyncExternalStore(
    (onStoreChange) => activeKernel.subscribeSlot(slot, onStoreChange),
    () => activeKernel.entriesOfSlot(slot),
    () => activeKernel.entriesOfSlot(slot),
  );
}

export interface SlotRendererProps {
  readonly slot: PersonalAppSlot;
  readonly kernel?: AlignPluginKernel;
  readonly channelId?: string;
  readonly projectId?: string;
  readonly theme?: "light" | "dark";
  readonly onCreateTask?: (title: string) => void;
  readonly slotProps?: Readonly<Record<string, unknown>>;
  readonly fallback?: ReactNode;
  readonly renderEntry?: (entry: SlotContribution) => ReactNode;
}

export function SlotRenderer({
  slot,
  kernel,
  channelId,
  projectId,
  theme,
  onCreateTask,
  slotProps,
  fallback = null,
  renderEntry,
}: SlotRendererProps): ReactElement {
  const entries = useSlotEntries(slot, kernel);

  if (entries.length === 0) {
    return <Fragment>{fallback}</Fragment>;
  }

  return (
    <Fragment>
      {entries.map((entry) => {
        if (renderEntry) {
          return <Fragment key={entry.id}>{renderEntry(entry)}</Fragment>;
        }
        if (entry.render) {
          return <Fragment key={entry.id}>{entry.render(slotProps ?? {}) as ReactNode}</Fragment>;
        }
        if (entry.app) {
          return (
            <PersonalAppSandbox
              key={entry.id}
              app={entry.app}
              {...(channelId !== undefined ? { channelId } : {})}
              {...(projectId !== undefined ? { projectId } : {})}
              {...(theme !== undefined ? { theme } : {})}
              {...(onCreateTask !== undefined ? { onCreateTask } : {})}
            />
          );
        }
        return null;
      })}
    </Fragment>
  );
}
