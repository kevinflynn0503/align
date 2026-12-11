import type { CommandDescriptor } from "./commands.js";
import { commandUsage } from "./commands.js";
import type { Language } from "./objects.js";

/**
 * `command-guide.md` (docs/product/32 §6.3): the command table, rendered as Markdown for the `align` Skill. A pure function of the
 * descriptors, so the guide, the CLI help and the MCP tool list say the same
 * thing by construction.
 */

const HEADING: Record<Language, string> = {
  zh: "# align 命令",
  en: "# align commands",
};

const LEAD: Record<Language, string> = {
  zh: "每条命令都支持 `--json`；出错时会同时给出提示。",
  en: "Every command takes `--json`; errors come with a hint.",
};

const ARGS: Record<Language, string> = { zh: "参数：", en: "Arguments:" };

function family(name: string): string {
  return name.includes(".") ? name.slice(0, name.indexOf(".")) : name;
}

/** One Markdown section per family, one entry per command. */
export function renderCommandGuide(
  descriptors: readonly CommandDescriptor[],
  projectLanguage: Language,
): string {
  // Part of a Skill, read by the agent: always English (see align-skill.ts).
  void projectLanguage;
  const language: Language = "en";
  const lines: string[] = [HEADING[language], "", LEAD[language]];
  let current = "";
  for (const descriptor of descriptors) {
    const group = family(descriptor.name);
    if (group !== current) {
      current = group;
      lines.push("", `## ${group}`);
    }
    lines.push(
      "",
      `### \`${descriptor.mcpName}\` (CLI: \`${commandUsage(descriptor)}\`)`,
      "",
      descriptor.describe[language],
    );
    if (descriptor.params.length) {
      lines.push("", ARGS[language]);
      for (const param of descriptor.params)
        lines.push(
          `- \`${param.kind === "flag" ? `--${param.name}` : `<${param.name}>`}\`` +
            `${param.required ? "*" : ""} — ${param.describe[language]}`,
        );
    }
  }
  return lines.join("\n") + "\n";
}
