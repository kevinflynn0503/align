import { describe, expect, it } from "vitest";

import type { TimelineEvent } from "./events.js";
import type { Run } from "./objects.js";
import { summarizeUsage } from "./usage.js";

const run = (id: string, agentId: string, startedAt: string, outcome: Run["outcome"]): Run =>
  ({ id, agentId, startedAt, outcome, taskId: "" }) as Run;

const at = "2026-09-20T10:00:00.000Z";
const events: Record<string, TimelineEvent[]> = {
  // Claude: each result line is that turn's own consumption
  a1: [
    { kind: "usage", at, inputTokens: 100, outputTokens: 10, basis: "turn", costUsd: 0.5 },
    { kind: "usage", at, inputTokens: 50, outputTokens: 5, basis: "turn", costUsd: 0.8 },
    { kind: "review", at, decision: "rejected" },
  ],
  // Codex: a running total with the last request's increment
  b1: [
    {
      kind: "usage",
      at,
      inputTokens: 900,
      outputTokens: 90,
      basis: "total",
      turn: { inputTokens: 30, outputTokens: 3 },
    },
    { kind: "usage", at, inputTokens: 1000, outputTokens: 100 },
    { kind: "usage", at, inputTokens: 4000, outputTokens: 0, basis: "context" },
    { kind: "review", at, decision: "merged" },
  ],
  late: [{ kind: "usage", at, inputTokens: 7, outputTokens: 7, basis: "turn" }],
};

describe("summarizeUsage", () => {
  it("adds up only what a report says it consumed, per Agent and per day", () => {
    const summary = summarizeUsage(
      [
        run("a1", "ada", "2026-09-20T09:00:00.000Z", "done"),
        run("b1", "bob", "2026-09-21T09:00:00.000Z", "failed"),
        run("late", "ada", "2026-09-28T09:00:00.000Z", "done"),
      ],
      (id) => events[id] ?? [],
      { from: "2026-09-20T00:00:00.000Z", to: "2026-09-27T00:00:00.000Z" },
    );
    expect(summary.total).toMatchObject({
      runs: 2,
      done: 1,
      failed: 1,
      rejected: 1,
      merged: 1,
      inputTokens: 180,
      outputTokens: 18,
      unsummed: 2,
    });
    expect(summary.byAgent.find((a) => a.agentId === "ada")?.inputTokens).toBe(150);
    expect(summary.byDay.map((d) => d.day)).toEqual(["2026-09-20", "2026-09-21"]);
  });
});
