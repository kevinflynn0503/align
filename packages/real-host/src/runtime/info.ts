import type { RuntimeInfo } from "@align/contracts";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { entryFor, overrideVariable } from "./catalog.js";
import { setEnvFor } from "./env-overrides.js";
import type { RuntimeRegistry } from "./index.js";
import type { RuntimeHealth } from "./types.js";

/*
 * What the settings page "运行时" shows: every runtime of the catalog with
 * what the agent runtime last reported about its CLI (found or not, version,
 * models). Asking happens only on request and the answer lives in memory;
 * the daemon itself keeps the CLI list current.
 *
 * The two things a person can set here — the CLI's binary and its environment
 * variables — are kept in `<stateDir>/runtimes.json`, keyed by catalog key.
 * The binary becomes `ALIGN_<KEY>_BIN`, which the daemon is started with as
 * `ALIGN_RUNTIME_<KEY>_PATH`; the variables go with every task of that CLI.
 */

/** A probe that has not answered in this long is reported as `error`, not awaited. */
export const PROBE_TIMEOUT_MS = 35_000;

const FILE = "runtimes.json";

interface Entry extends Omit<RuntimeHealth, "kind" | "key"> {
  readonly probedAt: string;
}

interface ProviderSettings {
  readonly override?: string | null;
  readonly env?: Readonly<Record<string, string>> | null;
}

export interface RuntimeInfoOptions {
  readonly timeoutMs?: number;
  readonly now?: () => string;
}

export class RuntimeInfoStore {
  readonly #entries = new Map<string, Entry>();
  #providers = new Map<string, ProviderSettings>();
  #loaded: Promise<void> | null = null;
  #writes: Promise<void> = Promise.resolve();

  constructor(
    private readonly registry: RuntimeRegistry,
    private readonly stateDir: string,
    private readonly options: RuntimeInfoOptions = {},
  ) {
    registry.bindConfiguration(() => this.#load());
  }

  /** Every runtime id of the registry, with what is known about it. Asks nothing. */
  async list(): Promise<readonly RuntimeInfo[]> {
    await this.#load();
    return this.registry.ids.map((id) => this.#info(id));
  }

  /** Asks the daemon about each runtime; one that does not answer becomes an `error` row. */
  async probe(ids?: readonly string[]): Promise<readonly RuntimeInfo[]> {
    await this.#load();
    const wanted = ids?.length
      ? [...new Set(ids)].filter((id) => this.registry.ids.includes(id))
      : this.registry.ids;
    const settled = await Promise.allSettled(
      wanted.map((id) =>
        withTimeout(this.registry.byId(id).probe(), this.options.timeoutMs ?? PROBE_TIMEOUT_MS),
      ),
    );
    const probedAt = this.options.now?.() ?? new Date().toISOString();
    wanted.forEach((id, index) => {
      const result = settled[index]!;
      const {
        kind: _kind,
        key: _key,
        ...health
      } = result.status === "fulfilled"
        ? result.value
        : { kind: "sidecar", key: "", status: "error" as const, message: errorText(result.reason) };
      this.#entries.set(id, { ...health, probedAt });
    });
    return wanted.map((id) => this.#info(id));
  }

  /** Sets (or clears) the CLI's binary; the daemon restarts to pick it up. */
  async setBinary(id: string, path: string | null): Promise<void> {
    await this.#set(id, { override: path?.trim() || null });
    await this.registry.driver.restart();
  }

  /** Replaces (or, with `null` / `{}`, clears) the variables every task of this CLI gets. */
  async setEnv(id: string, env: Readonly<Record<string, string>> | null): Promise<void> {
    const clean = Object.fromEntries(
      Object.entries(env ?? {}).filter(([name, value]) => name.trim() && typeof value === "string"),
    );
    await this.#set(id, { env: Object.keys(clean).length ? clean : null });
  }

  async #set(id: string, patch: ProviderSettings): Promise<void> {
    await this.#load();
    if (!this.registry.ids.includes(id)) throw new Error(`unknown runtime ${id}`);
    const key = this.registry.byId(id).key;
    const next = this.#writes.then(async () => {
      const providers = new Map(this.#providers).set(key, {
        ...this.#providers.get(key),
        ...patch,
      });
      // A failed write leaves both the live configuration and the file unchanged.
      await this.#save(providers);
      this.#providers = providers;
      apply(key, providers.get(key)!);
    });
    this.#writes = next.catch(() => {});
    return next;
  }

  #info(id: string): RuntimeInfo {
    const runtime = this.registry.byId(id);
    const entry = this.#entries.get(id);
    const settings = this.#providers.get(runtime.key);
    return {
      id,
      key: runtime.key,
      name: entryFor(runtime.key).name,
      kind: runtime.kind,
      supportsImages: runtime.supportsImages === true,
      status: entry?.status ?? "unprobed",
      ...(entry?.version ? { version: entry.version } : {}),
      ...(entry?.message ? { message: entry.message } : {}),
      models: entry?.models ?? [],
      ...(entry?.modelCatalog?.length ? { modelCatalog: entry.modelCatalog } : {}),
      efforts: entry?.efforts ?? [],
      ...(entry?.probedAt ? { probedAt: entry.probedAt } : {}),
      ...(settings?.override ? { binaryOverride: settings.override } : {}),
      ...(settings?.env ? { env: settings.env } : {}),
    };
  }

  #load(): Promise<void> {
    this.#loaded ??= (async () => {
      let raw: string;
      try {
        raw = await readFile(join(this.stateDir, FILE), "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
        throw error;
      }
      const parsed = JSON.parse(raw) as { providers?: unknown };
      if (!record(parsed) || !record(parsed.providers))
        throw new Error(`Invalid runtime settings in ${join(this.stateDir, FILE)}`);
      for (const [key, settings] of Object.entries(parsed.providers)) {
        if (!record(settings)) continue;
        const clean: ProviderSettings = {
          ...(typeof settings.override === "string" ? { override: settings.override } : {}),
          ...(record(settings.env) ? { env: settings.env as Record<string, string> } : {}),
        };
        this.#providers.set(key, clean);
        apply(key, clean);
      }
    })();
    return this.#loaded;
  }

  async #save(providers: ReadonlyMap<string, ProviderSettings>): Promise<void> {
    await mkdir(this.stateDir, { recursive: true });
    const temporary = join(this.stateDir, `${FILE}.${randomUUID()}.tmp`);
    try {
      await writeFile(
        temporary,
        JSON.stringify({ providers: Object.fromEntries(providers) }, null, 2),
        { mode: 0o600 },
      );
      await rename(temporary, join(this.stateDir, FILE));
    } finally {
      await rm(temporary, { force: true });
    }
  }
}

function apply(key: string, settings: ProviderSettings): void {
  if ("override" in settings) {
    const variable = overrideVariable(key);
    if (settings.override) process.env[variable] = settings.override;
    else delete process.env[variable];
  }
  if ("env" in settings) setEnvFor(key, settings.env ?? null);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`probe timed out after ${ms}ms`)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}
