import type { Agent, ProviderId } from "./objects.js";

/*
 * The runtime contract as the UI sees it (docs/product/32 §5.3, §6.1). An
 * Agent names a `runtime`; `provider` survives for compatibility and the two
 * are kept consistent by these mappings, which are the migration table of
 * §6.1 written once for every Host and for the renderer.
 */

const RUNTIME_FOR_PROVIDER: Readonly<Record<ProviderId, string>> = {
  "claude-code": "claude",
  codex: "codex",
  opencode: "acp:opencode",
};

/** The runtime an Agent runs on: its own `runtime`, else derived from `provider` (32 §6.1). */
export function runtimeIdOf(
  agent: Pick<Agent, "provider"> & { readonly runtime?: string },
): string {
  return agent.runtime?.trim() || RUNTIME_FOR_PROVIDER[agent.provider];
}

/**
 * The compatibility `provider` for a runtime id. Native runtimes map to their
 * provider; every `acp:*` / `oneshot:*` runtime is written as `opencode`,
 * which only says "not one of the two native ones" — `runtime` is the truth.
 */
export function providerForRuntime(runtime: string): ProviderId {
  const id = runtime.trim();
  if (id === "claude" || id === "oneshot:claude-code" || id === "oneshot:claude")
    return "claude-code";
  if (id === "codex" || id === "oneshot:codex") return "codex";
  return "opencode";
}
