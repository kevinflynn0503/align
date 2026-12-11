import { app, BrowserWindow, ipcMain } from "electron";
import electronUpdater from "electron-updater";

import { desktopSettings, saveDesktopSettings } from "./settings.js";

/*
 * Updates come from the project's GitHub Releases (electron-builder `publish`, `latest-mac.yml`).
 * The app checks shortly after start and every six hours, downloads in the background, and only
 * says so: a dot on 设置 and a 重启以更新 button under 关于与更新. Nothing pops up.
 * Development builds, unsigned builds and background test runs never check.
 */

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest"; checkedAt: string }
  | { kind: "downloading"; version: string; percent: number }
  | { kind: "ready"; version: string; notes: string }
  | { kind: "error"; message: string }
  | { kind: "unavailable"; reason: string };

const FIRST_CHECK_MS = 10_000;
const EVERY_MS = 6 * 60 * 60_000;

let state: UpdateState = { kind: "idle" };
const { autoUpdater } = electronUpdater;

function publish(next: UpdateState): void {
  state = next;
  for (const win of BrowserWindow.getAllWindows())
    if (!win.isDestroyed()) win.webContents.send("desktop:update:state", state);
}

function unavailable(): string | null {
  if (!app.isPackaged) return "development";
  if (process.env.ALIGN_BACKGROUND === "1") return "background";
  return null;
}

const notesText = (notes: unknown): string =>
  typeof notes === "string"
    ? notes.replace(/<[^>]+>/g, "").trim()
    : Array.isArray(notes)
      ? notes.map((n: { note?: string }) => n.note ?? "").join("\n")
      : "";

async function check(): Promise<void> {
  const reason = unavailable();
  if (reason) return publish({ kind: "unavailable", reason });
  if (state.kind === "checking" || state.kind === "downloading" || state.kind === "ready") return;
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    publish({ kind: "error", message: error instanceof Error ? error.message : String(error) });
  }
}

export function setupUpdates(): void {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => publish({ kind: "checking" }));
  autoUpdater.on("update-not-available", () =>
    publish({ kind: "latest", checkedAt: new Date().toISOString() }),
  );
  autoUpdater.on("update-available", (info) =>
    publish({ kind: "downloading", version: info.version, percent: 0 }),
  );
  autoUpdater.on("download-progress", (progress) => {
    if (state.kind === "downloading")
      publish({ ...state, percent: Math.round(progress.percent) });
  });
  autoUpdater.on("update-downloaded", (info) =>
    publish({ kind: "ready", version: info.version, notes: notesText(info.releaseNotes) }),
  );
  autoUpdater.on("error", (error) => publish({ kind: "error", message: error.message }));

  ipcMain.handle("desktop:update:state", () => ({
    version: app.getVersion(),
    state,
    auto: desktopSettings().autoUpdate,
  }));
  ipcMain.handle("desktop:update:check", async () => {
    await check();
    return state;
  });
  ipcMain.handle("desktop:update:install", () => {
    if (state.kind === "ready") autoUpdater.quitAndInstall();
  });
  ipcMain.handle("desktop:update:auto", async (_event, on: unknown) => {
    await saveDesktopSettings({ autoUpdate: on === true });
    if (on === true) void check();
    return desktopSettings().autoUpdate;
  });

  const reason = unavailable();
  if (reason) {
    state = { kind: "unavailable", reason };
    return;
  }
  setTimeout(() => desktopSettings().autoUpdate && void check(), FIRST_CHECK_MS).unref();
  setInterval(() => desktopSettings().autoUpdate && void check(), EVERY_MS).unref();
}
