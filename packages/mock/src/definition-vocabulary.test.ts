import type { WorkTypeDefinition } from "@align/contracts";
import { expect, it } from "vitest";

import { researchTypes } from "./project-templates.js";
import { STATE_LABELS, WORK_TYPES } from "./work-types.js";

/*
 * The mock offers two scenarios, and each is a DECLARATION resolved by the one
 * authority (`workTypesFromDefinition`) rather than a hand-written resolved
 * copy. These assert the properties that a hand-written copy loses: that no
 * state reaches a person as its raw identifier, and that the second scenario
 * holds no second copy of what the first one already declares.
 *
 * What a state MEANS is not asserted here — `@align/contracts` work-states owns
 * it and `packages/real-host` proves the Host's parse of a real
 * `definition.yaml` agrees with it.
 */

const SCENARIOS: readonly [string, readonly WorkTypeDefinition[]][] = [
  ["demo", WORK_TYPES],
  ["research", researchTypes],
];

it.each(SCENARIOS)("gives every state of the %s scenario a word", (_name, types) => {
  const raw = types.flatMap((type) =>
    type.states
      .filter((state) => (type.stateLabels[state] ?? state) === state)
      .map((state) => `${type.id}.${state}`),
  );
  expect(raw).toEqual([]);
});

it("keeps no second copy of the demo's task type in the research scenario", () => {
  const demoTask = WORK_TYPES.find((type) => type.id === "task");
  // reference equality: a structurally equal duplicate is what drifted before
  expect(researchTypes.find((type) => type.id === "task")).toBe(demoTask);
});

it("spells the long-lived states' words once for both scenarios", () => {
  for (const [, types] of SCENARIOS) {
    const project = types.find((type) => type.id === "project")!;
    for (const state of project.states)
      expect(project.stateLabels[state]).toBe(STATE_LABELS[state as keyof typeof STATE_LABELS]);
  }
});
