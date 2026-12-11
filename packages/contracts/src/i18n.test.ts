import { describe, expect, it } from "vitest";

import { asLanguage, hostText } from "./i18n.js";

const CJK = /[\u4e00-\u9fff]/;

/** Every sentence in a dictionary; the parameterised ones are rendered with ASCII arguments. */
function leaves(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") {
    // A sentence may take a list or a string first; render with both shapes
    // and keep whichever the function accepts.
    const render = value as (...args: unknown[]) => string;
    const attempts: unknown[][] = [
      [["x", "y"], "y", "z"],
      ["x", "y", "z"],
    ];
    return attempts.flatMap((args) => {
      try {
        const out = render(...args);
        return typeof out === "string" ? [out] : [];
      } catch {
        return [];
      }
    });
  }
  if (value && typeof value === "object") return Object.values(value).flatMap(leaves);
  return [];
}

describe("hostText", () => {
  it("has an English sentence for every Chinese one, with no CJK left in the English side", () => {
    const zh = hostText("zh");
    const en = hostText("en");
    const shape = (v: unknown): unknown =>
      v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)]))
        : typeof v;
    expect(shape(en)).toEqual(shape(zh));
    for (const text of leaves(en)) expect(text).not.toMatch(CJK);
    expect(leaves(zh).some((text) => CJK.test(text))).toBe(true);
  });

  it("falls back to Chinese for anything that is not en", () => {
    expect(hostText(undefined)).toBe(hostText("zh"));
    expect(hostText("fr")).toBe(hostText("zh"));
    expect(asLanguage("en")).toBe("en");
    expect(asLanguage("EN")).toBe("zh");
    expect(asLanguage(null)).toBe("zh");
  });
});
