import { app } from "electron";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/*
 * Choices that belong to this machine's app shell rather than to the project,
 * so they are not part of the `Host` interface: they live in a small JSON file
 * under `userData` and reach the renderer over `desktop:settings:get/set`.
 */

export interface DesktopSettings {
  /** Native notifications for 等你处理 and 待审查 (33 §7 E11). */
  readonly notifications: boolean;
  readonly stopHostOnQuit: boolean;
  /** Check GitHub Releases for a new version and download it in the background. */
  readonly autoUpdate: boolean;
}

const DEFAULTS: DesktopSettings = { notifications: true, stopHostOnQuit: false, autoUpdate: true };

const settingsFile = () => join(app.getPath("userData"), "settings.json");

let current: DesktopSettings = DEFAULTS;
let loaded = false;
let saving: Promise<unknown> = Promise.resolve();

export function desktopSettings(): DesktopSettings {
  return current;
}

/** Reads the file once at startup; anything unreadable means the defaults. */
export async function loadDesktopSettings(): Promise<DesktopSettings> {
  try {
    current = clean(JSON.parse(await readFile(settingsFile(), "utf8")));
  } catch {
    current = DEFAULTS;
  }
  loaded = true;
  return current;
}

export function saveDesktopSettings(patch: unknown): Promise<DesktopSettings> {
  const operation = saving.then(async () => {
    if (!loaded) await loadDesktopSettings();
    const updated = clean({ ...current, ...(typeof patch === "object" && patch ? patch : {}) });
    await writeFile(settingsFile(), `${JSON.stringify(updated, null, 2)}\n`);
    current = updated;
    return current;
  });
  saving = operation.catch(() => undefined);
  return operation;
}

function clean(raw: unknown): DesktopSettings {
  const value = raw as Partial<DesktopSettings> | null;
  return {
    notifications:
      typeof value?.notifications === "boolean" ? value.notifications : DEFAULTS.notifications,
    stopHostOnQuit:
      typeof value?.stopHostOnQuit === "boolean" ? value.stopHostOnQuit : DEFAULTS.stopHostOnQuit,
    autoUpdate: typeof value?.autoUpdate === "boolean" ? value.autoUpdate : DEFAULTS.autoUpdate,
  };
}
