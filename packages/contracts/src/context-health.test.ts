import { expect, it } from "vitest";

import { contextHealth } from "./context-health.js";
import type { ContextResource } from "./objects.js";

const doc = (id: string, over: Partial<ContextResource> = {}): ContextResource => ({
  id,
  title: id,
  path: `${id}.md`,
  kind: "document",
  ownerId: "ch",
  state: "adopted",
  verifiedAt: "2026-12-01",
  ...over,
});
const base = {
  nodeIds: new Set(["ch"]),
  channelOf: (o: string | null) => o,
  fileExists: () => true,
  today: "2026-12-08",
};

it("is quiet for a tidy channel and ignores archived entries", () => {
  const report = contextHealth({
    ...base,
    resources: [doc("a"), doc("b", { status: "archived", path: "a.md", verifiedAt: "2020-01-01" })],
  });
  expect(Object.values(report).every((list) => list.length === 0)).toBe(true);
});

it("flags duplicates, a ninth-sized channel, stale or unverified adopted entries", () => {
  const many = Array.from({ length: 8 }, (_, i) => doc(`d${i}`));
  const report = contextHealth({
    ...base,
    fileExists: (p) => p !== "d1.md",
    resources: [
      ...many,
      doc("same", { title: "d2", verifiedAt: "2026-10-01" }),
      doc("draft", { status: "draft" }),
    ],
  });
  expect(report.overBudget).toEqual([{ channelId: "ch", adopted: 9, limit: 7 }]);
  expect(report.duplicates).toEqual([{ by: "title", value: "d2", ids: ["d2", "same"] }]);
  expect(report.missingFiles.map((f) => f.id)).toEqual(["d1"]);
  expect(report.unverified.map((u) => u.id)).toEqual(["same"]);
});
