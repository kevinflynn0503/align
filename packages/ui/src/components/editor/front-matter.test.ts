import { describe, expect, it } from "vitest";

import { frontMatterText, joinFrontMatter, splitFrontMatter } from "./front-matter.js";

/* The metadata block never reaches the editor, and must come back untouched. */

describe("front matter", () => {
  it("puts a file back together exactly as it was", () => {
    const file = "---\ntitle: 决策\nowner: ada\n---\n\n# 决策\n\n正文。\n";
    const split = splitFrontMatter(file);
    expect(split.body).toBe("# 决策\n\n正文。\n");
    expect(joinFrontMatter(split)).toBe(file);
    expect(frontMatterText(split.frontMatter)).toBe("title: 决策\nowner: ada");
  });

  it("leaves a file that only looks like it has one alone", () => {
    for (const text of ["正文\n\n---\n\n更多正文\n", "--- 不是围栏\n正文\n", ""]) {
      const split = splitFrontMatter(text);
      expect(split.frontMatter).toBe("");
      expect(split.body).toBe(text);
    }
  });

  it("writes one trailing newline, however the body ends", () => {
    for (const body of ["正文", "正文\n", "正文\n\n\n", "正文\n   \n"])
      expect(joinFrontMatter({ frontMatter: "", body })).toBe("正文\n");
    expect(joinFrontMatter({ frontMatter: "---\na: 1\n---\n\n", body: "  \n" })).toBe(
      "---\na: 1\n---\n\n",
    );
  });
});
