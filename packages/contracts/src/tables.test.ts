import { describe, expect, it } from "vitest";

import { defaultTables, nextRowId, normalizeRowValues } from "./tables.js";

const row = (id: string) => ({ id, values: {}, updatedAt: "" });

describe("nextRowId", () => {
  it("numbers rows per table and never reuses a deleted id", () => {
    expect(nextRowId({ id: "requirements", rows: [] })).toBe("R-1");
    expect(nextRowId({ id: "bugs", rows: [row("B-1"), row("B-3")] })).toBe("B-4");
    expect(nextRowId({ id: "features", rows: [row("FEATURES-2")] })).toBe("FEATURES-3");
  });
});

describe("normalizeRowValues", () => {
  it("fills every column, drops unknown keys and defaults status to todo", () => {
    const [requirements] = defaultTables();
    const values = normalizeRowValues(requirements!.columns, {
      title: "登录",
      status: "open",
      bogus: "x",
    });
    expect(values).toMatchObject({ title: "登录", status: "todo", area: "", task: "", source: "" });
    expect("bogus" in values).toBe(false);
  });
});
