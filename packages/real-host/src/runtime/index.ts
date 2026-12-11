import type { Agent } from "@align/contracts";
import { runtimeIdOf } from "@align/contracts";

import { CATALOG } from "./catalog.js";
import { envFor } from "./env-overrides.js";
import type { AgentRuntime, RuntimeDriver } from "./types.js";

export type { AgentRuntime, AgentSession, SessionOptions } from "./types.js";

/** Runtime id as written in an Agent file: `claude`, `codex`, `acp:<key>`, `oneshot:<key>`. */
export type RuntimeId = string;

/** The Agent's explicit runtime, else the one its provider implies; an unknown id is an error. */
export function runtimeIdFor(agent: Pick<Agent, "provider" | "runtime">): RuntimeId {
  const id = runtimeIdOf(agent).trim();
  if (!CATALOG.some((entry) => entry.runtimeId === id)) throw new Error(`unknown runtime ${id}`);
  return id;
}

/**
 * The Host's runtimes, one per catalog entry, all run by the driver — the one
 * Multica daemon the Host owns (kernel-audit.md §7).
 */
export class RuntimeRegistry {
  readonly driver: RuntimeDriver;
  #configuration: (() => Promise<void>) | undefined;
  readonly #live = new Map<RuntimeId, AgentRuntime>();

  constructor(driver: RuntimeDriver) {
    this.driver = driver;
  }

  bindConfiguration(loader: () => Promise<void>): void {
    this.#configuration = loader;
  }

  /** Host environment plus the user's settings for this CLI; settings load first. */
  async executionEnvironmentFor(
    agent: Pick<Agent, "provider" | "runtime">,
  ): Promise<Readonly<Record<string, string | undefined>>> {
    await this.#configuration?.();
    return { ...process.env, ...envFor(this.runtimeFor(agent).key) };
  }

  runtimeFor(agent: Pick<Agent, "provider" | "runtime">): AgentRuntime {
    return this.byId(runtimeIdFor(agent));
  }

  byId(id: RuntimeId): AgentRuntime {
    id = id.trim();
    const existing = this.#live.get(id);
    if (existing) return existing;
    const entry = CATALOG.find((item) => item.runtimeId === id);
    if (!entry) throw new Error(`unknown runtime ${id}`);
    const driver = this.driver.runtime(entry);
    const runtime: AgentRuntime = {
      ...driver,
      probe: async () => {
        await this.#configuration?.();
        return driver.probe();
      },
      openSession: async (options) => {
        await this.#configuration?.();
        return driver.openSession({
          ...options,
          // The user's settings for this CLI (a proxy, a guard flag) go with every task.
          env: { ...envFor(entry.key), ...options.env },
        });
      },
    };
    this.#live.set(id, runtime);
    return runtime;
  }

  /** Every runtime id in the catalog, for the settings page. */
  get ids(): readonly RuntimeId[] {
    return CATALOG.map((entry) => entry.runtimeId);
  }
}
