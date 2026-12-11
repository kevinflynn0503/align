/**
 * Two-level concurrency queue:
 * 1. Repo-level concurrency (`maxParallelRuns`)
 * 2. Per-Agent-Profile concurrency (`Agent.maxConcurrent`, default 1)
 *
 * A Run is admitted immediately only when BOTH `totalActive < repoLimit` and
 * `activeFor(profile.id) < profile.limit`. Otherwise it parks in FIFO order
 * and the first eligible waiting Run starts whenever any active Run releases.
 */

export interface QueueProfile {
  readonly id: string;
  readonly limit: number;
}

interface Waiting {
  readonly runId: string;
  readonly start: () => void;
  readonly profile?: QueueProfile;
}

export class RunQueue {
  readonly #active = new Set<string>();
  readonly #activeProfile = new Map<string, string>();
  readonly #profileCount = new Map<string, number>();
  #waiting: Waiting[] = [];

  constructor(private readonly limit: () => number) {}

  #canAdmit(profile?: QueueProfile): boolean {
    if (this.#active.size >= this.limit()) return false;
    if (!profile) return true;
    return (this.#profileCount.get(profile.id) ?? 0) < Math.max(1, profile.limit);
  }

  #activate(runId: string, profile?: QueueProfile): void {
    this.#active.add(runId);
    if (profile) {
      this.#activeProfile.set(runId, profile.id);
      this.#profileCount.set(profile.id, (this.#profileCount.get(profile.id) ?? 0) + 1);
    }
  }

  /**
   * Starts `start` now when both repo and profile slots are free and returns 0;
   * otherwise parks it and returns how many Runs are ahead of it.
   */
  admit(runId: string, start: () => void, profile?: QueueProfile): number {
    if (this.#canAdmit(profile)) {
      this.#activate(runId, profile);
      start();
      return 0;
    }
    this.#waiting.push({ runId, start, ...(profile ? { profile } : {}) });
    return Math.max(1, this.#active.size + this.#waiting.length - 1);
  }

  /** Drops a Run that has not started; `true` when it was waiting. */
  remove(runId: string): boolean {
    const before = this.#waiting.length;
    this.#waiting = this.#waiting.filter((w) => w.runId !== runId);
    return this.#waiting.length !== before;
  }

  /** A Run ended: free its repo + profile slot and start whoever is eligible next in FIFO order. */
  release(runId: string): void {
    if (this.#active.delete(runId)) {
      const profileId = this.#activeProfile.get(runId);
      if (profileId !== undefined) {
        this.#activeProfile.delete(runId);
        const remaining = (this.#profileCount.get(profileId) ?? 1) - 1;
        if (remaining > 0) this.#profileCount.set(profileId, remaining);
        else this.#profileCount.delete(profileId);
      }
    }
    this.remove(runId);
    while (this.#active.size < this.limit() && this.#waiting.length > 0) {
      const index = this.#waiting.findIndex((w) => this.#canAdmit(w.profile));
      if (index < 0) break;
      const [next] = this.#waiting.splice(index, 1);
      if (!next) break;
      this.#activate(next.runId, next.profile);
      next.start();
    }
  }

  isWaiting(runId: string): boolean {
    return this.#waiting.some((w) => w.runId === runId);
  }

  clear(): void {
    this.#active.clear();
    this.#activeProfile.clear();
    this.#profileCount.clear();
    this.#waiting = [];
  }
}
