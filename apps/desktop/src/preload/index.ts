import { contextBridge, ipcRenderer } from "electron";
import type {
  HostServiceStatus,
  HostServiceAction,
  HostServiceReceipt,
  HostServiceLog,
  HostConnectionState,
} from "@align/contracts";
import type { PickedPdfMaterial } from "@align/contracts";

/** The only surface the renderer sees. Mirrors `Host` one level down. */
const bridge = {
  call: (method: string, args: unknown[]) => ipcRenderer.invoke("host:call", method, args),
  pickDirectory: (): Promise<string | null> => ipcRenderer.invoke("host:pick-directory"),
  pickSkillArchive: (): Promise<string | null> => ipcRenderer.invoke("host:pick-skill-archive"),
  pickPdfMaterial: (): Promise<PickedPdfMaterial | null> =>
    ipcRenderer.invoke("host:pick-pdf-material"),
  /** Second window on another repository; the Host still serves one project at a time. */
  openProjectWindow: (root: string): Promise<void> =>
    ipcRenderer.invoke("window:open-project", root),
  resolvedTheme: (): Promise<"light" | "dark"> => ipcRenderer.invoke("theme:resolved"),
  /** Hands the user's choice to `nativeTheme`, which answers with what it resolved to. */
  setThemeSource: (source: "system" | "light" | "dark"): Promise<"light" | "dark"> =>
    ipcRenderer.invoke("theme:source", source),
  onThemeChange: (listener: (resolved: "light" | "dark") => void) => {
    const handler = (_e: unknown, resolved: "light" | "dark") => listener(resolved);
    ipcRenderer.on("theme:changed", handler);
    return () => ipcRenderer.removeListener("theme:changed", handler);
  },
  onChange: (listener: (change: unknown) => void) => {
    const handler = (_e: unknown, change: unknown) => listener(change);
    ipcRenderer.on("host:change", handler);
    return () => ipcRenderer.removeListener("host:change", handler);
  },
  onConnectionChange: (listener: (state: HostConnectionState) => void) => {
    const handler = (_e: unknown, state: HostConnectionState) => listener(state);
    ipcRenderer.on("host:connection", handler);
    return () => ipcRenderer.removeListener("host:connection", handler);
  },
  connectionState: (): Promise<HostConnectionState> => ipcRenderer.invoke("host:connection:get"),
  startStream: (
    streamId: string,
    runId: string,
    onEvent: (e: unknown) => void,
    onEnd: (error?: string) => void,
  ) => {
    const eventHandler = (_e: unknown, id: string, event: unknown) =>
      id === streamId && onEvent(event);
    const endHandler = (_e: unknown, id: string, error?: string) => {
      if (id !== streamId) return;
      ipcRenderer.removeListener("host:stream:event", eventHandler);
      ipcRenderer.removeListener("host:stream:end", endHandler);
      onEnd(error);
    };
    ipcRenderer.on("host:stream:event", eventHandler);
    ipcRenderer.on("host:stream:end", endHandler);
    void ipcRenderer
      .invoke("host:stream:start", streamId, runId)
      .catch((error: unknown) =>
        endHandler(undefined, streamId, error instanceof Error ? error.message : String(error)),
      );
    return () => {
      ipcRenderer.removeListener("host:stream:event", eventHandler);
      ipcRenderer.removeListener("host:stream:end", endHandler);
      void ipcRenderer.invoke("host:stream:stop", streamId);
    };
  },
};

export type AlignBridge = typeof bridge;

/**
 * Settings that belong to this machine's shell rather than to the project, so
 * they stay out of `Host`: the renderer only ever sees these two calls, and a
 * browser build sees no `alignDesktop` at all.
 */
const desktop = {
  hostServiceStatus: (): Promise<HostServiceStatus> =>
    ipcRenderer.invoke("desktop:host-service:status"),
  controlHostService: (action: HostServiceAction): Promise<HostServiceReceipt> =>
    ipcRenderer.invoke("desktop:host-service:control", action),
  hostServiceLog: (): Promise<HostServiceLog> => ipcRenderer.invoke("desktop:host-service:log"),
  settings: (): Promise<{ notifications: boolean; stopHostOnQuit: boolean }> =>
    ipcRenderer.invoke("desktop:settings:get"),
  setSettings: (patch: {
    notifications?: boolean;
    stopHostOnQuit?: boolean;
  }): Promise<{ notifications: boolean; stopHostOnQuit: boolean }> =>
    ipcRenderer.invoke("desktop:settings:set", patch),
  setWindowMode: (mode: "onboarding" | "workbench"): Promise<void> =>
    ipcRenderer.invoke("window:set-mode", mode),
  /** Shows a file a Run keeps (an attachment or an agent's upload) in the system file manager. */
  revealRunFile: (path: string): Promise<boolean> =>
    ipcRenderer.invoke("desktop:reveal-run-file", path),
  personalAppScheme: "align-app" as const,
  /** The app's version and where updating stands; `onUpdate` hears every change. */
  updateState: (): Promise<{
    version: string;
    state: unknown;
    auto: boolean;
    host: { version: string; liveRuns: number } | null;
  }> => ipcRenderer.invoke("desktop:update:state"),
  checkForUpdate: (): Promise<unknown> => ipcRenderer.invoke("desktop:update:check"),
  downloadUpdate: (): Promise<unknown> => ipcRenderer.invoke("desktop:update:download"),
  installUpdate: (): Promise<void> => ipcRenderer.invoke("desktop:update:install"),
  setAutoUpdate: (on: boolean): Promise<boolean> => ipcRenderer.invoke("desktop:update:auto", on),
  onUpdate: (listener: (state: unknown) => void): (() => void) => {
    const handler = (_event: unknown, state: unknown) => listener(state);
    ipcRenderer.on("desktop:update:state", handler);
    return () => ipcRenderer.removeListener("desktop:update:state", handler);
  },
  /** The background service still on an older version until its running tasks finish. */
  onUpdateHost: (
    listener: (host: { version: string; liveRuns: number } | null) => void,
  ): (() => void) => {
    const handler = (_event: unknown, host: { version: string; liveRuns: number } | null) =>
      listener(host);
    ipcRenderer.on("desktop:update:host", handler);
    return () => ipcRenderer.removeListener("desktop:update:host", handler);
  },
};

export type AlignDesktop = typeof desktop;

contextBridge.exposeInMainWorld("alignHost", bridge);
contextBridge.exposeInMainWorld("alignDesktop", desktop);
