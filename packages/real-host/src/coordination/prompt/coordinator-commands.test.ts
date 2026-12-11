import { COMMANDS } from "@align/contracts";
import { expect, it } from "vitest";

import { coordinatorPrompt, proposalPrompt } from "../prompt.js";

/*
 * A prompt must not ask for a command that does not exist (skills audit A7).
 */

const known = new Set(COMMANDS.map((c) => c.mcpName));
const mentioned = (text: string) => [...text.matchAll(/`([a-z]+_[a-z_]+)`/g)].map((m) => m[1]!);
const project = { name: "p", language: "en" as const, checks: [] } as never;

it("names only commands that exist in the coordinator and planning prompts", () => {
  for (const language of ["zh", "en"] as const) {
    const asked = mentioned(coordinatorPrompt(language)).filter(
      (name) =>
        /^[a-z]+_[a-z]+$/.test(name) &&
        COMMANDS.some((c) => c.mcpName.split("_")[0] === name.split("_")[0]),
    );
    expect(asked.length).toBeGreaterThan(3);
    for (const tool of asked) expect(known.has(tool), tool).toBe(true);
  }
  expect(mentioned(proposalPrompt(project, "goal"))).toContain("plan_propose");
});
