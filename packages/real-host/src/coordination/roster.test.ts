import type { Agent, Area, Run, RuntimeInfo } from "@align/contracts";
import { describe, expect, it } from "vitest";

import { rosterPrompt } from "./prompt.js";
import { teamRoster } from "./roster.js";

const agent = (id: string, over: Partial<Agent> = {}): Agent =>
  ({
    id,
    name: id.toUpperCase(),
    provider: "codex",
    runtime: "codex",
    model: "",
    instructions: `${id} writes the backend. Never touches CSS.`,
    isolation: "worktree",
    effort: "",
    archived: false,
    ...over,
  }) as Agent;

const run = (id: string, agentId: string, over: Partial<Run> = {}): Run =>
  ({ id, agentId, taskId: `task-${id}`, outcome: "running", ...over }) as Run;

const codex = { id: "codex", name: "Codex", status: "ready" } as RuntimeInfo;

describe("the lead's team roster", () => {
  it("puts the lead first, keeps archived Agents off and reads load from Runs, not owners", () => {
    const members = teamRoster({
      agents: [
        agent("bob"),
        agent("ada"),
        agent("old", { archived: true }),
        agent("cy", { runtime: "claude" }),
      ],
      areas: [{ id: "api", title: "API", owner: { kind: "agent", id: "bob" } } as Area],
      // Ada runs a task Bob owns; Cy's Run waits for a slot; Bob's old Run ended.
      runs: [
        run("r1", "ada", { taskId: "api-1" }),
        run("r2", "cy", { queued: true }),
        run("r0", "bob", { outcome: "done" }),
      ],
      runtimes: [codex],
      leadId: "ada",
    });
    expect(members.map((m) => [m.id, m.load])).toEqual([
      ["ada", "running"],
      ["bob", "idle"],
      ["cy", "queued"],
    ]);
    expect(members.find((m) => m.id === "bob")).toMatchObject({
      owns: ["API"],
      availability: "ready",
      brief: "bob writes the backend.",
    });
    // Never probed on this machine: the lead is told so rather than assuming it works.
    expect(members.find((m) => m.id === "cy")?.availability).toBe("unprobed");

    const zh = rosterPrompt(members, "zh");
    expect(zh).toContain("你（总负责）（ada）");
    expect(zh).toMatch(/BOB（bob）· Codex · 可用 · 空闲 · 负责：API/);
    expect(zh).toMatch(/CY（cy）· claude · 未检测 · 排队中/);
    expect(rosterPrompt(members, "en")).toMatch(/CY \(cy\) · claude · not checked · queued/);
  });

  it("shows free concurrency slots and agent_list for maxConcurrent > 1 members", () => {
    const members = teamRoster({
      agents: [agent("bob", { maxConcurrent: 3 })],
      areas: [],
      runs: [run("r1", "bob", { taskId: "t-1" })],
      runtimes: [codex],
      leadId: null,
    });
    expect(members[0]).toMatchObject({ activeRuns: 1, maxConcurrent: 3, availableSlots: 2 });
    expect(rosterPrompt(members, "en")).toContain("running (1/3, 2 free)");
    expect(rosterPrompt(members, "en")).toContain("agent_list");
    expect(rosterPrompt(members, "zh")).toContain("在跑（1/3，可继续派发）");
    expect(rosterPrompt(members, "zh")).toContain("agent_list");
  });

  it("says nothing when the project has nobody on it", () => {
    expect(
      rosterPrompt(
        teamRoster({ agents: [], areas: [], runs: [], runtimes: [], leadId: null }),
        "zh",
      ),
    ).toBe("");
  });
});
