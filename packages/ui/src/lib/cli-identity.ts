/** Product identity is independent of the Host's compatibility provider and protocol. */
const CLI_MARK_NAMES = {
  claude: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  cursor: "Cursor",
  copilot: "GitHub Copilot",
  kimi: "Kimi Code",
  hermes: "Hermes Agent",
  kiro: "Kiro",
  pi: "Pi",
} as const;

const CLI_NAMES = {
  ...CLI_MARK_NAMES,
  antigravity: "Antigravity",
  dsh: "DeepSeek Harness",
} as const;

/** Families with vendored SVG paths in `cli-mark-paths.ts`. */
export type CliFamily = keyof typeof CLI_MARK_NAMES;

/** All first-class CLI product families, including icon-fallback CLIs. */
export type KnownCliKey = keyof typeof CLI_NAMES;

const CLI_ALIASES: Readonly<Record<string, KnownCliKey>> = {
  claude: "claude",
  "claude-code": "claude",
  codex: "codex",
  opencode: "opencode",
  cursor: "cursor",
  "cursor-agent": "cursor",
  copilot: "copilot",
  "github-copilot": "copilot",
  kimi: "kimi",
  "kimi-code": "kimi",
  hermes: "hermes",
  "hermes-agent": "hermes",
  kiro: "kiro",
  "kiro-cli": "kiro",
  pi: "pi",
  "pi-coding-agent": "pi",
  antigravity: "antigravity",
  agy: "antigravity",
  dsh: "dsh",
  "deepseek-harness": "dsh",
};

/** Match known runtime keys exactly; an unknown CLI never inherits another vendor's identity. */
export function cliIdentity(runtime: string): {
  family: KnownCliKey | null;
  key?: KnownCliKey;
  name: string;
} {
  const id = runtime.trim();
  const key = id.toLowerCase().replace(/^(?:acp|oneshot|multica|engine):/u, "");
  if (Object.hasOwn(CLI_ALIASES, key)) {
    const family = CLI_ALIASES[key]!;
    return { family, key: family, name: CLI_NAMES[family] };
  }
  return { family: null, name: id || "CLI" };
}
