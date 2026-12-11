import { describe, expect, it } from "vitest";

import { ALIGN_SKILL_NAME, renderAlignSkill } from "./align-skill.js";

const CJK = /[\u4e00-\u9fff]/;
const GUIDE = "# UNIQUE-GUIDE-SENTINEL\n\n### `align task get`\n";

const headings = (lang: "zh" | "en") =>
  renderAlignSkill(lang, GUIDE)
    .skillMd.split("\n")
    .filter((line) => line.startsWith("## "));

describe("renderAlignSkill", () => {
  it("writes the align Skill in English for every project language, with a pointer, not the guide", () => {
    const zh = renderAlignSkill("zh", GUIDE).skillMd;
    const en = renderAlignSkill("en", GUIDE).skillMd;
    // Skills are agent instructions: the same English text whatever the project's language.
    expect(zh).toBe(en);
    expect(headings("zh").length).toBeGreaterThanOrEqual(3);
    for (const text of [zh, en]) {
      expect(text.startsWith("---\n")).toBe(true);
      expect(text).toMatch(/^name: align$/m);
      expect(text).toContain(`name: ${ALIGN_SKILL_NAME}`);
      expect(text).toContain("command-guide.md");
      expect(text).not.toContain("UNIQUE-GUIDE-SENTINEL");
      for (const verb of ["get", "progress", "ask", "done", "send", "wait"]) {
        expect(text).toContain(`align task ${verb}`);
      }
      expect(text).toContain("task send --wait");
      expect(text).toContain("task wait");
      expect(text).toContain("task done --summary");
      // Decisions go through the Host command; the Skill must not send the Agent to write
      // `.work/decisions/` itself, which the candidate gate would discard or reject.
      expect(text).toContain("align task decision");
      expect(text).not.toContain(".work/decisions/");
    }
    expect(en).not.toMatch(CJK);
  });
});
