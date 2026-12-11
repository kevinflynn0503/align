import { expect, test } from "vitest";
import {
  computeAgentActivityHistory,
  computeAgentActivitySnapshot,
  type Agent,
  type Run,
  type Task,
  type AgentActivityHistoryQuery,
} from "@align/contracts";
import { AgentActivityCore } from "./agent-activity.js";

const NOW = "2026-10-10T12:00:00.000Z";
const context = { repoRoot: "/repo", now: NOW };
const agent = (id: string): Agent => ({
  id,
  name: id,
  provider: "codex",
  model: "",
  effort: "",
  instructions: "",
  isolation: "shared",
  archived: false,
});
const task = (id: string, status: Task["status"]): Task => ({
  id,
  title: id,
  goal: "",
  areaId: "area",
  parentId: null,
  assignee: { kind: "agent", id: "a" },
  acceptance: "",
  status,
  createdAt: "2020-01-01T00:00:00Z",
  updatedAt: NOW,
});
const run = (id: string, startedAt = "2026-10-09T08:00:00.000Z", over: Partial<Run> = {}): Run => ({
  id,
  taskId: "",
  agentId: "a",
  workspaceId: "w",
  model: "",
  effort: "",
  outcome: "done",
  startedAt,
  endedAt: startedAt,
  summary: null,
  changedFiles: 0,
  lastActivity: "",
  ...over,
});
const records = (): { agents: Agent[]; tasks: Task[]; runs: Run[] } => ({
  agents: [agent("a"), agent("b")],
  tasks: [],
  runs: [],
});

test("snapshot keeps current execution and Task completion as separate read-only facts", async () => {
  const facts = records();
  facts.tasks = [task("review", "review"), task("accepted", "done")];
  facts.runs = [
    run("old-live", "2020-01-01T00:00:00Z", {
      taskId: "review",
      outcome: "running",
      endedAt: null,
    }),
    run("review-run", undefined, { taskId: "review" }),
    run("accepted-a", undefined, { taskId: "accepted", conversationId: "one" }),
    run("accepted-b", undefined, { taskId: "accepted", conversationId: "two", agentId: "b" }),
    run("chat-one", undefined, { conversationId: "chat-one", outcome: "stopped" }),
    run("chat-two", undefined, { conversationId: "chat-two" }),
    run("internal", undefined, {
      purpose: "supervision",
      taskId: "accepted",
      outcome: "running",
      endedAt: null,
    }),
  ];
  const before = JSON.stringify(facts);
  const core = new AgentActivityCore({
    repoRoot: "/repo",
    agents: async () => facts.agents,
    tasks: async () => facts.tasks,
    runs: () => facts.runs,
    now: () => NOW,
  });
  const snapshot = await core.snapshot({});
  expect(snapshot.summary).toMatchObject({
    userRunStarts: 5,
    internalRunStarts: 1,
    userCompletedRuns: 4,
    userCancelledRuns: 1,
    doneTasks: 1,
    activeRuns: 1,
    internalActiveRuns: 1,
  });
  const own = snapshot.agents.find((row) => row.agentId === "a")!;
  expect(own.groups.find((group) => group.id === "task:review")).toMatchObject({
    task: { status: "review" },
    latestRun: { outcome: "done" },
    runCount: 2,
    liveRuns: [{ id: "old-live" }],
  });
  expect(own.groups.filter((group) => group.kind === "conversation" && !group.task)).toHaveLength(
    2,
  );
  expect(own.groups.find((group) => group.kind === "supervision")?.task).toBeNull();
  expect(snapshot.agents.map((row) => row.summary.doneTasks)).toEqual([1, 1]);
  expect(JSON.stringify(facts)).toBe(before);
});

test("per-Agent groups use that Agent's own latest execution while team history retains participants", () => {
  const facts = records();
  facts.runs = [
    run("a-old", "2020-01-01T00:00:00Z", { conversationId: "shared", outcome: "failed" }),
    run("b-new", undefined, {
      conversationId: "shared",
      agentId: "b",
      outcome: "waiting_human",
      endedAt: null,
    }),
  ];
  const snapshot = computeAgentActivitySnapshot(facts, {}, context);
  expect(snapshot.agents[0]!.groups[0]).toMatchObject({
    latestRun: { id: "a-old", agentId: "a" },
    liveRuns: [],
    runCount: 1,
  });
  expect(snapshot.agents[1]!.groups[0]).toMatchObject({
    latestRun: { id: "b-new", agentId: "b" },
    liveRuns: [{ id: "b-new" }],
    runCount: 1,
  });
  const history = computeAgentActivityHistory(facts, {}, context);
  expect(history.from).toBeNull();
  expect(history.groups).toMatchObject([
    { id: "conversation:shared", agentIds: ["a", "b"], runCount: 2 },
  ]);
  expect(
    computeAgentActivityHistory(facts, { agentIds: ["a"] }, context).groups[0]?.latestRun.id,
  ).toBe("a-old");
});

test("snapshot bounds recent groups without hiding old live work or all-history totals", () => {
  const facts = records();
  facts.runs = Array.from({ length: 14 }, (_, n) =>
    run(`old-${n}`, "2020-01-01T00:00:00Z", { conversationId: String(n) }),
  );
  facts.runs.push(
    run("older-live", "2019-01-01T00:00:00Z", {
      conversationId: "live",
      outcome: "running",
      endedAt: null,
      queued: true,
    }),
  );
  const row = computeAgentActivitySnapshot(facts, {}, context).agents[0]!;
  expect(row.totalGroups).toBe(15);
  expect(row.groups).toHaveLength(11);
  expect(
    row.groups.find((group) => group.id === "conversation:live")?.liveRuns.map((run) => run.id),
  ).toEqual(["older-live"]);
  expect(row.summary).toMatchObject({ userRunStarts: 0, activeRuns: 1, queuedRuns: 1 });
  expect(computeAgentActivityHistory(facts, { limit: 100 }, context).groups).toHaveLength(15);
});

test("history cursor freezes the upper anchor and uses stable date plus identity ordering", () => {
  const facts = records();
  facts.runs = ["a", "b", "c", "d", "e"].map((id) =>
    run(id, "2020-01-01T00:00:00Z", { conversationId: id }),
  );
  const query = { limit: 2, purpose: "all" } as const;
  const first = computeAgentActivityHistory(facts, query, context);
  expect(first.groups.map((group) => group.id)).toEqual(["conversation:a", "conversation:b"]);
  facts.runs.push(
    run("new", "2026-10-10T13:00:00Z", { conversationId: "new" }),
    run("new-c", "2026-10-10T13:30:00Z", { conversationId: "c" }),
  );
  const newer = { ...context, now: "2026-10-10T14:00:00Z" };
  const second = computeAgentActivityHistory(facts, { ...query, cursor: first.nextCursor! }, newer);
  const third = computeAgentActivityHistory(facts, { ...query, cursor: second.nextCursor! }, newer);
  expect([...first.groups, ...second.groups, ...third.groups].map((group) => group.id)).toEqual([
    "conversation:a",
    "conversation:b",
    "conversation:c",
    "conversation:d",
    "conversation:e",
  ]);
  expect(second.groups.find((group) => group.id === "conversation:c")?.latestRun.id).toBe("c");
  expect(second.asOf).toBe(first.asOf);
  expect(second.to).toBe(first.to);
  expect(third.nextCursor).toBeNull();
});

test("history cursors reject changed project, filters, window and page size", () => {
  const facts = records();
  facts.runs = [
    run("one", undefined, { conversationId: "one" }),
    run("two", undefined, { conversationId: "two" }),
  ];
  const page = computeAgentActivityHistory(facts, { limit: 1 }, context);
  const cursor = page.nextCursor!;
  for (const over of [
    { agentIds: ["a"] },
    { purpose: "all" as const },
    { limit: 2 },
    { timeZone: "America/New_York" },
    { from: "2020-01-01" },
    { to: "2026-10-10T11:00:00Z" },
  ]) {
    expect(() =>
      computeAgentActivityHistory(facts, { limit: 1, ...over, cursor }, context),
    ).toThrow();
  }
  expect(() =>
    computeAgentActivityHistory(facts, { limit: 1, cursor }, { ...context, repoRoot: "/other" }),
  ).toThrow();
  expect(() => computeAgentActivityHistory(facts, { cursor: "malformed" }, context)).toThrow();
  facts.runs = facts.runs.filter(
    (run) => `conversation:${run.conversationId}` !== page.groups[0]!.id,
  );
  expect(() => computeAgentActivityHistory(facts, { limit: 1, cursor }, context)).toThrow();
});

test("calendar buckets honor DST and exact half-open instant boundaries", () => {
  const facts = records();
  facts.runs = [
    run("before", "2026-11-01T03:59:59Z"),
    run("at-from", "2026-11-01T04:00:00Z"),
    run("first-130", "2026-11-01T05:30:00Z"),
    run("second-130", "2026-11-01T06:30:00Z"),
    run("next-day", "2026-11-02T05:00:00Z"),
    run("at-to", "2026-11-03T05:00:00Z"),
  ].map((value) => ({ ...value, conversationId: value.id }));
  const query = {
    from: "2026-11-01T04:00:00Z",
    to: "2026-11-03T05:00:00Z",
    timeZone: "America/New_York",
  };
  const snapshot = computeAgentActivitySnapshot(facts, query, {
    ...context,
    now: "2026-11-03T06:00:00Z",
  });
  expect(snapshot.days.map((day) => [day.day, day.userRunStarts])).toEqual([
    ["2026-11-01", 3],
    ["2026-11-02", 1],
  ]);
  expect(snapshot.summary.userRunStarts).toBe(4);
  expect(
    computeAgentActivityHistory(facts, query, {
      ...context,
      now: "2026-11-03T06:00:00Z",
    })
      .groups.map((group) => group.latestRun.id)
      .sort(),
  ).toEqual(["at-from", "first-130", "next-day", "second-130"]);
});

test("ordinary task retries group once and supervision never enters user completion counters", () => {
  const facts = records();
  facts.tasks = [task("accepted", "done")];
  facts.runs = [
    run("retry-one", undefined, { taskId: "accepted", outcome: "failed" }),
    run("retry-two", undefined, { taskId: "accepted" }),
    run("supervision-one", undefined, {
      taskId: "accepted",
      purpose: "supervision",
      conversationId: "internal-one",
    }),
    run("supervision-two", undefined, { purpose: "supervision", conversationId: "internal-two" }),
  ];
  const history = computeAgentActivityHistory(facts, { purpose: "all" }, context);
  expect(history.groups.map((group) => [group.id, group.runCount]).sort()).toEqual([
    ["supervision:a", 2],
    ["task:accepted", 2],
  ]);
  const snapshot = computeAgentActivitySnapshot(facts, {}, context);
  expect(snapshot.summary).toMatchObject({
    userRunStarts: 2,
    userCompletedRuns: 1,
    userFailedRuns: 1,
    internalRunStarts: 2,
    userGroups: 1,
    doneTasks: 1,
  });
});

test("queries validate dates, zones and bounds while all-history remains accessible", () => {
  const facts = records();
  facts.runs = [run("old", "2020-01-01T00:00:00Z")];
  for (const query of [
    { from: "2026-02-30" },
    { to: "yesterday" },
    { from: "2026-10-11" },
    { from: "2020-01-01", to: "2021-02-01" },
    { timeZone: "Invalid/Zone" },
  ]) {
    expect(() => computeAgentActivitySnapshot(facts, query, context)).toThrow();
  }
  for (const limit of [0, -1, 1.5, 101, NaN])
    expect(() => computeAgentActivityHistory(facts, { limit }, context)).toThrow();
  expect(
    computeAgentActivityHistory(facts, { from: "2020-01-01", to: "2026-10-10" }, context).groups,
  ).toHaveLength(1);
  expect(computeAgentActivitySnapshot(facts, { agentIds: [] }, context).agents).toEqual([]);
  expect(() =>
    computeAgentActivityHistory(
      facts,
      { agentIds: Array.from({ length: 100 }, (_, i) => `${i}-${"a".repeat(490)}`) },
      context,
    ),
  ).toThrow();
  const cancelled = computeAgentActivitySnapshot(
    { ...facts, runs: [run("cancelled", undefined, { outcome: "stopped" })] },
    {},
    context,
  );
  expect(cancelled.summary.userCompletedRuns + cancelled.summary.userFailedRuns).toBe(0);
  expect(cancelled.summary.userCancelledRuns).toBe(1);
  expect(() =>
    computeAgentActivityHistory(
      facts,
      { purpose: "invalid" } as unknown as AgentActivityHistoryQuery,
      context,
    ),
  ).toThrow();
});

test("history anchors before asynchronous source reads so a concurrent turn cannot hide an old group", async () => {
  const facts = records();
  facts.runs = [
    run("old-a", "2026-10-09T00:00:00Z", { taskId: "a" }),
    run("old-b", "2026-10-08T00:00:00Z", { taskId: "b" }),
  ];
  let now = NOW,
    inserted = false;
  const core = new AgentActivityCore({
    repoRoot: "/repo",
    now: () => now,
    agents: async () => {
      await Promise.resolve();
      if (!inserted) {
        inserted = true;
        now = "2026-10-10T12:00:02.000Z";
        facts.runs.push(run("new-b", "2026-10-10T12:00:01.000Z", { taskId: "b" }));
      }
      return facts.agents;
    },
    tasks: () => facts.tasks,
    runs: () => [...facts.runs],
  });
  const first = await core.history({ limit: 1 });
  const second = await core.history({ limit: 1, cursor: first.nextCursor! });
  expect(first.groups.map((group) => group.latestRun.id)).toEqual(["old-a"]);
  expect(second.groups.map((group) => group.latestRun.id)).toEqual(["old-b"]);
  expect(second.nextCursor).toBeNull();
});
