import {
  ALIGN_SKILL_NAME,
  COMMANDS,
  parseSkillMetadata,
  renderAlignSkill,
  renderCommandGuide,
} from "@align/contracts";
import type { SkillCatalog, SkillCatalogEntry, SkillCatalogInput } from "@align/contracts";
import { BUILTIN_SKILL_FILES } from "./builtin-skills.generated.js";
import type { MockState } from "./state.js";

/** The product's shipped role skills, read from the same files the desktop app packages. */
export const builtinSkillEntries = (): SkillCatalogEntry[] =>
  Object.entries(BUILTIN_SKILL_FILES).flatMap(([id, files]) => {
    const { name, description } = parseSkillMetadata(files["SKILL.md"] ?? "");
    return [
      {
        id: `builtin:${id}`,
        path: "",
        name,
        description,
        aliases: [],
        sources: ["builtin"],
        status: "builtin" as const,
      },
    ];
  });

export function mockSkillCatalog(state: MockState, input: SkillCatalogInput): SkillCatalog {
  if (input.expectedRepoRoot !== state.project?.repoRoot) throw new Error("Project changed");
  const roots = [
    ".agents/skills/",
    ...(state.project.skillsDir ? [state.project.skillsDir.replace(/\/$/, "") + "/"] : []),
  ];
  const selected = [
    ...(input.selected ?? []),
    ...[...state.agents.values()].flatMap((agent) => [...(agent.skills ?? [])]),
  ];
  const paths = new Set([
    ...selected,
    ...[...state.files.keys()]
      .filter(
        (path) =>
          path.endsWith("/SKILL.md") &&
          roots.some((root) => path.startsWith(root) && !path.slice(root.length, -9).includes("/")),
      )
      .map((path) => path.slice(0, -9)),
  ]);
  const items: SkillCatalogEntry[] = [
    {
      id: "builtin:align",
      path: "",
      name: "align",
      description: "Align runtime commands",
      aliases: [],
      sources: ["builtin"],
      status: "builtin",
    },
    ...builtinSkillEntries(),
  ];
  for (const path of paths) {
    const body = state.files.get(`${path}/SKILL.md`);
    try {
      const { name, description } = parseSkillMetadata(body ?? "");
      items.push({
        id: path,
        path,
        name,
        description,
        aliases: [path],
        sources: ["project"],
        status: "ready",
      });
    } catch (error) {
      items.push({
        id: path,
        path,
        name: path,
        description: "",
        aliases: [path],
        sources: ["project"],
        status: "invalid",
        reason: String(error),
      });
    }
  }
  return {
    items: items.map((item) =>
      item.status === "ready" &&
      (item.name === "align" ||
        items.some((other) => other.id !== item.id && other.name === item.name))
        ? { ...item, status: "conflict" }
        : item,
    ),
  };
}

/** A built-in skill's file as the real Host serves it, or undefined for other skills. */
export function builtinSkillFile(name: string, path: string): string | undefined {
  if (name === ALIGN_SKILL_NAME) {
    const guide = renderCommandGuide(COMMANDS, "zh");
    if (path === "command-guide.md") return guide;
    if (path === "SKILL.md") return `${renderAlignSkill("zh", guide).skillMd}\n---\n\n${guide}`;
    return undefined;
  }
  return BUILTIN_SKILL_FILES[name]?.[path];
}
