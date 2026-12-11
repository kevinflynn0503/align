import {
  ALIGN_SKILL_NAME,
  COMMANDS,
  parseSkillMetadata,
  renderAlignSkill,
  renderCommandGuide,
  type AgentRole,
  type SkillCatalogEntry,
} from "@align/contracts";
import { existsSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { join, normalize, resolve, sep } from "node:path";

import { packagedResourcePath } from "../resources.js";

/** Built-in product skills shipped under `resources/skills/` and packaged to `<resources>/host/skills/`. */
export const BUILTIN_SKILL_IDS = [
  "align-core",
  "align-coordinator",
  "align-channel-worker",
  "align-adversarial-reviewer",
  "align-app-creator",
  "align-context-curator",
  "align-ui-kit",
] as const;

export type BuiltinSkillId = (typeof BUILTIN_SKILL_IDS)[number];

/** Resolves the built-in skills root in packaged desktop builds or development workspaces. */
export function resolveBuiltinSkillsRoot(): string | undefined {
  const packaged = packagedResourcePath("skills");
  if (packaged) return existsSync(packaged) ? packaged : undefined;
  const candidates = [
    join(import.meta.dirname, "../../../../../resources/skills"),
    join(import.meta.dirname, "../../../../resources/skills"),
  ];
  return candidates.find(
    (dir) =>
      existsSync(join(dir, "align-core", "SKILL.md")) ||
      existsSync(join(dir, "align-coordinator", "SKILL.md")),
  );
}

export interface SkillTurnInput {
  readonly role?: AgentRole | undefined;
  /** This Agent is the project's coordinator, so it is given the coordinator's guidance. */
  readonly coordinator?: boolean | undefined;
}

/**
 * Built-in guidance skills injected into a turn alongside the `align` command skill.
 * They are advice for a kind of Agent, not permissions: every Agent has every
 * command whichever skills it reads. A reviewer reads the review rules, the
 * project's coordinator reads the coordination rules (and the app-creator and
 * UI-kit guidance, which the CLI loads on demand from its description), anyone
 * else the channel-worker rules.
 */
export function builtinSkillIdsForTurn(input: SkillTurnInput): readonly BuiltinSkillId[] {
  if (input.role === "reviewer") return ["align-core", "align-adversarial-reviewer"];
  if (input.coordinator || input.role === "coordinator") {
    return [
      "align-core",
      "align-coordinator",
      "align-context-curator",
      "align-app-creator",
      "align-ui-kit",
    ];
  }
  return ["align-core", "align-channel-worker", "align-context-curator"];
}

export async function builtinSkillDirsForTurn(input: SkillTurnInput): Promise<string[]> {
  const root = resolveBuiltinSkillsRoot();
  if (!root) return [];
  const dirs: string[] = [];
  for (const id of builtinSkillIdsForTurn(input)) {
    const dir = join(root, id);
    if (!existsSync(join(dir, "SKILL.md"))) continue;
    dirs.push(await realpath(dir));
  }
  return dirs;
}

export async function builtinSkillCatalogEntries(): Promise<SkillCatalogEntry[]> {
  const root = resolveBuiltinSkillsRoot();
  if (!root) return [];
  const entries: SkillCatalogEntry[] = [];
  for (const id of BUILTIN_SKILL_IDS) {
    const file = join(root, id, "SKILL.md");
    if (!existsSync(file)) continue;
    try {
      const source = await readFile(file, "utf8");
      const { name, description } = parseSkillMetadata(source);
      entries.push({
        id: `builtin:${id}`,
        path: "",
        name,
        description,
        sources: ["builtin"],
        aliases: [],
        status: "builtin",
      });
    } catch {
      /* Ignore unreadable builtin skill entries rather than failing catalog discovery. */
    }
  }
  return entries;
}

/** Reads a file from a built-in product skill (read-only), returning null for non-builtin names. */
export async function readBuiltinSkillFile(name: string, relPath: string): Promise<Buffer | null> {
  const cleanRel = normalize(relPath).replace(/^\/+/, "");
  if (
    !cleanRel ||
    cleanRel.startsWith("..") ||
    cleanRel.includes("\\") ||
    cleanRel.includes("\0")
  ) {
    return null;
  }
  if (name === ALIGN_SKILL_NAME) {
    const guide = renderCommandGuide(COMMANDS, "zh");
    if (cleanRel === "command-guide.md") return Buffer.from(guide, "utf8");
    if (cleanRel === "SKILL.md") {
      const { skillMd } = renderAlignSkill("zh", guide);
      return Buffer.from(`${skillMd}\n---\n\n${guide}`, "utf8");
    }
    return null;
  }
  if (!BUILTIN_SKILL_IDS.includes(name as BuiltinSkillId)) return null;
  const root = resolveBuiltinSkillsRoot();
  if (!root) return null;
  const skillDir = resolve(root, name);
  const target = resolve(skillDir, cleanRel);
  if (target !== skillDir && !target.startsWith(`${skillDir}${sep}`)) return null;
  if (!existsSync(target)) return null;
  return readFile(target);
}
