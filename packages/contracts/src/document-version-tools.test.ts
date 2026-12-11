import { describe, expect, it } from "vitest";

import { makeDocumentAnchor, resolveDocumentAnchor } from "./document-version-tools.js";

const ref = { kind: "context" as const, id: "design" };
const revision = "a".repeat(64);

describe("document annotation anchors", () => {
  it("keeps an exact passage attached and relocates a uniquely moved passage", () => {
    const original = "开头\n需要批注的正文\n结尾";
    const start = original.indexOf("需要批注的正文");
    const anchor = makeDocumentAnchor(ref, revision, {
      quote: "需要批注的正文",
      start,
      prefix: original.slice(0, start),
      suffix: original.slice(start + 7),
    });
    expect(resolveDocumentAnchor(original, anchor)).toMatchObject({ start, state: "attached" });
    expect(resolveDocumentAnchor(`结尾\n${original.slice(0, -3)}`, anchor)).toMatchObject({
      start: 6,
      state: "relocated",
    });
  });

  it("uses context to distinguish duplicate text after it moves", () => {
    const original = "甲之前 同一句 甲之后\n乙之前 同一句 乙之后";
    const start = original.lastIndexOf("同一句");
    const anchor = makeDocumentAnchor(ref, revision, {
      quote: "同一句",
      start,
      prefix: original.slice(0, start),
      suffix: original.slice(start + 3),
    });
    const moved = "乙之前 同一句 乙之后\n甲之前 同一句 甲之后";
    expect(resolveDocumentAnchor(moved, anchor)).toMatchObject({
      start: moved.indexOf("同一句"),
      state: "relocated",
    });
  });

  it("marks changed or ambiguous text orphaned instead of guessing", () => {
    const anchor = makeDocumentAnchor(ref, revision, {
      quote: "重复文字",
      start: 20,
      prefix: "",
      suffix: "",
    });
    expect(resolveDocumentAnchor("重复文字 / 重复文字", anchor).state).toBe("orphaned");
    expect(resolveDocumentAnchor("文字已经改写", anchor).state).toBe("orphaned");
  });
});
