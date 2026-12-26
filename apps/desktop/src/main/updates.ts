import { app, BrowserWindow, ipcMain } from "electron";
import electronUpdater from "electron-updater";

import type { PendingHost } from "./host-upgrade.js";
import { desktopSettings, saveDesktopSettings } from "./settings.js";
import { UpdateController, type UpdateState } from "./update-controller.js";

/*
 * Updates come from the project's GitHub Releases (electron-builder `publish`, `latest-mac.yml`).
 * With 自动更新 on, the app checks shortly after start and every six hours, downloads in the
 * background and installs on quit; with it off, only 检查更新 checks and the person downloads
 * and installs. Either way it only says so: a dot on 设置 and the buttons under 关于与更新.
 * Development builds and background test runs never check; signing is not checked here.
 */

export type { UpdateState };

const FIRST_CHECK_MS = 10_000;
const EVERY_MS = 6 * 60 * 60_000;

function broadcast(channel: string, value: unknown): void {
  for (const win of BrowserWindow.getAllWindows())
    if (!win.isDestroyed()) win.webContents.send(channel, value);
}

function unavailable(): string | null {
  if (!app.isPackaged) return "development";
  if (process.env.ALIGN_BACKGROUND === "1") return "background";
  return null;
}

let pendingHost: PendingHost | null = null;

export function publishPendingHost(pending: PendingHost | null): void {
  pendingHost = pending;
  broadcast("desktop:update:host", pending);
}

export interface Updates {
  /** Restart into the downloaded version now, without asking again; false when there is none. */
  installNow(): boolean;
  /** Updates cannot work from where the app runs; say so instead of trying. */
  block(): void;
}

/**
 * `beforeInstall` runs when 重启以更新 is clicked and may decline (the person chose later);
 * it is where unsaved pages and live Runs get their say.
 */
export function setupUpdates(
  beforeInstall: (sender: Electron.WebContents) => Promise<boolean>,
  onState: (state: UpdateState) => void = () => undefined,
) {
  const { autoUpdater } = electronUpdater;
  const updates = new UpdateController(autoUpdater, {
    auto: () => desktopSettings().autoUpdate,
    publish: (state) => {
      onState(state);
      broadcast("desktop:update:state", state);
    },
    unavailable,
  });

  ipcMain.handle("desktop:update:state", () => ({
    version: app.getVersion(),
    state: updates.state,
    auto: desktopSettings().autoUpdate,
    host: pendingHost,
  }));
  ipcMain.handle("desktop:update:check", () => updates.check());
  ipcMain.handle("desktop:update:download", () => updates.download());
  ipcMain.handle("desktop:update:install", async (event) => {
    if (updates.state.kind !== "ready") return;
    if (await beforeInstall(event.sender)) updates.install();
  });
  ipcMain.handle("desktop:update:auto", async (_event, on: unknown) => {
    const settings = await saveDesktopSettings({ autoUpdate: on === true });
    updates.applyAuto(settings.autoUpdate);
    if (settings.autoUpdate) void updates.check();
    return settings.autoUpdate;
  });

  if (!unavailable()) {
    setTimeout(() => desktopSettings().autoUpdate && void updates.check(), FIRST_CHECK_MS).unref();
    setInterval(() => desktopSettings().autoUpdate && void updates.check(), EVERY_MS).unref();
  }
  return {
    installNow: () => updates.install(),
    block: () => updates.block(),
  } satisfies Updates;
}
