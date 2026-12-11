import type { Area, Review, Task } from "@align/contracts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { RunStore } from "../../work/run-store.js";
import { recordVerdict, reviewGateRefusal } from "./verdict.js";

let dir: string;
let store: RunStore;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "align-verdict-"));
  store = new RunStore("/repo", dir);
  await store.load();
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const review = (runId: string, extra: Partial<Review> = {}): Review => ({
  runId,
  taskId: "t-1",
  files: [],
  checks: [],
  decision: "pending",
  rejectReason: null,
  decidedAt: null,
  ...extra,
});
const task = { id: "t-1", areaId: "core" } as Task;
const area = (policy: Area["policy"]): Area => ({
  id: "core",
  title: "core",
  parentId: null,
  owner: null,
  paths: [],
  dir: "",
  summary: "",
  docs: [],
  ...(policy ? { policy } : {}),
});
const input = (verdict: "pass" | "changes_requested") => ({
  agentId: "rex",
  runId: "reviewer-run",
  verdict,
  summary: "ran the checks",
  findings: verdict === "pass" ? [] : [{ severity: "blocking" as const, text: "no test" }],
});

it("keeps the verdict on the candidate still waiting for a decision, and never on a decided one", async () => {
  store.reviews.set("old", review("old", { decision: "merged" }));
  store.reviews.set("new", review("new"));
  const { candidateRunId } = await recordVerdict({ store }, "t-1", input("changes_requested"));
  expect(candidateRunId).toBe("new");
  expect(store.reviews.get("new")?.verdicts).toHaveLength(1);
  expect(store.reviews.get("old")?.verdicts).toBeUndefined();
  await expect(recordVerdict({ store }, "other", input("pass"))).rejects.toThrow(
    "NO_PENDING_CANDIDATE",
  );
});

it("holds a merge back only where the channel asked for the adversarial gate", async () => {
  store.reviews.set("c", review("c"));
  await recordVerdict({ store }, "t-1", input("changes_requested"));
  const asked = store.reviews.get("c")!;
  const gated = (policy: Area["policy"]) =>
    reviewGateRefusal({ areas: async () => [area(policy)], tasks: async () => [task] }, asked);
  expect(await gated({ adversarialGate: true })).not.toBeNull();
  expect(await gated(undefined)).toBeNull();
  expect(await gated({ adversarialGate: false })).toBeNull();
  // A later pass lifts it.
  await recordVerdict({ store }, "t-1", input("pass"));
  const passed = store.reviews.get("c")!;
  expect(
    await reviewGateRefusal(
      { areas: async () => [area({ adversarialGate: true })], tasks: async () => [task] },
      passed,
    ),
  ).toBeNull();
});
