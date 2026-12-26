/** What a window refusing to unload was about to do. */
export type LeaveKind = "update" | "quit" | "close";

const RANK: Record<LeaveKind, number> = { close: 0, quit: 1, update: 2 };

/*
 * A page with unsaved content cancels `beforeunload`, which silently stops a quit or an update
 * restart. Electron reports that as `will-prevent-unload`; whether to ignore the page has to be
 * decided synchronously, so the first refusal always stands, the person is asked, and a "leave"
 * repeats the original action with the refusal ignored from then on.
 */
export class UnloadGuard {
  #intent: LeaveKind | null = null;
  #leaveAll = false;
  readonly #leave = new Set<number>();
  #asking = false;

  constructor(
    private readonly deps: {
      ask(contentsId: number, kind: LeaveKind): Promise<boolean>;
      repeat(kind: LeaveKind, contentsId: number): void;
    },
  ) {}

  /** Called when a close, quit or update restart begins; the bigger action wins. */
  intend(kind: LeaveKind): void {
    if (!this.#intent || RANK[kind] > RANK[this.#intent]) this.#intent = kind;
  }

  /** True when the page's refusal should be ignored (`event.preventDefault()`). */
  refused(contentsId: number): boolean {
    if (this.#leaveAll || this.#leave.has(contentsId)) return true;
    if (this.#asking) return false;
    const kind = this.#intent ?? "close";
    this.#asking = true;
    void this.deps.ask(contentsId, kind).then(
      (leave) => {
        this.#asking = false;
        if (!leave) {
          this.#intent = null;
          return;
        }
        if (kind === "close") this.#leave.add(contentsId);
        else this.#leaveAll = true;
        this.deps.repeat(kind, contentsId);
      },
      () => {
        this.#asking = false;
        this.#intent = null;
      },
    );
    return false;
  }

  closed(contentsId: number): void {
    this.#leave.delete(contentsId);
  }
}
