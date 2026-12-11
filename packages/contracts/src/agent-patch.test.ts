import { describe, expect, it } from "vitest";

import { mergeAgentPatch } from "./host.js";
import type { Agent } from "./objects.js";

const bob = {
  id: "bob",
  name: "Bob",
  provider: "codex",
  runtime: "codex",
  model: "gpt-5",
  effort: "high",
  instructions: "Backend only.",
  isolation: "worktree",
  archived: false,
} as Agent;

describe("mergeAgentPatch", () => {
  it("lands a patch on the current Agent and keeps what it leaves out", () => {
    expect(mergeAgentPatch(bob, { instructions: "API only." })).toMatchObject({
      id: "bob",
      model: "gpt-5",
      instructions: "API only.",
    });
  });

  it("clears the old CLI's model and effort when the CLI changes", () => {
    const withDisabled: Agent = {
      ...bob,
      serviceTier: "fast",
      disabledRuntimeSkills: [
        { runtimeId: "codex", scopeId: "s", root: "provider", key: "k", name: "n" },
      ],
    };
    expect(mergeAgentPatch(withDisabled, { runtime: "claude" })).toMatchObject({
      runtime: "claude",
      provider: "claude-code",
      model: "",
      effort: "",
      serviceTier: "",
      disabledRuntimeSkills: [],
      instructions: "Backend only.",
    });
    expect(mergeAgentPatch(bob, { runtime: "claude", model: "opus" }).model).toBe("opus");
    expect(mergeAgentPatch(bob, { runtime: "codex" }).model).toBe("gpt-5");
  });

  it("keeps settings when patching a legacy Agent without runtime to its derived runtime", () => {
    const { runtime: _missing, ...legacy } = bob;
    const merged = mergeAgentPatch({ ...legacy, serviceTier: "fast" }, { runtime: "codex" });
    expect(merged).toMatchObject({
      provider: "codex",
      runtime: "codex",
      model: "gpt-5",
      effort: "high",
      serviceTier: "fast",
    });
  });
});
