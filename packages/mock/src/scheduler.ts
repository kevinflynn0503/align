/**
 * Time source for the scripted agents. `tickMs > 0` uses real timers so the
 * dev server feels alive; `tickMs === 0` runs each step on the microtask
 * queue so tests can `await host.settle()` and assert.
 *
 * `hold()` freezes the agents where they are: steps keep queueing but none
 * runs until `release()`. A test uses it to look at a Run while it is still
 * running, which at microtask pace would otherwise be over before React
 * painted it.
 */
export class Scheduler {
  readonly #tickMs: number;
  #pending = 0;
  #waiters: Array<() => void> = [];
  readonly #timers = new Set<ReturnType<typeof setTimeout>>();
  #held: Array<() => void> | null = null;

  constructor(tickMs: number) {
    this.#tickMs = tickMs;
  }

  after(ticks: number, fn: () => void): void {
    this.#pending += 1;
    const done = () => {
      this.#pending -= 1;
      try {
        fn();
      } finally {
        if (this.#pending === 0) {
          const waiters = this.#waiters;
          this.#waiters = [];
          for (const w of waiters) w();
        }
      }
    };
    if (this.#held) {
      this.#held.push(done);
      return;
    }
    this.#schedule(ticks, done);
  }

  #schedule(ticks: number, done: () => void): void {
    if (this.#tickMs === 0) {
      queueMicrotask(done);
      return;
    }
    const timer = setTimeout(() => {
      this.#timers.delete(timer);
      done();
    }, ticks * this.#tickMs);
    this.#timers.add(timer);
  }

  /** Freeze every scripted agent at its next step until `release()`. */
  hold(): void {
    this.#held ??= [];
  }

  /** Let the held steps run, then carry on at the normal pace. */
  release(): void {
    const held = this.#held;
    this.#held = null;
    if (!held) return;
    for (const done of held) this.#schedule(1, done);
  }

  get held(): boolean {
    return this.#held !== null;
  }

  /** Resolves once every scheduled step has run (only meaningful with tickMs 0). Releases a hold first. */
  settle(): Promise<void> {
    this.release();
    if (this.#pending === 0) return Promise.resolve();
    return new Promise((resolve) => this.#waiters.push(resolve));
  }

  dispose(): void {
    for (const t of this.#timers) clearTimeout(t);
    this.#timers.clear();
    this.#held = null;
  }
}
