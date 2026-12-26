import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";

import { UpdateController, type UpdateState } from "./update-controller.js";

function setup(auto: boolean) {
  const events = new EventEmitter();
  const updater = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    checkForUpdates: vi.fn(async () => {
      events.emit("update-available", { version: "0.2.0" });
      if (updater.autoDownload) events.emit("update-downloaded", { version: "0.2.0" });
    }),
    downloadUpdate: vi.fn(async () => events.emit("update-downloaded", { version: "0.2.0" })),
    quitAndInstall: vi.fn(),
    on: (event: string, listener: (...args: never[]) => void) =>
      events.on(event, listener as (...args: unknown[]) => void),
  };
  const states: UpdateState[] = [];
  const controller = new UpdateController(updater, {
    auto: () => auto,
    publish: (state) => states.push(state),
    unavailable: () => null,
  });
  return { updater, controller, states, events };
}

it("with automatic updates off, a check only reports the version and nothing installs on quit", async () => {
  const { updater, controller } = setup(false);
  expect(updater.autoInstallOnAppQuit).toBe(false);
  expect(await controller.check()).toEqual({ kind: "available", version: "0.2.0" });
  expect(updater.downloadUpdate).not.toHaveBeenCalled();
  expect((await controller.download()).kind).toBe("ready");
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
  controller.install();
  expect(updater.quitAndInstall).toHaveBeenCalledOnce();
});

it("with automatic updates on, a check downloads at once and turning it off applies immediately", async () => {
  const { updater, controller } = setup(true);
  expect(updater.autoInstallOnAppQuit).toBe(true);
  expect((await controller.check()).kind).toBe("ready");
  controller.applyAuto(false);
  expect([updater.autoDownload, updater.autoInstallOnAppQuit]).toEqual([false, false]);
});

it("maps the read-only volume error to a blocked state and stops checking", async () => {
  const { updater, controller, events } = setup(true);
  events.emit("error", new Error("Cannot update while running on a read-only volume."));
  expect(controller.state).toEqual({ kind: "blocked", reason: "applications" });
  expect((await controller.check()).kind).toBe("blocked");
  expect(updater.checkForUpdates).not.toHaveBeenCalled();
});
