/** Local display metadata only; never a remote URL, file path or executable payload. */
export interface AgentAvatarConfig {
  readonly kind: "initials" | "emoji";
  readonly value: string;
}

const ENV_NAME = /^[A-Z_][A-Z0-9_]{0,127}$/;
const CREDENTIAL_TARGET = /(?:^|_)(?:API_KEY|TOKEN|SECRET|PASSWORD)$/;
const EXTRA_CREDENTIAL_TARGETS = new Set(["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]);

/** Credential references cannot replace CLI startup, permissions, roots or Host capabilities. */
export function agentEnvironmentTargetAllowed(name: string): boolean {
  return (
    ENV_NAME.test(name) &&
    !name.startsWith("ALIGN_") &&
    (CREDENTIAL_TARGET.test(name) || EXTRA_CREDENTIAL_TARGETS.has(name))
  );
}

export function normalizeAgentEnvRefs(value: unknown): Readonly<Record<string, string>> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid Agent environment references");
  const entries = Object.entries(value);
  if (entries.length > 32) throw new Error("Too many Agent environment references");
  for (const [target, source] of entries) {
    if (
      !agentEnvironmentTargetAllowed(target) ||
      typeof source !== "string" ||
      !ENV_NAME.test(source) ||
      source.startsWith("ALIGN_")
    )
      throw new Error(
        "Agent environment references require supported credential names and non-reserved source names",
      );
  }
  return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
}

const SERVICE_TIER_TOKEN = /^[a-zA-Z0-9._-]{1,64}$/;

export function normalizeAgentConfiguration(value: {
  readonly description?: unknown;
  readonly avatar?: unknown;
  readonly envRefs?: unknown;
  readonly serviceTier?: unknown;
}): {
  description?: string;
  avatar?: AgentAvatarConfig | null;
  envRefs?: Readonly<Record<string, string>>;
  serviceTier?: string;
} {
  const raw = value as Record<string, unknown>;
  for (const key of ["customArgs", "custom_args"]) {
    const option = raw[key];
    if (
      option !== undefined &&
      option !== null &&
      option !== "" &&
      !(Array.isArray(option) && option.length === 0)
    )
      throw new Error("This Agent execution option is not supported by the local Host");
  }
  const result: {
    description?: string;
    avatar?: AgentAvatarConfig | null;
    envRefs?: Readonly<Record<string, string>>;
    serviceTier?: string;
  } = {};
  if (value.serviceTier !== undefined) {
    if (typeof value.serviceTier !== "string") throw new Error("Invalid Agent service tier");
    const tier = value.serviceTier.trim();
    if (tier !== "" && !SERVICE_TIER_TOKEN.test(tier))
      throw new Error("Invalid Agent service tier");
    result.serviceTier = tier;
  }
  if (value.description !== undefined) {
    if (
      typeof value.description !== "string" ||
      value.description.length > 2000 ||
      value.description.includes("\0")
    )
      throw new Error("Invalid Agent description");
    result.description = value.description;
  }
  if (value.avatar !== undefined) {
    if (value.avatar === null) result.avatar = null;
    else {
      const avatar = value.avatar as Partial<AgentAvatarConfig>;
      if (
        !avatar ||
        typeof avatar !== "object" ||
        Array.isArray(avatar) ||
        typeof avatar.value !== "string"
      )
        throw new Error("Invalid Agent avatar");
      const text = avatar.value.trim().normalize("NFC");
      const parts = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)];
      const valid =
        avatar.kind === "initials"
          ? /^[\p{L}\p{N}]{1,3}$/u.test(text)
          : avatar.kind === "emoji" &&
            parts.length === 1 &&
            text.length <= 32 &&
            /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(text);
      if (!valid) throw new Error("Agent avatar must be local initials or one emoji");
      result.avatar = { kind: avatar.kind!, value: text };
    }
  }
  if (value.envRefs !== undefined) result.envRefs = normalizeAgentEnvRefs(value.envRefs);
  return result;
}
