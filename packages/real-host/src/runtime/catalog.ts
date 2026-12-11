import type { RuntimeKind } from "./types.js";

/*
 * The CLIs Align offers, as the Agent editor and the settings page name them.
 * Running them is Multica's daemon's business (finding the binary, its
 * version, models, launch and resume); this table only maps Align's runtime
 * ids — the ones written in Agent files — to Multica's provider ids.
 */

export interface RuntimeEntry {
  /** Runtime id as written in an Agent file: `claude`, `codex`, `acp:opencode`, `oneshot:pi`. */
  readonly runtimeId: string;
  /** Catalog key, also the key of the user's per-CLI settings (`ALIGN_<KEY>_BIN`). */
  readonly key: string;
  readonly name: string;
  readonly kind: RuntimeKind;
  /** Multica's provider id (`agent.SupportedTypes`), the `type` the daemon registers. */
  readonly provider: string;
}

const entry = (runtimeId: string, key: string, name: string, kind: RuntimeKind): RuntimeEntry => ({
  runtimeId,
  key,
  name,
  kind,
  provider: key,
});

export const CATALOG: readonly RuntimeEntry[] = [
  entry("antigravity", "antigravity", "Antigravity", "sidecar"),
  entry("claude", "claude", "Claude Code", "sidecar"),
  entry("codex", "codex", "Codex", "sidecar"),
  entry("acp:copilot", "copilot", "GitHub Copilot", "acp"),
  entry("acp:cursor", "cursor", "Cursor Agent", "acp"),
  entry("dsh", "dsh", "DeepSeek Harness", "sidecar"),
  entry("acp:hermes", "hermes", "Hermes Agent", "acp"),
  entry("acp:kimi", "kimi", "Kimi Code", "acp"),
  entry("acp:kiro", "kiro", "Kiro", "sidecar"),
  entry("acp:opencode", "opencode", "OpenCode", "acp"),
  entry("oneshot:pi", "pi", "Pi", "oneshot"),
];

/** One entry by catalog key; throws when the key is not in the catalog. */
export function entryFor(key: string): RuntimeEntry {
  const found = CATALOG.find((item) => item.key === key);
  if (!found) throw new Error(`no runtime "${key}"`);
  return found;
}

/** The catalog key behind a runtime id (`acp:opencode` → `opencode`). */
export function keyOfRuntime(runtimeId: string): string {
  const found = CATALOG.find((item) => item.runtimeId === runtimeId.trim());
  if (!found) throw new Error(`unknown runtime ${runtimeId}`);
  return found.key;
}

/** `ALIGN_<KEY>_BIN`: the user's own path for this CLI, passed to the daemon as `ALIGN_RUNTIME_<KEY>_PATH`. */
export function overrideVariable(key: string): string {
  return `ALIGN_${key.toUpperCase().replaceAll("-", "_")}_BIN`;
}
