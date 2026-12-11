import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
const location = vi.hoisted(() => ({ directory: "" }));
vi.mock("electron", () => ({ app: { getPath: () => location.directory } }));
import { desktopSettings, loadDesktopSettings, saveDesktopSettings } from "./main/settings.js";
beforeEach(async () => {
  location.directory = await mkdtemp(join(tmpdir(), "align-settings-"));
  await loadDesktopSettings();
});
afterEach(async () => {
  await rm(location.directory, { recursive: true, force: true });
});
test("preserves notification and Host lifecycle preferences across concurrent saves and reload", async () => {
  await writeFile(
    join(location.directory, "settings.json"),
    JSON.stringify({ notifications: false, stopHostOnQuit: true }),
  );
  await loadDesktopSettings();
  expect(desktopSettings()).toEqual({
    notifications: false,
    stopHostOnQuit: true,
    autoUpdate: true,
  });
  await Promise.all([
    saveDesktopSettings({ notifications: true }),
    saveDesktopSettings({ stopHostOnQuit: false }),
  ]);
  expect(await loadDesktopSettings()).toEqual({
    notifications: true,
    stopHostOnQuit: false,
    autoUpdate: true,
  });
  expect(JSON.parse(await readFile(join(location.directory, "settings.json"), "utf8"))).toEqual(
    desktopSettings(),
  );
});
test("rejects a failed save without advertising an unsaved preference", async () => {
  await rm(location.directory, { recursive: true });
  await expect(saveDesktopSettings({ stopHostOnQuit: true })).rejects.toThrow();
  expect(desktopSettings().stopHostOnQuit).toBe(false);
});
