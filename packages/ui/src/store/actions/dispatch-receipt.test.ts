import type { Run } from "@align/contracts";
import { describe, expect, it } from "vitest";

import { assertDispatchReceipt } from "./dispatch-receipt.js";

const run = (over: Partial<Run> = {}): Run => ({
  id: "run-1",
  taskId: "task-1",
  agentId: "ada",
  workspaceId: "ws-1",
  model: "",
  effort: "",
  outcome: "running",
  startedAt: "2026-10-08T00:00:00.000Z",
  endedAt: null,
  summary: null,
  changedFiles: 0,
  lastActivity: "2026-10-08T00:00:00.000Z",
  ...over,
});

describe("dispatch receipt", () => {
  it("accepts a live receipt for the requested task and Agent", () => {
    expect(assertDispatchReceipt(run(), "task-1", "ada").id).toBe("run-1");
    expect(assertDispatchReceipt(run({ outcome: "waiting_human" }), "task-1", "ada").outcome).toBe(
      "waiting_human",
    );
  });

  it("rejects a receipt that belongs to another task, Agent or terminal state", () => {
    expect(() => assertDispatchReceipt(run({ taskId: "task-2" }), "task-1", "ada")).toThrow(
      /派发结果未能确认/,
    );
    expect(() => assertDispatchReceipt(run({ agentId: "bob" }), "task-1", "ada")).toThrow(
      /派发结果未能确认/,
    );
    expect(() => assertDispatchReceipt(run({ outcome: "failed" }), "task-1", "ada")).toThrow(
      /派发结果未能确认/,
    );
  });
});
