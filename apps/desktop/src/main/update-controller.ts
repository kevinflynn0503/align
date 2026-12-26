/** Where an in-app update stands; mirrored by `UpdateState` in packages/ui/src/lib/desktop.ts. */
export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest"; checkedAt: string }
  | { kind: "available"; version: string }
  | { kind: "downloading"; version: string; percent: number }
  | { kind: "ready"; version: string; notes: string }
  | { kind: "error"; message: string }
  | { kind: "blocked"; reason: "applications" }
  | { kind: "unavailable"; reason: string };

/** The part of electron-updater's `autoUpdater` this uses. */
export interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(): void;
  on(event: string, listener: (...args: never[]) => void): unknown;
}

const READ_ONLY = /read-only volume/i;

const notesText = (notes: unknown): string =>
  typeof notes === "string"
    ? notes.replace(/<[^>]+>/g, "").trim()
    : Array.isArray(notes)
      ? notes.map((n: { note?: string }) => n.note ?? "").join("\n")
      : "";

/*
 * With 自动更新 on, a found version downloads at once and installs on quit. With it off, a check
 * only reports the version; downloading waits for 下载 and installing for 重启以更新.
 */
export class UpdateController {
  #state: UpdateState = { kind: "idle" };
  #blocked = false;

  constructor(
    private readonly updater: Updater,
    private readonly deps: {
      auto(): boolean;
      publish(state: UpdateState): void;
      unavailable(): string | null;
    },
  ) {
    this.applyAuto(deps.auto());
    const on = (event: string, listener: (...args: never[]) => void) => updater.on(event, listener);
    on("checking-for-update", () => this.#publish({ kind: "checking" }));
    on("update-not-available", () =>
      this.#publish({ kind: "latest", checkedAt: new Date().toISOString() }),
    );
    on("update-available", (info: { version: string }) =>
      this.#publish(
        updater.autoDownload
          ? { kind: "downloading", version: info.version, percent: 0 }
          : { kind: "available", version: info.version },
      ),
    );
    on("download-progress", (progress: { percent: number }) => {
      if (this.#state.kind === "downloading")
        this.#publish({ ...this.#state, percent: Math.round(progress.percent) });
    });
    on("update-downloaded", (info: { version: string; releaseNotes?: unknown }) =>
      this.#publish({ kind: "ready", version: info.version, notes: notesText(info.releaseNotes) }),
    );
    on("error", (error: Error) => this.#fail(error));
    const reason = deps.unavailable();
    if (reason) this.#state = { kind: "unavailable", reason };
  }

  get state(): UpdateState {
    return this.#state;
  }

  applyAuto(on: boolean): void {
    this.updater.autoDownload = on;
    this.updater.autoInstallOnAppQuit = on;
  }

  /** The app runs from a place Squirrel cannot replace (a disk image, App Translocation). */
  block(): void {
    this.#blocked = true;
    this.#publish({ kind: "blocked", reason: "applications" });
  }

  async check(): Promise<UpdateState> {
    const reason = this.deps.unavailable();
    if (reason) this.#publish({ kind: "unavailable", reason });
    else if (this.#blocked) this.#publish({ kind: "blocked", reason: "applications" });
    else if (!["checking", "downloading", "ready"].includes(this.#state.kind))
      await this.updater.checkForUpdates().catch((error: unknown) => this.#fail(error));
    return this.#state;
  }

  async download(): Promise<UpdateState> {
    if (this.#state.kind !== "available") return this.#state;
    this.#publish({ kind: "downloading", version: this.#state.version, percent: 0 });
    await this.updater.downloadUpdate().catch((error: unknown) => this.#fail(error));
    return this.#state;
  }

  install(): void {
    if (this.#state.kind === "ready") this.updater.quitAndInstall();
  }

  #fail(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    if (READ_ONLY.test(message)) return this.block();
    this.#publish({ kind: "error", message });
  }

  #publish(next: UpdateState): void {
    this.#state = next;
    this.deps.publish(next);
  }
}
