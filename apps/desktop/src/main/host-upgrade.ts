import type { HostServiceReceipt, HostServiceStatus } from "@align/contracts";
import { decideVersionAction } from "@align/real-host";

/** The background service still runs an older version because Runs were live at launch. */
export interface PendingHost {
  readonly version: string;
  readonly liveRuns: number;
}

/*
 * At launch an older Host with live Runs is kept (`alignVersion` defers). This keeps looking
 * while the app runs and replaces it through the normal restart control once no Run is live.
 * Missing or failed diagnostics never lead to a restart.
 */
export class HostUpgradeWatcher {
  #timer: ReturnType<typeof setTimeout> | null = null;
  #pending: PendingHost | null = null;

  constructor(
    private readonly deps: {
      appVersion: string;
      status(): Promise<HostServiceStatus>;
      restart(): Promise<HostServiceReceipt>;
      reconnect(): Promise<void>;
      publish(pending: PendingHost | null): void;
      everyMs: number;
    },
  ) {}

  get pending(): PendingHost | null {
    return this.#pending;
  }

  /** One look now; keeps looking only while the Host is deferred or unreadable. */
  async tick(): Promise<void> {
    this.#timer = null;
    const status = await this.deps.status().catch(() => null);
    if (!status || status.mode !== "standalone") return this.#set(null);
    if (!status.pid) return this.#set(null);
    if (status.error || status.liveRuns === null || !status.version) return this.#again();
    const action = decideVersionAction(this.deps.appVersion, status.version, status.liveRuns);
    if (action === "ok" || action === "not_running") return this.#set(null);
    if (action === "defer") {
      this.#set({ version: status.version, liveRuns: status.liveRuns });
      return this.#again();
    }
    const receipt = await this.deps.restart().catch(() => null);
    if (!receipt?.accepted) return this.#again();
    await this.deps.reconnect().catch(() => undefined);
    this.#set(null);
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #again(): void {
    this.stop();
    this.#timer = setTimeout(() => void this.tick(), this.deps.everyMs);
    this.#timer.unref?.();
  }

  #set(pending: PendingHost | null): void {
    const same =
      pending?.version === this.#pending?.version && pending?.liveRuns === this.#pending?.liveRuns;
    this.#pending = pending;
    if (!same) this.deps.publish(pending);
  }
}
