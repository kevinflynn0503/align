import type {
  InboxItem,
  Project,
  Review,
  Run,
  Task,
  TimelineEvent,
  Workspace,
} from "@align/contracts";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import {
  type ExecutionInputReadback,
  SupervisionSnapshots,
  type SupervisionDeliveryReceipt,
  type SupervisionSnapshotDeps,
} from "./snapshot.js";
import { describeSupervision } from "./message.js";

let directory: string;
let task: Task;
let runs: Run[];
let workspace: Workspace;
let now: Date;
let input: ExecutionInputReadback;
let inbox: InboxItem[];
let reviews: Review[];
let events: TimelineEvent[];

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const project: Project = {
  id: "project",
  name: "Project",
  repoRoot: "/repo",
  checks: ["pnpm test"],
  defaultProvider: "codex",
  coordinatorId: "front",
  language: "zh",
};

const deps = (): SupervisionSnapshotDeps => ({
  project: async () => project,
  tasks: async () => [task],
  runs: () => runs,
  workspaces: () => (runs.length ? [workspace] : []),
  inbox: () => inbox,
  reviews: () => reviews,
  history: () => events,
  conversations: async () => [],
  results: async () => [],
  materials: async () => ({
    workId: task.id,
    revision: task.inputRevision!,
    refs: [],
    adoptions: [],
  }),
  materialVersions: async () => [],
  executionInput: async () => input,
  now: () => now,
  quietAfterMs: 60_000,
});

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "align-supervision-"));
  now = new Date("2026-09-12T12:00:00.000Z");
  task = {
    id: "work",
    title: "Supervise me",
    areaId: "core",
    parentId: null,
    status: "todo",
    assignee: { kind: "agent", id: "worker" },
    acceptance: "done",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    inputRevision: digest("work-v1"),
  };
  runs = [];
  workspace = {
    id: "workspace",
    kind: "worktree",
    path: "/repo-worktree",
    branch: "agent/work",
    baseCommit: digest("base"),
    dirty: false,
    taskId: task.id,
    setupPhase: "ready",
  };
  input = {
    status: "current",
    recordedBasis: digest("basis"),
    currentBasis: digest("basis"),
    stale: false,
    components: null,
    recordedComponents: null,
  };
  inbox = [];
  reviews = [];
  events = [];
});

afterEach(() => rm(directory, { recursive: true, force: true }));

it("reads no Run as not started and persists meaningful delivery dedupe across restart", async () => {
  const receipts = new Map<string, SupervisionDeliveryReceipt>();
  let messages = 0;
  const publish = async (plan: { deliveryId: string }) => {
    messages += 1;
    const receipt = {
      deliveryId: plan.deliveryId,
      runId: "supervision",
      messageId: "message",
      wakeOutcome: "started" as const,
    };
    receipts.set(plan.deliveryId, receipt);
    return receipt;
  };
  const readback = async (id: string) => receipts.get(id) ?? null;
  const first = new SupervisionSnapshots(directory, deps());
  expect((await first.inspect(task.id)).snapshot.state).toBe("not_started");
  expect(await first.deliver(task.id, "front", () => "snapshot", publish, readback)).toBe(true);
  expect((await first.inspect(task.id)).pendingUpdate).toBeNull();
  const reopened = new SupervisionSnapshots(directory, deps());
  expect(await reopened.deliver(task.id, "front", () => "snapshot", publish, readback)).toBe(false);
  expect(messages).toBe(1);
});

it("keeps file-managed work completion separate from the absence of a Host Run", async () => {
  task = {
    ...task,
    status: "done",
    workState: "done",
    result: { summary: "外部任务已验收", checks: [{ name: "gate", status: "failed" }] },
  };
  const snapshots = new SupervisionSnapshots(directory, deps());
  const completed = await snapshots.inspect(task.id);
  expect(completed.snapshot).toMatchObject({
    state: "not_started",
    workStatus: "done",
    latestRun: null,
  });
  expect(completed.snapshot.evidence).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: `result:work:${task.id}` })]),
  );
  expect(completed.snapshot.workChecks).toEqual([
    expect.objectContaining({ command: "gate", source: "work_result", status: "failed" }),
  ]);
  expect(completed.snapshot.handoff.remainingEvidenceIds).toContain(
    `work-result-check:${task.id}:0`,
  );
  expect(completed.snapshot.handoff.completedEvidenceIds).not.toContain(`result:work:${task.id}`);
  expect(describeSupervision(completed, "zh")).toContain("gate=failed");
  expect(await snapshots.bootstrap(task.id, false)).toBe(false);
  expect((await snapshots.inspect(task.id)).pendingUpdate).toBeNull();
  task = {
    ...task,
    result: { summary: "外部任务已验收", checks: [{ name: "gate", status: "passed" }] },
  };
  const checkChanged = await snapshots.inspect(task.id);
  expect(checkChanged.snapshot.workRevision).toBe(completed.snapshot.workRevision);
  expect(checkChanged.pendingUpdate?.changes).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: "work_result" })]),
  );
  task = {
    ...task,
    workState: "blocked",
    result: { summary: "外部任务已验收", checks: [{ name: "gate", status: "failed" }] },
  };
  const statusChanged = await snapshots.inspect(task.id);
  expect(statusChanged.pendingUpdate?.changes).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: "work_status" })]),
  );
  task = { ...task, result: { summary: "没有正式检查", checks: [] } };
  const empty = await snapshots.inspect(task.id);
  expect(empty.snapshot.workChecks).toEqual([]);
  expect(describeSupervision(empty, "zh")).not.toContain("正式结果检查");
});

it("keeps human wait, failure, cancellation, stop, finish and review distinct", async () => {
  const base: Run = {
    id: "run",
    taskId: task.id,
    agentId: "worker",
    workspaceId: workspace.id,
    model: "m",
    effort: "high",
    outcome: "running",
    startedAt: now.toISOString(),
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: now.toISOString(),
  };
  const snapshot = async () =>
    (await new SupervisionSnapshots(directory, deps()).inspect(task.id)).snapshot;
  const read = async () => (await snapshot()).state;
  runs = [base];
  expect((await snapshot()).handoff.remainingEvidenceIds).toContain("run:run");
  events = [
    { kind: "usage", at: now.toISOString(), inputTokens: 10, outputTokens: 5, costUsd: 1 },
    { kind: "usage", at: now.toISOString(), inputTokens: 20, outputTokens: 8, costUsd: 2 },
  ];
  expect((await snapshot()).recordedCostUsd).toBeNull();
  events = [];
  runs = [{ ...base, outcome: "waiting_human" }];
  inbox = [
    {
      id: "question",
      kind: "question",
      runId: "run",
      taskId: task.id,
      agentId: "worker",
      createdAt: now.toISOString(),
      title: "Question",
      body: "Which?",
      options: [],
    },
  ];
  expect(await read()).toBe("waiting_human");
  inbox = [];
  runs = [{ ...base, outcome: "failed", endedAt: now.toISOString() }];
  expect(await read()).toBe("failed");
  runs = [{ ...base, outcome: "stopped", endedAt: now.toISOString() }];
  events = [
    {
      kind: "turn",
      phase: "stopped",
      stopReason: "cancelled",
      turnId: "turn",
      at: now.toISOString(),
    },
  ];
  expect(await read()).toBe("cancelled");
  events = [];
  expect(await read()).toBe("stopped");
  runs = [{ ...base, outcome: "done", endedAt: now.toISOString() }];
  expect(await read()).toBe("done");
  reviews = [
    {
      runId: "run",
      taskId: task.id,
      files: [],
      checks: [{ command: "pnpm test", exitCode: 0, tail: "passed" }],
      decision: "pending",
      rejectReason: null,
      decidedAt: null,
    },
  ];
  expect(await read()).toBe("review");
  expect((await snapshot()).handoff.remainingEvidenceIds).toContain("review:run");
  expect((await snapshot()).handoff.completedEvidenceIds).not.toContain("review:run");
  reviews = [{ ...reviews[0]!, decision: "merged", decidedAt: now.toISOString() }];
  expect((await snapshot()).handoff.completedEvidenceIds).toContain("review:run");
});

it("ignores ordinary timeline noise, then reports quiet and changed execution direction", async () => {
  runs = [
    {
      id: "run",
      taskId: task.id,
      agentId: "worker",
      workspaceId: workspace.id,
      model: "m",
      effort: "high",
      outcome: "running",
      startedAt: now.toISOString(),
      endedAt: null,
      summary: null,
      changedFiles: 0,
      lastActivity: now.toISOString(),
    },
  ];
  const receipts = new Map<string, SupervisionDeliveryReceipt>();
  const publish = async (plan: { deliveryId: string }) => {
    const receipt = {
      deliveryId: plan.deliveryId,
      runId: "supervision",
      messageId: plan.deliveryId,
      wakeOutcome: "started" as const,
    };
    receipts.set(plan.deliveryId, receipt);
    return receipt;
  };
  const snapshots = new SupervisionSnapshots(directory, deps());
  const readback = async (id: string) => receipts.get(id) ?? null;
  await snapshots.deliver(task.id, "front", () => "running", publish, readback);
  runs[0] = { ...runs[0]!, lastActivity: "2026-09-12T12:00:20.000Z" };
  now = new Date("2026-09-12T12:00:30.000Z");
  expect((await snapshots.inspect(task.id)).pendingUpdate).toBeNull();
  now = new Date("2026-09-12T12:02:00.000Z");
  expect((await snapshots.inspect(task.id)).snapshot.state).toBe("quiet");
  await snapshots.deliver(task.id, "front", () => "quiet", publish, readback);
  task = { ...task, title: "New direction", inputRevision: digest("work-v2") };
  const recorded = {
    workRevision: digest("work-v1"),
    dependencyRevisions: [],
    checksRevision: digest("checks"),
    materialRevisions: [{ path: ".work/context.md", revision: digest("material-v1") }],
    scopeRevisions: [{ id: "core", revision: digest("scope-v1") }],
  };
  input = {
    ...input,
    status: "stale",
    stale: true,
    currentBasis: digest("basis-v2"),
    recordedComponents: recorded,
    components: {
      ...recorded,
      workRevision: digest("work-v2"),
      materialRevisions: [{ path: ".work/context.md", revision: digest("material-v2") }],
      scopeRevisions: [{ id: "core", revision: digest("scope-v2") }],
    },
  };
  const changed = await snapshots.inspect(task.id);
  expect(changed.snapshot.state).toBe("stale");
  expect(changed.pendingUpdate?.changes.map((item) => item.kind)).toContain("work");
  expect(changed.pendingUpdate?.changes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "material", id: ".work/context.md" }),
      expect.objectContaining({ kind: "scope", id: "core" }),
    ]),
  );
  expect(changed.snapshot.handoff).toMatchObject({ branch: "agent/work", path: "/repo-worktree" });
  await snapshots.deliver(task.id, "front", () => "changed", publish, readback);
  runs[0] = { ...runs[0]!, summary: "new verified fact" };
  const later = await snapshots.inspect(task.id);
  expect(later.pendingUpdate?.changes.map((item) => item.kind)).toContain("fact");
  expect(later.pendingUpdate?.changes.map((item) => item.kind)).not.toContain("material");
  expect(later.pendingUpdate?.changes.map((item) => item.kind)).not.toContain("scope");
});

it("locates recorded input differences on the first catch-up of an already stale Run", async () => {
  runs = [
    {
      id: "run",
      taskId: task.id,
      agentId: "worker",
      workspaceId: workspace.id,
      model: "m",
      effort: "high",
      outcome: "done",
      startedAt: now.toISOString(),
      endedAt: now.toISOString(),
      summary: "done",
      changedFiles: 1,
      lastActivity: now.toISOString(),
    },
  ];
  const before = {
    workRevision: digest("old-work"),
    dependencyRevisions: [],
    checksRevision: digest("old-checks"),
    materialRevisions: [{ path: "scope.md", revision: digest("old-material") }],
    scopeRevisions: [{ id: "core", revision: digest("old-scope") }],
  };
  input = {
    status: "stale",
    recordedBasis: digest("old"),
    currentBasis: digest("new"),
    stale: true,
    recordedComponents: before,
    components: {
      ...before,
      workRevision: digest("new-work"),
      checksRevision: digest("new-checks"),
      materialRevisions: [{ path: "scope.md", revision: digest("new-material") }],
      scopeRevisions: [{ id: "core", revision: digest("new-scope") }],
    },
  };
  const first = await new SupervisionSnapshots(directory, deps()).inspect(task.id);
  expect(first.pendingUpdate?.changes.map((item) => item.kind)).toEqual(
    expect.arrayContaining(["work", "checks", "material", "scope"]),
  );
});

it("reports empty-set additions and removals once, then omits them from later facts", async () => {
  runs = [
    {
      id: "run",
      taskId: task.id,
      agentId: "worker",
      workspaceId: workspace.id,
      model: "m",
      effort: "high",
      outcome: "running",
      startedAt: now.toISOString(),
      endedAt: null,
      summary: null,
      changedFiles: 0,
      lastActivity: now.toISOString(),
    },
  ];
  const base = {
    workRevision: digest("work"),
    dependencyRevisions: [],
    checksRevision: digest("checks"),
    materialRevisions: [],
    scopeRevisions: [],
  };
  input = {
    status: "current",
    recordedBasis: digest("basis"),
    currentBasis: digest("basis"),
    stale: false,
    recordedComponents: base,
    components: base,
  };
  const receipts = new Map<string, SupervisionDeliveryReceipt>();
  const publish = async (plan: { deliveryId: string }) => {
    const receipt = {
      deliveryId: plan.deliveryId,
      runId: "supervision",
      messageId: plan.deliveryId,
      wakeOutcome: "started" as const,
    };
    receipts.set(plan.deliveryId, receipt);
    return receipt;
  };
  const readback = async (id: string) => receipts.get(id) ?? null;
  const snapshots = new SupervisionSnapshots(directory, deps());
  await snapshots.deliver(task.id, "front", () => "initial", publish, readback);
  input = {
    ...input,
    status: "stale",
    stale: true,
    currentBasis: digest("added"),
    components: {
      ...base,
      materialRevisions: [{ path: "new.md", revision: digest("new") }],
      scopeRevisions: [{ id: "new-scope", revision: digest("scope") }],
    },
  };
  const added = await snapshots.inspect(task.id);
  expect(added.pendingUpdate?.changes.map((item) => `${item.kind}:${item.id}`)).toEqual(
    expect.arrayContaining(["material:new.md", "scope:new-scope"]),
  );
  await snapshots.deliver(task.id, "front", () => "added", publish, readback);
  input = { ...input, currentBasis: digest("removed"), components: base };
  const removed = await snapshots.inspect(task.id);
  expect(removed.pendingUpdate?.changes.map((item) => `${item.kind}:${item.id}`)).toEqual(
    expect.arrayContaining(["material:new.md", "scope:new-scope"]),
  );
  await snapshots.deliver(task.id, "front", () => "removed", publish, readback);
  runs[0] = { ...runs[0]!, summary: "another fact" };
  const later = await snapshots.inspect(task.id);
  expect(later.pendingUpdate?.changes.map((item) => item.kind)).not.toContain("material");
  expect(later.pendingUpdate?.changes.map((item) => item.kind)).not.toContain("scope");
});

it("recovers a lost callback reply without saving another supervision message", async () => {
  const receipts = new Map<string, SupervisionDeliveryReceipt>();
  let messages = 0;
  const publish = async (plan: { deliveryId: string }) => {
    if (!receipts.has(plan.deliveryId)) messages += 1;
    receipts.set(plan.deliveryId, {
      deliveryId: plan.deliveryId,
      runId: "run",
      messageId: "stored",
      wakeOutcome: "started",
    });
    throw new Error("reply lost");
  };
  const readback = async (id: string) => receipts.get(id) ?? null;
  const snapshots = new SupervisionSnapshots(directory, deps());
  await expect(
    snapshots.deliver(task.id, "front", () => "message", publish, readback),
  ).resolves.toBe(true);
  await expect(
    snapshots.deliver(task.id, "front", () => "message", publish, readback),
  ).resolves.toBe(false);
  expect(messages).toBe(1);
});

it("supersedes an unaccepted pending plan with one fresh readback", async () => {
  const receipts = new Map<string, SupervisionDeliveryReceipt>();
  const accepted: string[] = [];
  let available = false;
  const publish = async (plan: { deliveryId: string; snapshotRevision: string }) => {
    if (!available) throw new Error("coordinator busy");
    accepted.push(plan.snapshotRevision);
    const receipt = {
      deliveryId: plan.deliveryId,
      runId: "supervision",
      messageId: plan.deliveryId,
      wakeOutcome: "started" as const,
    };
    receipts.set(plan.deliveryId, receipt);
    return receipt;
  };
  const readback = async (id: string) => receipts.get(id) ?? null;
  const snapshots = new SupervisionSnapshots(directory, deps());
  await expect(
    snapshots.deliver(task.id, "front", (value) => value.snapshot.workRevision, publish, readback),
  ).rejects.toThrow("durable readback");
  task = { ...task, title: "Fresh direction", inputRevision: digest("fresh") };
  available = true;
  await snapshots.deliver(
    task.id,
    "front",
    (value) => value.snapshot.workRevision,
    publish,
    readback,
  );
  expect(accepted).toEqual([(await snapshots.inspect(task.id)).snapshot.digest]);
});

it("retries a failed wake with the same stored message identity", async () => {
  const receipts = new Map<string, SupervisionDeliveryReceipt>();
  let messages = 0;
  let attempts = 0;
  const publish = async (plan: { deliveryId: string }) => {
    attempts += 1;
    if (!receipts.has(plan.deliveryId)) messages += 1;
    const receipt = {
      deliveryId: plan.deliveryId,
      runId: "run",
      messageId: "stored",
      wakeOutcome: (attempts === 1 ? "failed" : "started") as "failed" | "started",
    };
    receipts.set(plan.deliveryId, receipt);
    return receipt;
  };
  const readback = async (id: string) => receipts.get(id) ?? null;
  const snapshots = new SupervisionSnapshots(directory, deps());
  await snapshots.deliver(task.id, "front", () => "message", publish, readback);
  await snapshots.deliver(task.id, "front", () => "message", publish, readback);
  await snapshots.deliver(task.id, "front", () => "message", publish, readback);
  expect({ attempts, messages }).toEqual({ attempts: 2, messages: 1 });
});

it("recovers after the wake succeeded but the local delivery receipt could not be written", async () => {
  const receipts = new Map<string, SupervisionDeliveryReceipt>();
  let messages = 0;
  let blocked = true;
  const publish = async (plan: { deliveryId: string }) => {
    messages += receipts.has(plan.deliveryId) ? 0 : 1;
    const receipt = {
      deliveryId: plan.deliveryId,
      runId: "run",
      messageId: "stored",
      wakeOutcome: "started" as const,
    };
    receipts.set(plan.deliveryId, receipt);
    return receipt;
  };
  const readback = async (id: string) => {
    if (blocked) {
      const work = digest(JSON.stringify(task.id)).slice(0, 32);
      await mkdir(join(directory, "supervision", work, "receipts", `${id}.json`), {
        recursive: true,
      });
    }
    return receipts.get(id) ?? null;
  };
  const first = new SupervisionSnapshots(directory, deps());
  await expect(
    first.deliver(task.id, "front", () => "message", publish, readback),
  ).rejects.toThrow();
  const work = digest(JSON.stringify(task.id)).slice(0, 32);
  await rm(join(directory, "supervision", work, "receipts"), { recursive: true, force: true });
  task = { ...task, title: "New after accepted A", inputRevision: digest("after-a") };
  blocked = false;
  const reopened = new SupervisionSnapshots(directory, deps());
  await expect(
    reopened.deliver(task.id, "front", () => "message", publish, readback),
  ).resolves.toBe(true);
  expect(messages).toBe(2);
});
