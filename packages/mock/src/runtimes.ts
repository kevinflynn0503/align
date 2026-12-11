import type { RuntimeInfo } from "@align/contracts";

/*
 * The four runtimes a development machine might have (32 §5.3): the two native
 * CLIs and OpenCode installed and logged in, Cursor not installed. A probe in
 * the mock only re-stamps the time — except that a Cursor with a user-supplied
 * binary path comes up ready, so the settings page can show the whole loop.
 */

const CODEX_SERVICE_TIERS = [
  { id: "standard", name: "Standard" },
  { id: "fast", name: "Fast", description: "Priority speed" },
] as const;

const RUNTIME_ALIASES: Readonly<Record<string, string>> = {
  "oneshot:claude": "claude",
  "oneshot:claude-code": "claude",
  "oneshot:codex": "codex",
  agy: "antigravity",
  "deepseek-harness": "dsh",
  "oneshot:opencode": "acp:opencode",
  "oneshot:cursor": "acp:cursor",
};

/** Resolve legacy or shorthand runtime aliases to their canonical id unless explicitly registered. */
export function canonicalRuntimeId(
  id: string,
  registered?: ReadonlyMap<string, RuntimeInfo>,
): string {
  const trimmed = id.trim();
  if (!trimmed) return "";
  if (registered?.has(trimmed)) return trimmed;
  return RUNTIME_ALIASES[trimmed] ?? trimmed;
}

const PROBED_AT = "2026-09-05T08:00:00.000Z";

export function seedRuntimes(): RuntimeInfo[] {
  return [
    {
      id: "claude",
      key: "claude",
      name: "Claude Code",
      kind: "sidecar",
      supportsImages: true,
      status: "ready",
      binary: "/usr/local/bin/claude",
      version: "2.1.220",
      models: ["claude-opus-4.5", "claude-sonnet-4.5", "claude-haiku-4.5"],
      modelCatalog: [
        {
          id: "claude-opus-4.5",
          label: "claude-opus-4.5",
          provider: "anthropic",
          efforts: ["low", "medium", "high", "xhigh", "max"],
          defaultEffort: "high",
        },
        {
          id: "claude-sonnet-4.5",
          label: "claude-sonnet-4.5",
          provider: "anthropic",
          default: true,
          efforts: ["low", "medium", "high", "xhigh", "max"],
          defaultEffort: "medium",
        },
        {
          id: "claude-haiku-4.5",
          label: "claude-haiku-4.5",
          provider: "anthropic",
          efforts: ["low", "medium", "high"],
          defaultEffort: "low",
        },
      ],
      unavailableModels: [
        {
          id: "claude-opus-5",
          label: "claude-opus-5",
          reason: "Requires Claude Code >= 2.2.0",
        },
      ],
      efforts: ["low", "medium", "high", "xhigh", "max"],
      probedAt: PROBED_AT,
    },
    {
      id: "codex",
      key: "codex",
      name: "Codex",
      kind: "sidecar",
      supportsImages: true,
      status: "ready",
      binary: "/Users/me/.volta/bin/codex",
      version: "0.153.1",
      models: ["gpt-5.5", "gpt-5.5-codex", "gpt-6-astra"],
      modelCatalog: [
        {
          id: "gpt-5.5",
          label: "GPT-5.5",
          provider: "openai",
          default: true,
          efforts: ["minimal", "low", "medium", "high", "xhigh"],
          defaultEffort: "medium",
          serviceTiers: CODEX_SERVICE_TIERS,
        },
        {
          id: "gpt-5.5-codex",
          label: "GPT-5.5 Codex",
          provider: "openai",
          efforts: ["low", "medium", "high", "xhigh"],
          defaultEffort: "high",
          serviceTiers: CODEX_SERVICE_TIERS,
        },
        {
          id: "gpt-6-astra",
          label: "GPT-6 Astra",
          provider: "openai",
          efforts: ["medium", "high", "xhigh"],
          defaultEffort: "high",
        },
      ],
      unavailableModels: [
        {
          id: "gpt-6-ultra",
          label: "GPT-6 Ultra",
          reason: "Requires Codex CLI >= 0.160.0",
        },
      ],
      efforts: ["minimal", "low", "medium", "high", "xhigh"],
      probedAt: PROBED_AT,
    },
    {
      id: "antigravity",
      key: "antigravity",
      name: "Antigravity",
      kind: "sidecar",
      supportsImages: true,
      status: "ready",
      binary: "/usr/local/bin/agy",
      version: "1.2.0",
      models: ["gemini-4-pro", "gemini-4-flash"],
      modelCatalog: [
        {
          id: "gemini-4-pro",
          label: "Gemini 4 Pro",
          provider: "google",
          default: true,
          efforts: ["low", "medium", "high"],
          defaultEffort: "medium",
        },
        {
          id: "gemini-4-flash",
          label: "Gemini 4 Flash",
          provider: "google",
          efforts: ["low", "medium"],
          defaultEffort: "low",
        },
      ],
      unavailableModels: [
        {
          id: "gemini-4-ultra",
          label: "Gemini 4 Ultra",
          reason: "Requires Antigravity CLI >= 1.3.0",
        },
      ],
      efforts: ["low", "medium", "high"],
      probedAt: PROBED_AT,
    },
    {
      id: "acp:opencode",
      key: "opencode",
      name: "OpenCode",
      kind: "acp",
      status: "ready",
      binary: "/opt/homebrew/bin/opencode",
      version: "1.4.11",
      models: ["anthropic/claude-sonnet-4.5", "openai/gpt-5.5", "moonshot/kimi-k2"],
      modelCatalog: [
        {
          id: "anthropic/claude-sonnet-4.5",
          label: "Claude Sonnet 4.5",
          provider: "anthropic",
          default: true,
          efforts: ["low", "medium", "high"],
          defaultEffort: "medium",
        },
        {
          id: "openai/gpt-5.5",
          label: "GPT-5.5",
          provider: "openai",
          efforts: ["low", "medium", "high"],
          defaultEffort: "medium",
        },
        {
          id: "moonshot/kimi-k2",
          label: "Kimi K2",
          provider: "moonshot",
          efforts: ["low", "medium", "high"],
        },
      ],
      efforts: ["low", "medium", "high"],
      probedAt: PROBED_AT,
    },
    {
      id: "acp:cursor",
      key: "cursor",
      name: "Cursor",
      kind: "acp",
      status: "missing",
      message: "Cursor did not answer --version (tried cursor-agent, agent)",
      models: [],
      efforts: [],
      probedAt: PROBED_AT,
    },
    {
      id: "acp:kiro",
      key: "kiro",
      name: "Kiro CLI",
      kind: "sidecar",
      status: "missing",
      message: "Kiro CLI did not answer --version (tried kiro-cli)",
      models: [],
      efforts: [],
      probedAt: PROBED_AT,
    },
  ];
}

/** What a probe finds in the mock: the same, freshly stamped; Cursor is ready once a binary was named. */
export function probedRuntime(info: RuntimeInfo, now: string): RuntimeInfo {
  if (info.id === "acp:cursor" && info.binaryOverride) {
    return {
      ...info,
      status: "ready",
      binary: info.binaryOverride,
      version: "2026.9.4",
      models: ["auto", "composer-2", "gpt-5.5"],
      efforts: [],
      probedAt: now,
    };
  }
  return { ...info, probedAt: now };
}

/** The user's own path, applied or cleared; the status is only decided by the next probe. */
export function withBinaryOverride(info: RuntimeInfo, path: string | null): RuntimeInfo {
  const { binaryOverride: _dropped, ...rest } = info;
  const trimmed = path?.trim() ?? "";
  return trimmed ? { ...rest, binaryOverride: trimmed } : rest;
}

/** The user's variables for this CLI, replaced whole or cleared; blank names are dropped. */
export function withEnvOverride(
  info: RuntimeInfo,
  env: Readonly<Record<string, string>> | null,
): RuntimeInfo {
  const { env: _dropped, ...rest } = info;
  const clean = Object.fromEntries(
    Object.entries(env ?? {}).filter(([name, value]) => name.trim() && typeof value === "string"),
  );
  return Object.keys(clean).length ? { ...rest, env: clean } : rest;
}
