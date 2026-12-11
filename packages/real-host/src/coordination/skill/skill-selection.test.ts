import { describe, expect, it } from "vitest";

import { builtinSkillIdsForTurn } from "./builtins.js";

/*
 * Which built-in guidance a turn is given. It is advice for a kind of Agent,
 * never a permission: every Agent has every command whichever skills it reads.
 */

describe("built-in skill selection", () => {
  it("gives a reviewer the review rules and no context curation", () => {
    const ids = builtinSkillIdsForTurn({ role: "reviewer" });
    expect(ids).toContain("align-adversarial-reviewer");
    expect(ids).not.toContain("align-context-curator");
  });

  it("always gives the coordinator the app-creator guidance", () => {
    const ids = builtinSkillIdsForTurn({ coordinator: true });
    expect(ids).toContain("align-coordinator");
    expect(ids).toContain("align-app-creator");
    expect(ids).toContain("align-ui-kit");
  });

  it("does not give workers the component-library guidance", () => {
    expect(builtinSkillIdsForTurn({})).not.toContain("align-ui-kit");
  });

  it("gives an ordinary agent the channel-worker guidance, in a conversation too", () => {
    expect(builtinSkillIdsForTurn({})).toEqual([
      "align-core",
      "align-channel-worker",
      "align-context-curator",
    ]);
  });
});
