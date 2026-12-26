import { publishPendingHost, setupUpdates, type Updates } from "./updates.js";
import { registerHostServiceIpc } from "./host-service-ipc.js";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  shell,
  webContents,
} from "electron";
import {
  MAX_IMPORTED_MATERIAL_BYTES,
  TITLEBAR_HEIGHT,
  TRAFFIC_LIGHT_X,
  trafficLightY,
  type PickedPdfMaterial,
} from "@align/contracts";
import { constants } from "node:fs";
import { lstat, open, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { registerHostIpc } from "./host-ipc.js";
import { runFilePath } from "./run-file.js";
import { desktopIconPath } from "./icon.js";
import { installPreviewNavigationGuard } from "./preview-navigation.js";
import { installRendererProtocol, loadRendererWindow } from "./renderer-protocol.js";
import { hostMode, hostService, stateDir, stopHost, stopHostOnQuit } from "./host-process.js";
import { HostUpgradeWatcher } from "./host-upgrade.js";
import { offerMoveToApplications } from "./applications.js";
import { confirmLeaveUnsaved, confirmRestartWithRuns, windowLanguage } from "./prompts.js";
import { UnloadGuard } from "./unload-guard.js";
import { guardGuestWebviewContents, installWebviewSecurityGuards } from "./webview-security.js";
import {
  configureSessions,
  connectionState,
  disposeAllSessions,
  hostFor,
  intendProject,
  noteProject,
} from "./sessions.js";
import { loadDesktopSettings, saveDesktopSettings, desktopSettings } from "./settings.js";
import {
  applyWindowMode,
  DEFAULT_WORKBENCH_WINDOW,
  ONBOARDING_MINIMUM,
  ONBOARDING_WINDOW,
  WORKBENCH_MINIMUM,
  type WindowMode,
} from "./window-mode.js";

/**
 * The desktop shell is thin (docs/product/32 §3): windows, one IPC bridge, and
 * a Host it finds or starts as a separate process. Each window is a session of
 * its own onto that Host and can be on a repository of its own (32 §4.4 rule
 * 6). Quitting the app does not stop the Host, which is how Agents keep
 * working while nobody watches.
 */

/** Read once at startup; see the `will-quit` handler at the bottom. */
let stopHostWithApp = false;
let updates: Updates | null = null;

const windowOf = (contentsId: number): BrowserWindow | null => {
  const contents = webContents.fromId(contentsId);
  return contents ? BrowserWindow.fromWebContents(contents) : null;
};

const unloadGuard = new UnloadGuard({
  // Background journeys never get a visible dialog; the page's refusal stands as before.
  ask: async (contentsId, kind) =>
    process.env.ALIGN_BACKGROUND !== "1" && confirmLeaveUnsaved(windowOf(contentsId), kind),
  repeat: (kind, contentsId) => {
    if (kind === "update") return updates?.installNow() ?? false;
    if (kind === "quit") {
      app.quit();
      return true;
    }
    const win = windowOf(contentsId);
    win?.close();
    return Boolean(win);
  },
});

async function reconnectWindows(): Promise<void> {
  await Promise.allSettled(BrowserWindow.getAllWindows().map((win) => hostFor(win.webContents)));
}

/** Live Runs keep going on the current Host after the restart; the person may wait instead. */
async function beforeUpdateInstall(sender: Electron.WebContents): Promise<boolean> {
  const status = await hostService.status().catch(() => null);
  const liveRuns = status?.liveRuns ?? 0;
  if (
    liveRuns > 0 &&
    !(await confirmRestartWithRuns(BrowserWindow.fromWebContents(sender), liveRuns))
  )
    return false;
  unloadGuard.intend("update");
  return true;
}

const lastProjectFile = () => join(app.getPath("userData"), "last-project.json");

async function rememberProject(root: string): Promise<void> {
  await writeFile(lastProjectFile(), JSON.stringify({ root })).catch(() => undefined);
}

/**
 * The folder a window with no project of its own falls back to. A Host that is
 * already serving it keeps serving it — this is what makes reopening the app
 * after ⌘Q instant.
 */
async function lastProject(): Promise<string | null> {
  try {
    const { root } = JSON.parse(await readFile(lastProjectFile(), "utf8")) as { root: string };
    return root || null;
  } catch {
    return null;
  }
}

async function readPickedPdf(path: string): Promise<PickedPdfMaterial> {
  if ((await lstat(path)).isSymbolicLink())
    throw new Error("请选择 PDF 文件本身，而不是符号链接。");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size <= 0 || info.size > MAX_IMPORTED_MATERIAL_BYTES)
      throw new Error("PDF 文件超过 15 MB，或不是普通文件。");
    const bytes = await file.readFile();
    if (!bytes.subarray(0, 5).equals(Buffer.from("%PDF-")))
      throw new Error("选择的文件不是有效 PDF。");
    return { name: basename(path), dataBase64: bytes.toString("base64") };
  } finally {
    await file.close();
  }
}

/*
 * The ui owns the theme choice, the OS owns the traffic lights, and
 * `nativeTheme` is where the two meet: the renderer pushes its mode down as a
 * theme source, and every resolved change goes back up plus into the window's
 * background colour. The source is remembered here so the very first paint of
 * the next launch is already the right shade.
 */
type ThemeSource = "system" | "light" | "dark";
const SHELL_BG = { light: "#f4f5f7", dark: "#0b0b0b" } as const;
const restoredWindowBounds = new Map<number, Electron.Rectangle>();
const windowModes = new Map<number, WindowMode>();
const resolvedTheme = (): "light" | "dark" => (nativeTheme.shouldUseDarkColors ? "dark" : "light");
const themeSourceFile = () => join(app.getPath("userData"), "theme.json");

async function restoreThemeSource(): Promise<void> {
  try {
    const { source } = JSON.parse(await readFile(themeSourceFile(), "utf8")) as {
      source: ThemeSource;
    };
    if (source === "light" || source === "dark") nativeTheme.themeSource = source;
  } catch {
    // first launch, or the choice is still "system"
  }
}

interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

const windowStateFile = () => join(app.getPath("userData"), "window-state.json");

async function loadWindowState(): Promise<WindowState> {
  try {
    const saved = JSON.parse(await readFile(windowStateFile(), "utf8")) as WindowState;
    if (saved.width >= 960 && saved.height >= 600) return saved;
  } catch {
    // first launch
  }
  return { width: 1440, height: 920 };
}

/**
 * Automated journeys run the real app in the background: ALIGN_BACKGROUND=1 keeps every window
 * off screen and never takes focus, so a person using the machine is not interrupted. Pages
 * still render and can be screenshotted (paintWhenInitiallyHidden).
 */
const BACKGROUND = process.env.ALIGN_BACKGROUND === "1";
function reveal(win: BrowserWindow): void {
  if (BACKGROUND) return;
  win.show();
}

function persistWindowState(win: BrowserWindow): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
      // A compact guide window must never overwrite the user's workbench
      // bounds. They are restored when the guide is completed.
      if (windowModes.get(win.id) === "onboarding") return;
      void writeFile(windowStateFile(), JSON.stringify(win.getNormalBounds())).catch(
        () => undefined,
      );
    }, 300);
  };
  win.on("resize", save);
  win.on("move", save);
}

/**
 * A window with no project yet opens as the compact guide; the saved workbench
 * bounds are kept and restored when the guide ends.
 */
function createWindow(state: WindowState, mode: WindowMode = "workbench"): BrowserWindow {
  const compact = mode === "onboarding";
  const icon = desktopIconPath({
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    compiledMainDir: import.meta.dirname,
  });
  const win = new BrowserWindow({
    ...(compact ? ONBOARDING_WINDOW : state),
    ...(compact ? { center: true } : {}),
    minWidth: compact ? ONBOARDING_MINIMUM.width : WORKBENCH_MINIMUM.width,
    minHeight: compact ? ONBOARDING_MINIMUM.height : WORKBENCH_MINIMUM.height,
    show: false,
    // Hidden title bar with Window Controls Overlay: the renderer gets
    // `env(titlebar-area-*)` and `navigator.windowControlsOverlay`, and lays its own title row
    // out against them. The traffic lights are centred on that row from the shared height.
    titleBarStyle: "hidden",
    titleBarOverlay:
      process.platform === "darwin"
        ? true
        : { height: TITLEBAR_HEIGHT, color: SHELL_BG[resolvedTheme()] },
    trafficLightPosition: { x: TRAFFIC_LIGHT_X, y: trafficLightY() },
    backgroundColor: SHELL_BG[resolvedTheme()],
    icon,
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });
  windowModes.set(win.id, mode);
  const contentsId = win.webContents.id;
  win.on("close", () => unloadGuard.intend("close", contentsId));
  win.webContents.on("will-prevent-unload", (event) => {
    if (unloadGuard.refused(contentsId)) event.preventDefault();
  });
  win.once("closed", () => unloadGuard.closed(contentsId));
  if (compact && state.x !== undefined && state.y !== undefined)
    restoredWindowBounds.set(win.id, {
      x: state.x,
      y: state.y,
      width: state.width,
      height: state.height,
    });
  win.once("closed", () => {
    windowModes.delete(win.id);
    restoredWindowBounds.delete(win.id);
  });
  const removePreviewNavigationGuard = installPreviewNavigationGuard(win.webContents);
  const removeWebviewSecurityGuards = installWebviewSecurityGuards(win.webContents);
  win.once("closed", () => {
    removePreviewNavigationGuard();
    removeWebviewSecurityGuards();
  });
  // Shown by the first `window:set-mode`; this only covers a page that never asks.
  win.once("ready-to-show", () => {
    setTimeout(() => {
      if (!win.isDestroyed() && !win.isVisible()) reveal(win);
    }, 4000);
  });
  persistWindowState(win);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  loadRendererWindow(win, app.isPackaged, process.env.ELECTRON_RENDERER_URL);
  // Review loop for agents and CI: ALIGN_SCREENSHOT=/path.png captures the
  // first paint (+ optional ALIGN_SCREENSHOT_DELAY_MS) and exits. An optional
  // ALIGN_SCREENSHOT_STEPS=/steps.js runs in the page first (async, awaited).
  const shot =
    BrowserWindow.getAllWindows().length === 1 ? process.env.ALIGN_SCREENSHOT : undefined;
  if (shot) {
    win.webContents.once("did-finish-load", () => {
      setTimeout(
        async () => {
          const steps = process.env.ALIGN_SCREENSHOT_STEPS;
          if (steps) {
            const code = await readFile(steps, "utf8");
            await win.webContents.executeJavaScript(`(async () => { ${code} })()`);
          }
          const image = await win.webContents.capturePage();
          await writeFile(shot, image.toPNG());
          const text = await win.webContents.executeJavaScript(
            "document.body.innerText.slice(0, 2000)",
          );
          process.stdout.write(`--- innerText ---\n${text}\n`);
          app.quit();
        },
        Number(process.env.ALIGN_SCREENSHOT_DELAY_MS ?? 2500),
      );
    });
  }
  return win;
}

/*
 * A second window on another repository. Each window has a Host session of its
 * own, so this one opens `root` for itself and leaves every other window where
 * it is; the Host keeps both repositories open at once (32 §4.4 rule 6, §9).
 */
async function openProjectWindow(root: string): Promise<void> {
  const win = createWindow(await loadWindowState());
  intendProject(win.webContents.id, root);
  void hostFor(win.webContents).catch(() => undefined);
}

function buildMenu(): void {
  const openProject = async () => {
    const win = BrowserWindow.getFocusedWindow();
    const result = win
      ? await dialog.showOpenDialog(win, { properties: ["openDirectory"] })
      : await dialog.showOpenDialog({ properties: ["openDirectory"] });
    const root = result.filePaths[0];
    if (!root) return;
    // The focused window is the one that moves; the others keep their project.
    const target = win ?? BrowserWindow.getAllWindows()[0];
    if (!target) return;
    const host = await hostFor(target.webContents);
    // A folder without `.work/` becomes a project here; its Host-written text follows the language
    // this window shows, as when the window itself opens one.
    await host.openProject(root, { language: await windowLanguage(target) });
    await noteProject(target.webContents.id, root, host);
  };
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    {
      label: "File",
      submenu: [
        { label: "Open Repository…", accelerator: "CmdOrCtrl+O", click: () => void openProject() },
        { type: "separator" },
        { role: process.platform === "darwin" ? "close" : "quit" },
      ],
    },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => {
  /*
   * A packaged app already has its icon: the Dock reads `icon.icns` from the
   * bundle, at whichever of its resolutions the tile needs. Overriding that
   * with a single PNG replaces the bundle icon the moment the app launches, so
   * the Dock tile visibly changes on open. Development has no bundle to read
   * from, and there the override is the only way to get the mark instead of the
   * generic Electron icon.
   */
  if (process.platform === "darwin" && !app.isPackaged)
    app.dock?.setIcon(
      desktopIconPath({
        packaged: app.isPackaged,
        resourcesPath: process.resourcesPath,
        compiledMainDir: import.meta.dirname,
      }),
    );
  installRendererProtocol(undefined, () => join(stateDir(), "apps"));
  app.on("web-contents-created", (_event, contents) => {
    guardGuestWebviewContents(contents, (url) => void shell.openExternal(url));
  });
  buildMenu();
  configureSessions({ remember: rememberProject, lastProject });
  registerHostIpc(hostFor, {
    onProjectOpened: noteProject,
    pickDirectory: async (win) => {
      const options = { properties: ["openDirectory", "createDirectory"] as const };
      const result = win
        ? await dialog.showOpenDialog(win, { properties: [...options.properties] })
        : await dialog.showOpenDialog({ properties: [...options.properties] });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    pickSkillArchive: async (win) => {
      const options = {
        properties: ["openFile"] as const,
        filters: [{ name: "Skill", extensions: ["zip", "skill"] }],
      };
      const result = win
        ? await dialog.showOpenDialog(win, { ...options, properties: [...options.properties] })
        : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    pickPdfMaterial: async (win) => {
      const options = {
        properties: ["openFile"] as const,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      };
      const result = win
        ? await dialog.showOpenDialog(win, {
            properties: [...options.properties],
            filters: options.filters,
          })
        : await dialog.showOpenDialog({
            properties: [...options.properties],
            filters: options.filters,
          });
      const path = result.filePaths[0];
      return result.canceled || !path ? null : readPickedPdf(path);
    },
    openWindow: openProjectWindow,
  });
  registerHostServiceIpc(hostService, reconnectWindows);
  ipcMain.handle("desktop:settings:get", () => desktopSettings());
  ipcMain.handle("host:connection:get", (event) => connectionState(event.sender.id));
  ipcMain.handle("desktop:settings:set", async (_event, patch: unknown) => {
    const settings = await saveDesktopSettings(patch);
    stopHostWithApp = settings.stopHostOnQuit;
    return settings;
  });
  ipcMain.handle("desktop:reveal-run-file", (_event, path: unknown) => {
    const file = runFilePath(stateDir(), path);
    if (file) shell.showItemInFolder(file);
    return file !== null;
  });
  ipcMain.handle("window:set-mode", (event, mode: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    if (mode !== "onboarding" && mode !== "workbench") return;
    // The window stays hidden until the page has said which size it needs, so
    // the first paint is already the right size and nothing animates.
    const animate = win.isVisible();
    if (windowModes.get(win.id) !== mode) {
      const current = win.getBounds();
      if (mode === "onboarding") {
        if (!restoredWindowBounds.has(win.id)) restoredWindowBounds.set(win.id, current);
        windowModes.set(win.id, mode);
        applyWindowMode(win, mode, DEFAULT_WORKBENCH_WINDOW, animate);
      } else {
        const saved = restoredWindowBounds.get(win.id);
        windowModes.set(win.id, mode);
        if (saved) {
          win.setMinimumSize(WORKBENCH_MINIMUM.width, WORKBENCH_MINIMUM.height);
          win.setBounds(saved, animate);
          restoredWindowBounds.delete(win.id);
        } else {
          applyWindowMode(win, mode, DEFAULT_WORKBENCH_WINDOW, animate);
        }
      }
    }
    if (!win.isVisible()) reveal(win);
  });
  ipcMain.handle("theme:resolved", () => resolvedTheme());
  ipcMain.handle("theme:source", async (_event, value: unknown) => {
    const source: ThemeSource = value === "light" || value === "dark" ? value : "system";
    nativeTheme.themeSource = source;
    await writeFile(themeSourceFile(), JSON.stringify({ source })).catch(() => undefined);
    return resolvedTheme();
  });
  nativeTheme.on("updated", () => {
    const resolved = resolvedTheme();
    for (const win of BrowserWindow.getAllWindows()) {
      win.setBackgroundColor(SHELL_BG[resolved]);
      win.webContents.send("theme:changed", resolved);
    }
  });
  await restoreThemeSource();
  await loadDesktopSettings();
  const placement = await offerMoveToApplications();
  if (placement === "moved") return;
  updates = setupUpdates(beforeUpdateInstall, (state) => {
    // A restart that failed is over; a later close or quit must not be taken for it.
    if (state.kind === "error" || state.kind === "blocked") unloadGuard.cancel();
  });
  if (placement === "blocked") updates.block();
  stopHostWithApp = await stopHostOnQuit();
  const first = createWindow(
    await loadWindowState(),
    (await lastProject()) ? "workbench" : "onboarding",
  );
  // Its session also reopens the last project; the window paints either way.
  await hostFor(first.webContents).catch(() => undefined);
  if (app.isPackaged && hostMode() === "process")
    void new HostUpgradeWatcher({
      appVersion: app.getVersion(),
      status: () => hostService.status(),
      restart: () => hostService.control("restart"),
      reconnect: reconnectWindows,
      publish: publishPendingHost,
      everyMs: 30_000,
    }).tick();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void loadWindowState().then(createWindow);
  });
});

app.on("before-quit", () => unloadGuard.intend("quit"));

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// The Host outlives the app on purpose (32 §4.4 rule 3); the setting is for
// people who would rather nothing kept running behind their back. The
// sessions go either way, so the Host sees its clients leave.
let stoppingForQuit = false;
app.on("will-quit", (event) => {
  disposeAllSessions();
  if (!stopHostWithApp || stoppingForQuit) return;
  event.preventDefault();
  stoppingForQuit = true;
  void stopHost().finally(() => {
    stopHostWithApp = false;
    app.quit();
  });
});
