import { expect, it } from "vitest";

import { stateTone, toneOfPhase } from "./marks.js";

/*
 * The dot's colour is read off what a state MEANS (`@align/contracts`
 * work-states, through `store/work-types`), not off a list of words kept here.
 * These assert the two properties a hand-written word table kept losing: that
 * the phases a person has to tell apart stay apart, and that two words for one
 * phase agree without anyone maintaining them in step.
 */

it("keeps the phases a person has to tell apart in different tones", () => {
  const tones = ["ready", "in_progress", "blocked", "review", "done"].map(stateTone);
  expect(new Set(tones).size).toBe(tones.length);
});

it("draws two words for the same phase the same way", () => {
  expect(stateTone("in_progress")).toBe(stateTone("running"));
  expect(stateTone("blocked")).toBe(stateTone("waiting"));
  expect(stateTone("draft")).toBe(stateTone("ready"));
  expect(stateTone("canceled")).toBe(stateTone("archived"));
});

it("draws a state only the project declares as work not yet started", () => {
  // `investigating` is the research template's own word; nothing here knows it
  expect(stateTone("investigating")).toBe(stateTone("draft"));
  expect(stateTone(undefined)).toBe(stateTone("draft"));
});

it("separates a maintained scope from work in flight", () => {
  // `active` on a project or module is 持续维护, not a Run — the old table drew both alike
  expect(stateTone("active")).not.toBe(stateTone("in_progress"));
  expect(toneOfPhase("maintained")).toBe(stateTone("active"));
  expect(toneOfPhase("running")).toBe(stateTone("in_progress"));
});
