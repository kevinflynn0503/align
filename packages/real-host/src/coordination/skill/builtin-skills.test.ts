import { COMMANDS, commandFamilies, parseSkillMetadata, renderAlignSkill } from "@align/contracts";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { BUILTIN_SKILL_IDS, resolveBuiltinSkillsRoot } from "./builtins.js";

/*
 * The built-in skills are instructions the model follows, so what must hold is
 * that they can be loaded, that their files exist, and that every command they
 * name is a command the table really has — a renamed tool must not leave a skill
 * telling agents to call something that is gone.
 */

const root = resolveBuiltinSkillsRoot()!;
const TOOL_NAMES = new Set(COMMANDS.map((command) => command.mcpName));
const FAMILIES = new Set(commandFamilies());

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

/**
 * `family_verb` words that open a backtick span and look like align tools (`task_get`,
 * `task_update --status waiting`; not `file_path`).
 */
function toolMentions(text: string): string[] {
  return [...text.matchAll(/`([a-z]+)_([a-z]+)(?=[ `])/g)]
    .filter((m) => FAMILIES.has(m[1]!) || m[1] === "plan")
    .map((m) => m[0].slice(1));
}

/** Han, kana, hangul and CJK punctuation: built-in skills are written in English. */
const CJK = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]/u;

describe("built-in skills", () => {
  it("are found where the Host reads them", () => {
    expect(root).toBeTruthy();
    for (const id of BUILTIN_SKILL_IDS) expect(existsSync(join(root, id, "SKILL.md"))).toBe(true);
  });

  for (const id of BUILTIN_SKILL_IDS) {
    it(`${id} loads, stays short, and links only files that exist`, () => {
      const source = readFileSync(join(root, id, "SKILL.md"), "utf8");
      const meta = parseSkillMetadata(source);
      expect(meta.name).toBe(id);
      expect(meta.description.length).toBeLessThanOrEqual(1024);
      expect(meta.description).not.toContain("\n");
      expect(source.split("\n").length).toBeLessThanOrEqual(120);
      for (const link of source.matchAll(/`(?:([\w-]+)\/)?(references\/[\w.-]+\.md)`/g))
        expect(existsSync(join(root, link[1] ?? id, link[2]!)), `${id} links ${link[0]}`).toBe(
          true,
        );
      for (const file of walk(join(root, id)).filter((f) => f.includes("/references/")))
        expect(source, `${id} should link ${file}`).toContain(
          file.slice(file.indexOf("references/")),
        );
    });

    it(`${id} only names commands that exist`, () => {
      for (const file of walk(join(root, id))) {
        for (const tool of toolMentions(readFileSync(file, "utf8")))
          expect(TOOL_NAMES.has(tool), `${file} names ${tool}`).toBe(true);
      }
    });
  }

  it("are written in English: no CJK characters in any skill file", () => {
    for (const id of BUILTIN_SKILL_IDS)
      for (const file of walk(join(root, id))) {
        const match = CJK.exec(readFileSync(file, "utf8"));
        expect(match, `${file} contains ${match?.[0]}`).toBeNull();
      }
  });

  it("keep the generated align skill loadable in both languages", () => {
    for (const lang of ["zh", "en"] as const) {
      const { skillMd } = renderAlignSkill(lang, "");
      expect(parseSkillMetadata(skillMd).name).toBe("align");
      for (const tool of toolMentions(skillMd)) expect(TOOL_NAMES.has(tool)).toBe(true);
    }
  });
});
