import type { TreeProposal } from "@align/contracts";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OnboardingCore } from "../../work/onboarding.js";
import { ada, makeBench, openHost, waitFor, type Bench } from "./host.fixture.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await bench.dispose();
});

/** A controlled external process, not a model: only the proposal it submits changes per scenario. */
function reply(...proposals: TreeProposal[]) {
  const response = join(bench.dir, "onboarding-response.json");
  writeFileSync(response, JSON.stringify(proposals));
  writeFileSync(
    join(bench.dir, "bin", "codex"),
    `#!/usr/bin/env node
// ALIGN_FAKE: a fixture the fake Multica daemon may run
const fs = require("node:fs");
if (process.argv.includes("--version")) { console.log("codex-cli 0.153.4"); process.exit(0); }
fs.readFileSync(0, "utf8");
const send = value => console.log(JSON.stringify(value));
(async () => {
  send({ type: "thread.started", thread_id: "controlled-onboarding-session" });
  // Submit candidates in order until the Host takes one, as an agent correcting a refusal would.
  for (const args of JSON.parse(fs.readFileSync(${JSON.stringify(response)}, "utf8"))) {
    const res = await fetch(process.env.ALIGN_BRIDGE_URL + "/command", {
      method: "POST",
      headers: { "content-type": "application/json", "x-align-token": process.env.ALIGN_TOKEN },
      body: JSON.stringify({ name: "plan.propose", args }),
    });
    if ((await res.json()).result) break;
  }
  send({ type: "item.completed", item: { type: "agent_message", text: "Proposed." } });
  send({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
})();
`,
    { mode: 0o755 },
  );
}
const task = (id = "candidate", areaId = "core") => ({
  id,
  title: `Check the quick start ${id}`,
  areaId,
  parentId: null,
  acceptance: "Run the documented steps and record the outcome.",
});

test("first-work bootstrap writes exactly one accepted task under the existing owner and dispatch remains explicit", async () => {
  reply({ areas: [], tasks: [task()] });
  const host = await openHost(bench, [{ ...ada, role: "coordinator" }]);
  const before = await host.areas();
  const view = await host.bootstrapOnboarding(
    {
      expectedRevision: null,
      requestId: "first",
      agentId: "ada",
      brief: "Check the quick start",
      intent: "first_work",
    },
    bench.repo,
  );
  const request = view.state!.requests[0]!;
  await waitFor(async () => (await host.inbox()).some((item) => item.kind === "proposal"));
  expect(await host.tasks()).toHaveLength(0);
  const proposal = (await host.inbox()).find((item) => item.kind === "proposal")!;
  if (proposal.kind !== "proposal") throw new Error("No proposal");
  expect(proposal.runId).toBe(request.runId);
  await expect(
    host.acceptProposal(proposal.id, {
      ...proposal.proposal,
      tasks: [...proposal.proposal.tasks, task("extra")],
    }),
  ).rejects.toThrow("ONBOARDING_FIRST_WORK_INVALID");
  expect(await host.tasks()).toHaveLength(0);
  expect((await host.inbox()).some((item) => item.id === proposal.id)).toBe(true);
  await host.acceptProposal(proposal.id, proposal.proposal);
  const receipt = (await host.refreshOnboarding(bench.repo)).state!.firstAcceptedWork!;
  expect(receipt.tasks).toHaveLength(1);
  const saved = (await host.tasks())[0]!;
  expect(saved.id).toBe(receipt.tasks[0]!.id);
  expect(saved.areaId).toBe("core");
  expect(await host.areas()).toEqual(before);
  expect((await host.runs()).filter((run) => run.taskId)).toHaveLength(0);
  const run = await host.dispatch(saved.id, { kind: "agent", id: "ada" }, undefined, bench.repo);
  expect((await host.runs()).find((value) => value.id === run.id)).toMatchObject({
    taskId: saved.id,
    agentId: "ada",
  });
});

test.each([
  { label: "several tasks", tasks: [task("one"), task("two")] },
  { label: "an unknown owner", tasks: [task("one", "missing-owner")] },
])("refuses first-work with $label without silently dropping content", async ({ tasks }) => {
  reply({ areas: [], tasks });
  const host = await openHost(bench, [{ ...ada, role: "coordinator" }]);
  const view = await host.bootstrapOnboarding(
    {
      expectedRevision: null,
      requestId: "invalid",
      agentId: "ada",
      brief: "Check the quick start",
      intent: "first_work",
    },
    bench.repo,
  );
  const runId = view.state!.requests[0]!.runId;
  await waitFor(async () =>
    (await host.runs()).some((run) => run.id === runId && run.outcome === "failed"),
  );
  // plan.propose refused the candidate, so the turn ended without a proposal.
  expect(await host.inbox()).toHaveLength(0);
  expect(await host.tasks()).toHaveLength(0);
  expect((await host.refreshOnboarding(bench.repo)).state!.firstAcceptedWork).toBeNull();
});

test("ordinary project planning still accepts a board with multiple tasks", async () => {
  reply({ areas: [], tasks: [task("one"), task("two")] });
  const host = await openHost(bench, [{ ...ada, role: "coordinator" }]);
  await host.updateProject({ coordinatorId: "ada" });
  await host.proposeTree("ada", "Plan a project board");
  await waitFor(async () => (await host.inbox()).some((item) => item.kind === "proposal"));
  const proposal = (await host.inbox()).find((item) => item.kind === "proposal")!;
  if (proposal.kind !== "proposal") throw new Error("No proposal");
  expect(proposal.proposal.tasks).toHaveLength(2);
  await host.acceptProposal(proposal.id, proposal.proposal);
  expect(await host.tasks()).toHaveLength(2);
});

test("a refused candidate is corrected within the same planning turn", async () => {
  reply({ areas: [], tasks: [task("one", "missing-owner")] }, { areas: [], tasks: [task("one")] });
  const host = await openHost(bench, [{ ...ada, role: "coordinator" }]);
  await host.updateProject({ coordinatorId: "ada" });
  await host.proposeTree("ada", "Plan a project board");
  await waitFor(async () => (await host.runs()).some((run) => run.outcome === "done"));
  const items = await host.inbox();
  expect(items).toHaveLength(1);
  if (items[0]!.kind !== "proposal") throw new Error("No proposal");
  expect(items[0]!.proposal.tasks.map((t) => t.areaId)).toEqual(["core"]);
});

test("first-work owner and task are atomic when a candidate task has an invalid parent", async () => {
  reply({
    areas: [
      {
        id: "first-scope",
        title: "First scope",
        parentId: null,
        owner: null,
        paths: [],
        summary: "A new owner",
        docs: [],
      },
    ],
    tasks: [task("new", "first-scope")],
  });
  const host = await openHost(bench, [{ ...ada, role: "coordinator" }]);
  await host.bootstrapOnboarding(
    {
      expectedRevision: null,
      requestId: "new-owner",
      agentId: "ada",
      brief: "Inspect a first work item",
      intent: "first_work",
    },
    bench.repo,
  );
  await waitFor(async () => (await host.inbox()).some((item) => item.kind === "proposal"));
  const proposal = (await host.inbox()).find((item) => item.kind === "proposal")!;
  if (proposal.kind !== "proposal") throw new Error("No proposal");
  const invalid = {
    ...proposal.proposal,
    tasks: [{ ...proposal.proposal.tasks[0]!, parentId: "missing-parent" }],
  };
  await expect(host.acceptProposal(proposal.id, invalid)).rejects.toThrow();
  expect((await host.areas()).some((area) => area.id === "first-scope")).toBe(false);
  expect(await host.tasks()).toHaveLength(0);
  expect((await host.inbox()).some((item) => item.id === proposal.id)).toBe(true);
  await host.acceptProposal(proposal.id, proposal.proposal);
  expect((await host.areas()).filter((area) => area.id === "first-scope")).toHaveLength(1);
  expect(await host.tasks()).toHaveLength(1);
});

test("a post-commit ledger failure recovers the same first-work objects after restart without overwriting human edits", async () => {
  reply({
    areas: [
      {
        id: "first-scope",
        title: "First scope",
        parentId: null,
        owner: null,
        paths: [],
        summary: "A new owner",
        docs: [],
      },
    ],
    tasks: [task("new", "first-scope")],
  });
  const host = await openHost(bench, [{ ...ada, role: "coordinator" }]);
  await host.bootstrapOnboarding(
    {
      expectedRevision: null,
      requestId: "recover-owner",
      agentId: "ada",
      brief: "Inspect a first work item",
      intent: "first_work",
    },
    bench.repo,
  );
  await waitFor(async () => (await host.inbox()).some((item) => item.kind === "proposal"));
  const proposal = (await host.inbox()).find((item) => item.kind === "proposal")!;
  if (proposal.kind !== "proposal") throw new Error("No proposal");
  const failure = vi
    .spyOn(OnboardingCore.prototype, "recordAccepted")
    .mockRejectedValueOnce(new Error("ledger storage unavailable"));
  await expect(host.acceptProposal(proposal.id, proposal.proposal)).rejects.toThrow(
    "ledger storage unavailable",
  );
  failure.mockRestore();
  const saved = (await host.tasks())[0]!;
  expect((await host.areas()).filter((area) => area.id === "first-scope")).toHaveLength(1);
  expect((await host.readOnboarding(bench.repo)).state!.firstAcceptedWork).toBeNull();
  await host.close(500);

  const reopened = await openHost(bench, [{ ...ada, role: "coordinator" }]);
  const owner = (await reopened.areas()).find((area) => area.id === "first-scope")!;
  await reopened.saveArea({
    ...owner,
    title: "Human-renamed owner",
    summary: "Human notes after the partial receipt",
  });
  await reopened.updateTask(saved.id, { title: "Human-refined work" });
  const before = readFileSync(join(bench.repo, ".work", "nodes.yaml"), "utf8");
  await expect(
    reopened.acceptProposal(proposal.id, {
      ...proposal.proposal,
      tasks: [{ ...proposal.proposal.tasks[0]!, title: "A changed request" }],
    }),
  ).rejects.toThrow("ONBOARDING_ACCEPTANCE_CONFLICT");
  await reopened.acceptProposal(proposal.id, proposal.proposal);
  expect(readFileSync(join(bench.repo, ".work", "nodes.yaml"), "utf8")).toBe(before);
  expect((await reopened.tasks()).map((task) => ({ id: task.id, title: task.title }))).toEqual([
    { id: saved.id, title: "Human-refined work" },
  ]);
  const receipt = (await reopened.readOnboarding(bench.repo)).state!.firstAcceptedWork!;
  expect(receipt.tasks[0]!.id).toBe(saved.id);
  expect(receipt.areas).toEqual([{ id: "first-scope", title: "Human-renamed owner" }]);
  expect(await reopened.inbox()).toHaveLength(0);
});
