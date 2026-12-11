import { selectedSkillDirs } from "../skill/catalog.js";
import { skillTree } from "../skill/skill-tree.js";
import type { Agent, Language } from "@align/contracts";
import {
  ALIGN_SKILL_NAME,
  COMMANDS,
  parseSkillMetadata,
  renderAlignSkill,
  renderCommandGuide,
} from "@align/contracts";
import { basename } from "node:path";

import type { SkillInput } from "../../runtime/types.js";
import { builtinSkillDirsForTurn } from "../skill/index.js";

/**
 * Which skills an Agent has for one turn (docs/product/32 §6.3): the product
 * Skill `align` with the command guide, the
 * built-in Align guidance its role takes, and the skills bound to it from the
 * project or the user library. They travel inline with the turn; installing
 * them where each CLI reads skills is the runtime's job (Multica's daemon).
 */

export interface SkillSelection {
  readonly repoRoot: string;
  readonly agent: Agent;
  /** The Agent is the project's coordinator (guidance selection only). */
  readonly coordinator?: boolean;
  readonly language: Language;
  /** `project.yaml` `skillsDir`: where a bare skill name in `Agent.skills` is looked up first. */
  readonly skillsDir?: string;
  /** Absolute user Skill library root (`~/.align/skills`). */
  readonly libraryDir?: string;
}

async function readSkill(dir: string): Promise<SkillInput> {
  const tree = await skillTree(dir);
  return {
    name: basename(tree.root),
    description: tree.description,
    content: tree.files.get("SKILL.md")!.toString("utf8"),
    files: [...tree.files]
      .filter(([path]) => path !== "SKILL.md")
      .map(([path, content]) => ({ path, content: content.toString("utf8") })),
  };
}

export async function agentSkills(input: SkillSelection): Promise<SkillInput[]> {
  const selected = await selectedSkillDirs(
    input.repoRoot,
    input.agent.skills ?? [],
    input.skillsDir,
    input.libraryDir,
  );
  const selectedNames = new Set(selected.map((dir) => basename(dir).toLowerCase()));
  const builtins = (
    await builtinSkillDirsForTurn({
      role: input.agent.role,
      coordinator: input.coordinator,
    })
  ).filter((dir) => !selectedNames.has(basename(dir).toLowerCase()));
  const guide = renderCommandGuide(COMMANDS, input.language);
  const { skillMd } = renderAlignSkill(input.language, guide);
  const product: SkillInput = {
    name: ALIGN_SKILL_NAME,
    description: parseSkillMetadata(skillMd).description,
    content: skillMd,
    files: [{ path: "command-guide.md", content: guide.endsWith("\n") ? guide : `${guide}\n` }],
  };
  const skills = [product, ...(await Promise.all([...builtins, ...selected].map(readSkill)))];
  const names = new Set<string>();
  for (const skill of skills) {
    const name = skill.name.toLowerCase();
    if (names.has(name)) throw new Error("Skill name conflict");
    names.add(name);
  }
  return skills;
}
