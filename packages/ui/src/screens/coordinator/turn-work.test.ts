import { describe, expect, it } from "vitest";

import type { CoordinatorEvent } from "../../data/model.js";
import { groupTurns } from "./turn-work.js";

const at = "10:00";
const me = (key: string, runId = "r1"): CoordinatorEvent => ({
  kind: "me",
  key,
  at,
  time: "2026-12-08T10:00:00Z",
  text: "do it",
  runId,
});

describe("conversation turns", () => {
  it("folds the steps of a settled turn under its work line and keeps the answer, questions and errors in view", () => {
    const events: CoordinatorEvent[] = [
      me("m1"),
      { kind: "tools", key: "t1", at, items: [], runId: "r1" },
      { kind: "coordinator", key: "c1", at, text: "looking", runId: "r1" },
      { kind: "system", key: "s1", at, text: "failed", isError: true, runId: "r1" },
      {
        kind: "coordinator",
        key: "c2",
        at,
        time: "2026-12-08T10:00:12Z",
        text: "done",
        runId: "r1",
      },
    ];
    const nodes = groupTurns(events);
    expect(nodes.map((n) => (n.kind === "agent" ? "agent" : n.event.key))).toEqual(["m1", "agent"]);
    const reply = nodes[1]!;
    if (reply.kind !== "agent") throw new Error("expected one agent reply");
    // The work line, what stays visible and the answer are one block, in that order.
    expect(reply.work?.steps.map((e) => e.key)).toEqual(["t1", "c1"]);
    expect(reply.work?.live).toBe(false);
    expect(reply.kept.map((e) => e.key)).toEqual(["s1"]);
    expect(reply.answer?.key).toBe("c2");
  });

  it("shows a live work line under the newest message of the running turn", () => {
    const nodes = groupTurns([me("m1", "r9")], "r9");
    expect(nodes.at(-1)).toMatchObject({
      kind: "agent",
      work: { live: true, steps: [] },
      answer: null,
    });
  });
});
