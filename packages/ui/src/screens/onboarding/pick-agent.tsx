// Derived from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7,
// packages/views/onboarding/steps/step-runtime-connect.tsx (attribution: third_party/multica).
// What a CLI that cannot be used yet needs: the command to install or sign in with.
import { CopyCommand, loginCommand, loginHint } from "../../components/runtime-lines.js";
import type { Runtime } from "../../data/model.js";
import { cliIdentity, type KnownCliKey } from "../../lib/cli-identity.js";
import { msg } from "../../lib/i18n.js";

const NAMES = ["Ada", "Bob", "Cy", "Dee", "Eve", "Finn", "Gus", "Hana", "Ivy", "Jo"];
export function nextName(taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  return NAMES.find((name) => !used.has(name.toLowerCase())) ?? `Agent ${taken.length + 1}`;
}
// Provider-owned setup instructions are linked, never executed by this screen.
const SETUP_DOCS: Record<KnownCliKey, string> = {
  claude: "https://code.claude.com/docs/en/setup",
  codex: "https://developers.openai.com/codex/cli/",
  dsh: "https://github.com/deepseek-ai/deepseek-harness",
  antigravity: "https://antigravity.google/docs",
  opencode: "https://opencode.ai/docs/",
  cursor: "https://cursor.com/docs/cli/overview",
  copilot: "https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli",
  kimi: "https://github.com/MoonshotAI/kimi-cli",
  hermes: "https://github.com/NousResearch/hermes-agent",
  kiro: "https://kiro.dev/docs/cli/",
  pi: "https://github.com/badlogic/pi-mono",
};
/**
 * Install commands the vendors publish for their CLI. Only those with one
 * stable command are listed; the rest link to their guide.
 */
const INSTALL_COMMAND: Partial<Record<KnownCliKey, string>> = {
  claude: "npm install -g @anthropic-ai/claude-code",
  codex: "npm install -g @openai/codex",
  opencode: "npm install -g opencode-ai",
  copilot: "npm install -g @github/copilot",
  cursor: "curl https://cursor.com/install -fsS | bash",
};

/** The one command that makes an unusable CLI usable; provider docs are linked, never run. */
export function RuntimeHelp({ runtime }: { runtime: Runtime }) {
  const family = cliIdentity(runtime.id).family ?? cliIdentity(runtime.key).family;
  if (runtime.status === "missing") {
    const install = family ? INSTALL_COMMAND[family] : undefined;
    const url = family ? SETUP_DOCS[family] : undefined;
    if (install) return <CopyCommand text={install} />;
    return url ? (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="min-w-0 truncate text-[12.5px] text-purple"
      >
        {msg("打开 {0} 的官方安装文档", runtime.name)}
      </a>
    ) : null;
  }
  const command = loginHint(runtime) ?? loginCommand(runtime);
  if (runtime.status === "outdated")
    return <p className="text-[12px] text-text-3">{msg("CLI 版本过旧，升级后重新探测。")}</p>;
  return command ? <CopyCommand text={command} /> : null;
}
