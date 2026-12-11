import { describe, expect, it } from "vitest";

import { flagSpelling } from "./commands.js";
import {
  assertPlanningPatch,
  dependencyCycle,
  dependencyDepth,
  freshPlanning,
  mergePlanning,
  pathsOverlap,
  resolvePlanning,
} from "./planning.js";

describe("planning configuration", () => {
  it("fills every number a project leaves out and derives task length from the Run limit", () => {
    const plain = resolvePlanning(null);
    expect(plain.areas).toMatchObject({ min: 2, max: 7 });
    expect(plain.tasks.maxTotal).toBe(24);
    expect(plain.autoDispatch).toBe(false);
    expect(resolvePlanning({ runMaxHours: 6 }).tasks.maxHours).toBe(3);
  });

  it("keeps a hand-edited file usable: min never exceeds max, nonsense falls back to defaults", () => {
    const odd = resolvePlanning({
      planning: { areas: { min: 9, max: 3 }, tasks: { maxTotal: -4 }, splitDepth: 99 },
    });
    expect(odd.areas.min).toBeLessThanOrEqual(odd.areas.max);
    expect(odd.tasks.maxTotal).toBeGreaterThanOrEqual(1);
    expect(odd.splitDepth).toBeLessThanOrEqual(3);
  });

  it("takes the sources a person ticked over the stored ones for one turn", () => {
    const project = { planning: { inherit: { sources: ["git"] as const } } };
    expect(resolvePlanning(project).inherit.sources).toEqual(["git"]);
    expect(resolvePlanning(project, { sources: ["docs", "codex"] }).inherit.sources).toEqual([
      "docs",
      "codex",
    ]);
  });

  it("refuses what the file cannot hold and merges a change into the stored block", () => {
    expect(() => assertPlanningPatch({ areas: { min: "two" } })).toThrow();
    expect(() => assertPlanningPatch({ inherit: { sources: ["twitter"] } })).toThrow();
    expect(() => assertPlanningPatch({ colour: 1 })).toThrow();
    const merged = mergePlanning(
      { areas: { min: 3, max: 6 }, autoDispatch: true },
      { areas: { max: 5 } },
    );
    expect(merged).toEqual({ areas: { min: 3, max: 5 }, autoDispatch: true });
  });

  it("starts a nearly empty repository smaller", () => {
    const fresh = freshPlanning(resolvePlanning(null));
    expect(fresh.areas.min).toBe(1);
    expect(fresh.tasks.maxTotal).toBeLessThan(resolvePlanning(null).tasks.maxTotal);
  });
});

describe("graph rules", () => {
  it("lets nested directories overlap and sibling ones not", () => {
    expect(pathsOverlap("ios/Camera/**", "ios/Camera/Preview")).toBe(true);
    expect(pathsOverlap("./ios/Camera/", "ios/Camera")).toBe(true);
    expect(pathsOverlap("ios/Camera/**", "ios/Library/**")).toBe(false);
    expect(pathsOverlap("ios/Cam/**", "ios/Camera/**")).toBe(false);
  });

  it("finds a dependency loop and measures a chain", () => {
    const edges = new Map([
      ["a", ["b"]],
      ["b", ["c"]],
      ["c", []],
    ]);
    expect(dependencyCycle(edges)).toBeNull();
    expect(dependencyDepth(edges)).toBe(3);
    expect(dependencyCycle(new Map([...edges, ["c", ["a"]]]))).toEqual(["a", "b", "c", "a"]);
  });
});

describe("flag spelling", () => {
  it("spells a multi-word flag the way a person types it", () => {
    expect(flagSpelling("dependsOn")).toBe("depends-on");
    expect(flagSpelling("timeout")).toBe("timeout");
  });
});
