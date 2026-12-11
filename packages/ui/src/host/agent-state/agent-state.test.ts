import type {
  AgentActivityGroup,
  AgentActivitySnapshot,
  AgentActivitySummary,
  InboxItem,
  Run,
} from "@align/contracts";
import { expect, test } from "vitest";
import {
  buildAgentStateMap,
  calendarDayOrdinal,
  deriveAgentActivity,
  summarizeActivityWindow,
} from "./index.js";

const asOf = "2026-03-10T16:00:00Z";
const summary: AgentActivitySummary = {
  userRunStarts: 0,
  internalRunStarts: 0,
  userGroups: 0,
  doneTasks: 0,
  userCompletedRuns: 0,
  userFailedRuns: 0,
  userCancelledRuns: 0,
  userInterruptedRuns: 0,
  userDurationMs: 0,
  userDurationCount: 0,
  activeRuns: 0,
  queuedRuns: 0,
  waitingRuns: 0,
  interruptedRuns: 0,
  internalActiveRuns: 0,
  lastStartedAt: null,
};
const run = (extra: Partial<Run> = {}): Run => ({
  id: "run",
  agentId: "agent",
  taskId: "task",
  workspaceId: "workspace",
  model: "",
  effort: "",
  outcome: "running",
  startedAt: "2026-03-10T12:00:00Z",
  endedAt: null,
  summary: null,
  changedFiles: 0,
  lastActivity: "native activity",
  ...extra,
});
const group = (latestRun: Run, extra: Partial<AgentActivityGroup> = {}): AgentActivityGroup => ({
  id: "task:task",
  kind: "task",
  agentIds: [latestRun.agentId],
  conversationId: null,
  task: { id: "task", title: "Real task", status: "running", updatedAt: asOf },
  latestRun,
  liveRuns: latestRun.endedAt === null ? [latestRun] : [],
  runCount: 1,
  startedAt: latestRun.startedAt,
  lastStartedAt: latestRun.startedAt,
  ...extra,
});
const snapshot = (groups: readonly AgentActivityGroup[]): AgentActivitySnapshot => ({
  repoRoot: "/project",
  asOf,
  from: "2026-02-09T00:00:00Z",
  to: asOf,
  timeZone: "UTC",
  agents: [{ agentId: "agent", totalGroups: 99, groups, summary, days: [] }],
  summary,
  days: [],
});
const state = (
  groups: readonly AgentActivityGroup[],
  extra: { archived?: boolean; inbox?: readonly InboxItem[]; status?: "ready" | "error" } = {},
) =>
  buildAgentStateMap({
    agents: [{ id: "agent", runtime: "codex", archived: extra.archived ?? false }],
    runtimes: [{ id: "codex", status: extra.status ?? "ready" }],
    snapshot: snapshot(groups),
    inbox: extra.inbox ?? [],
  }).get("agent")!;

const question = (id: string, runId: string, agentId = "agent"): InboxItem => ({
  id,
  kind: "question",
  agentId,
  runId,
  taskId: null,
  createdAt: asOf,
  title: "Same question title",
  body: "Choose",
  options: ["a", "b"],
});

test("one logical task preserves server history counts and counts only its live execution", () => {
  const live = run();
  const own = state([group(live, { runCount: 12 })]);
  expect(own.totalGroups).toBe(99);
  expect(own.groups[0]?.runCount).toBe(12);
  expect(own.presence.runningCount).toBe(1);
  expect(own.load).toEqual({ kind: "running", run: live });
  expect(own.presence.capacity).toBeNull();
  expect(own.activity.daysSinceCreated).toBeNull();
  expect(own.recentWork).toEqual([]);
});

test("pending questions remain attached to their exact conversation and Agent identities", () => {
  const a = run({ id: "a", conversationId: "a", outcome: "waiting_human" });
  const b = run({
    id: "b",
    conversationId: "b",
    outcome: "waiting_human",
    startedAt: "2026-03-10T13:00:00Z",
  });
  const own = state(
    [
      group(a, { id: "conversation:a", kind: "conversation", conversationId: "a" }),
      group(b, { id: "conversation:b", kind: "conversation", conversationId: "b" }),
    ],
    { inbox: [question("q-a", "a"), question("q-b", "b"), question("other", "a", "other")] },
  );
  expect(own.presence).toMatchObject({ workload: "waiting", waitingCount: 2 });
  expect(own.pending.map((item) => item.id)).toEqual(["q-a", "q-b"]);
  expect(own.groups.map((row) => row.pending.map((item) => item.id))).toEqual([["q-b"], ["q-a"]]);
  expect(own.load).toEqual({ kind: "waiting", run: b });
});

test("archive wins over old active records while CLI readiness and workload stay independent", () => {
  const live = run();
  const archived = state([group(live)], { archived: true });
  expect(archived.presence).toMatchObject({
    availability: "archived",
    workload: "idle",
    runningCount: 0,
  });
  expect(archived.load.kind).toBe("idle");
  expect(archived.activeGroups).toEqual([]);
  expect(state([]).presence).toMatchObject({ availability: "available", workload: "idle" });
  expect(state([group(live)], { status: "error" }).presence).toMatchObject({
    availability: "unavailable",
    workload: "working",
  });
  expect(state([group(run({ queued: true }))]).load.kind).toBe("queued");
});

test("supervision stays separate from recent user work", () => {
  const done = run({ id: "done", outcome: "done", endedAt: asOf });
  const internal = run({ id: "internal", purpose: "supervision" });
  const own = state([
    group(done),
    group(internal, { id: "supervision:agent", kind: "supervision", task: null }),
  ]);
  expect(own.presence.runningCount).toBe(1);
  expect(own.load).toEqual({ kind: "running", run: internal });
  expect(own.internalWork).toHaveLength(1);
  expect(own.recentWork.map((row) => row.id)).toEqual(["task:task"]);
  expect(own.lastTerminal).toBe(done);
});

test("cancellation has no success rate and zero-window summaries have no hidden buckets", () => {
  const past = snapshot([]);
  const activity = buildAgentStateMap({
    agents: [{ id: "agent" }],
    runtimes: [],
    snapshot: {
      ...past,
      asOf: "2026-10-10T16:00:00Z",
      from: "2026-03-01T00:00:00Z",
      to: "2026-04-01T00:00:00Z",
      agents: [
        {
          ...past.agents[0]!,
          days: [{ ...summary, day: "2026-03-10", userRunStarts: 2, userCancelledRuns: 2 }],
        },
      ],
    },
  }).get("agent")!.activity;
  expect(summarizeActivityWindow(activity, 30)).toMatchObject({
    totalRuns: 2,
    totalCancelled: 2,
    successRate: null,
  });
  expect(activity.buckets.at(-1)?.day).toBe("2026-03-31");
  expect(summarizeActivityWindow(activity, 0)).toMatchObject({
    buckets: [],
    totalRuns: 0,
    successRate: null,
    windowDays: 0,
  });
  expect(summarizeActivityWindow(activity, 100).buckets).toHaveLength(30);
});

test("Host calendar days stay adjacent through New York's 23 and 25 hour transitions", () => {
  const zone = "America/New_York";
  expect(
    calendarDayOrdinal("2026-03-09T04:00:00Z", zone)! -
      calendarDayOrdinal("2026-03-08T05:00:00Z", zone)!,
  ).toBe(1);
  expect(
    calendarDayOrdinal("2026-11-02T05:00:00Z", zone)! -
      calendarDayOrdinal("2026-11-01T04:00:00Z", zone)!,
  ).toBe(1);
  const activity = deriveAgentActivity(
    [
      {
        day: "2026-03-08",
        total: 1,
        completed: 1,
        failed: 0,
        cancelled: 0,
        durationMs: 300,
        durationCount: 1,
      },
      {
        day: "2026-03-09",
        total: 2,
        completed: 1,
        failed: 1,
        cancelled: 0,
        durationMs: 600,
        durationCount: 2,
      },
    ],
    Date.parse(asOf),
    zone,
  );
  expect(activity.buckets.slice(-3).map((bucket) => [bucket.day, bucket.total])).toEqual([
    ["2026-03-08", 1],
    ["2026-03-09", 2],
    ["2026-03-10", 0],
  ]);
  expect(summarizeActivityWindow(activity, 3)).toMatchObject({
    totalRuns: 3,
    successRate: 67,
    avgDurationMs: 300,
  });
});
