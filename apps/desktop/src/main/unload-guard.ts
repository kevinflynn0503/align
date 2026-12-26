/** What a window refusing to unload was about to do. */
export type LeaveKind = "update" | "quit" | "close";

/**
 * A quit or update restart counts for the refusals it causes, not for later ones. An update
 * restart can wait for macOS to take the download first, hence minutes, not seconds.
 */
const APP_INTENT_MS = 5 * 60_000;
/** After "leave", refusals are ignored only while the confirmed quit or restart runs. */
const LEAVE_MS = 30_000;

/*
 * A page with unsaved content cancels `beforeunload`, which silently stops a close, a quit or an
 * update restart. Electron reports that as `will-prevent-unload`; whether to ignore the page has
 * to be decided synchronously, so the first refusal always stands, the person is asked, and a
 * "leave" repeats the original action with the refusals it causes ignored.
 *
 * Each action is remembered only for the refusals it causes: a window's close until that window
 * closes or the person stays, a quit or update restart for a minute or until it fails. A refusal
 * nothing explains (a reload, a navigation) stands without a question, as it did before.
 */
export class UnloadGuard {
  #app: { kind: "update" | "quit"; at: number } | null = null;
  readonly #closing = new Set<number>();
  #leaveUntil = 0;
  readonly #leave = new Set<number>();
  #asking = false;

  constructor(
    private readonly deps: {
      ask(contentsId: number, kind: LeaveKind): Promise<boolean>;
      /** Starts the action again; false when it can no longer start (the update is gone). */
      repeat(kind: LeaveKind, contentsId: number): boolean;
      now?: () => number;
    },
  ) {}

  #now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** Called when a window's close, a quit or an update restart begins; an update outranks a quit. */
  intend(kind: LeaveKind, contentsId?: number): void {
    if (kind === "close") {
      if (contentsId !== undefined) this.#closing.add(contentsId);
      return;
    }
    if (kind === "quit" && this.#current() === "update") return;
    this.#app = { kind, at: this.#now() };
  }

  /** The quit or update restart ended without leaving (the update failed). */
  cancel(): void {
    this.#app = null;
    this.#leaveUntil = 0;
  }

  /** True when the page's refusal should be ignored (`event.preventDefault()`). */
  refused(contentsId: number): boolean {
    if (this.#now() < this.#leaveUntil || this.#leave.has(contentsId)) return true;
    const kind = this.#current() ?? (this.#closing.has(contentsId) ? "close" : null);
    if (!kind || this.#asking) return false;
    this.#asking = true;
    const forget = () => {
      if (kind === "close") this.#closing.delete(contentsId);
      else this.#app = null;
    };
    void this.deps.ask(contentsId, kind).then(
      (leave) => {
        this.#asking = false;
        if (!leave) return forget();
        if (kind === "close") this.#leave.add(contentsId);
        else this.#leaveUntil = this.#now() + LEAVE_MS;
        if (this.deps.repeat(kind, contentsId)) return;
        this.#leave.delete(contentsId);
        this.#leaveUntil = 0;
        forget();
      },
      () => {
        this.#asking = false;
        forget();
      },
    );
    return false;
  }

  closed(contentsId: number): void {
    this.#leave.delete(contentsId);
    this.#closing.delete(contentsId);
  }

  #current(): "update" | "quit" | null {
    if (this.#app && this.#now() - this.#app.at < APP_INTENT_MS) return this.#app.kind;
    this.#app = null;
    return null;
  }
}
