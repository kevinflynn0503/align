import type { FrontDeskConfig, SuggestedRepository } from "@align/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import type { Runtime } from "../data/model.js";
import { useHost } from "../host/context.js";
import { rel } from "../host/vm.js";
import { effortsForModel, modelCatalogForRuntime } from "../screens/agents/model-options.js";

/*
 * The person's front-desk agent: the CLI, model and effort a new project's coordinator starts
 * with, chosen once for the person and not written into any repository (onboarding.md §2.1).
 */

/** Stronger CLIs first; the first one that is installed and logged in is recommended. */
export const FRONT_DESK_PREFERENCE = [
  "claude",
  "codex",
  "antigravity",
  "dsh",
  "acp:opencode",
  "acp:cursor",
  "acp:copilot",
  "acp:kimi",
  "acp:hermes",
  "acp:kiro",
] as const;

const frontDeskKey = ["front-desk"] as const;
const suggestionKey = ["suggested-repositories"] as const;

/** The CLIs that can lead: interactive ones that are installed and logged in. */
export function usableRuntimes(runtimes: readonly Runtime[]): Runtime[] {
  return runtimes.filter((runtime) => runtime.kind !== "oneshot" && runtime.status === "ready");
}

/** The newest model (catalogs list newest first) at the CLI's own default effort. */
export function frontDeskDefaults(runtime: Runtime, model?: string): FrontDeskConfig {
  const chosen = model ?? runtime.models[0] ?? modelCatalogForRuntime(runtime)[0]?.id ?? "";
  const known = runtime.modelCatalog?.find((entry) => entry.id === chosen);
  const levels = effortsForModel(runtime, chosen);
  const effort = known?.defaultEffort ?? (levels.includes("medium") ? "medium" : (levels[0] ?? ""));
  return { runtime: runtime.id, model: chosen, effort };
}

/** Usable CLIs in recommendation order: the preference list first, the rest as listed. */
export function rankedRuntimes(runtimes: readonly Runtime[]): Runtime[] {
  const rank = (id: string) => {
    const at = (FRONT_DESK_PREFERENCE as readonly string[]).indexOf(id);
    return at < 0 ? FRONT_DESK_PREFERENCE.length : at;
  };
  return usableRuntimes(runtimes)
    .map((runtime, order) => ({ runtime, order }))
    .sort((a, b) => rank(a.runtime.id) - rank(b.runtime.id) || a.order - b.order)
    .map((entry) => entry.runtime);
}

export function recommendFrontDesk(runtimes: readonly Runtime[]): FrontDeskConfig | null {
  const first = rankedRuntimes(runtimes)[0];
  return first ? frontDeskDefaults(first) : null;
}

/**
 * The saved front desk. `supported` is false for a Host that has no such record; the coordinator
 * is then created from the recommendation alone and nothing is asked.
 */
export function useFrontDesk() {
  const host = useHost();
  const client = useQueryClient();
  const supported = host.frontDesk !== undefined;
  const query = useQuery({
    queryKey: frontDeskKey,
    enabled: supported,
    staleTime: Infinity,
    queryFn: async () => (await host.frontDesk?.()) ?? null,
  });
  const save = useCallback(
    async (config: FrontDeskConfig) => {
      const saved = host.saveFrontDesk ? await host.saveFrontDesk(config) : config;
      client.setQueryData(frontDeskKey, saved);
      // the front desk's own conversation and Agent follow the new choice
      await client.invalidateQueries({ queryKey: ["desk"] });
      return saved;
    },
    [client, host],
  );
  return {
    supported,
    loading: supported && query.isPending,
    config: supported ? (query.data ?? null) : null,
    save,
  };
}

export interface SuggestedRepo extends SuggestedRepository {
  /** When a CLI last worked there, as people say it. */
  readonly used: string;
}

/** Repositories the person used with a CLI before; empty where the Host reads no history. */
export function useSuggestedRepositories(limit = 5): readonly SuggestedRepo[] {
  const host = useHost();
  const query = useQuery({
    queryKey: [...suggestionKey, limit],
    enabled: host.suggestedRepositories !== undefined,
    staleTime: 60_000,
    queryFn: async () =>
      ((await host.suggestedRepositories?.(limit)) ?? []).map((repo) => ({
        ...repo,
        used: rel(repo.lastUsedAt),
      })),
  });
  return query.data ?? [];
}
