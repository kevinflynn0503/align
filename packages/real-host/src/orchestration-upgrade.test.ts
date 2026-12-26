import { type Area, type GlobalMemoryItem, type Task } from "@align/contracts";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ASK_MARKER } from "./fake-clis.fixture.js";
import {
  ada,
  makeBench,
  openHost,
  runOf,
  taskStatus,
  waitFor,
  type Bench,
} from "./coordination/engine/host.fixture.js";
import { selectRelevantMemories } from "./coordination/engine/input.js";
import { RunQueue } from "./coordination/engine/queue.js";
import { freshRun } from "./coordination/engine/recover.js";
import { assemblePrompt } from "./coordination/prompt/assemble.js";
import { BUILTIN_SKILL_IDS, builtinSkillIdsForTurn } from "./coordination/skill/builtins.js";
import { SupervisionLoop } from "./coordination/supervision/loop.js";
import { createRegistry } from "./coordination/tools/commands/index.js";
import type { CommandContext } from "./coordination/tools/registry.js";
import { stubHost } from "./coordination/tools/stub-host.fixture.js";
import { RunStore } from "./work/run-store.js";
import { sessionScopeOf } from "./work/session-scope.js";

const dirs: string[] = [];
const benches: Bench[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const bench of benches.splice(0)) await bench.dispose();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

describe("orchestration upgrade", () => {
  it("computes 3-tier hierarchical session scopes", () => {
    expect(
      sessionScopeOf({
        taskId: "t-1",
        channelId: "c-1",
        conversationId: "q-1",
        workspaceId: "w-1",
      }),
    ).toBe("task:t-1");
    expect(sessionScopeOf({ taskId: "", channelId: "c-1", workspaceId: "" })).toBe("channel:c-1");
    expect(sessionScopeOf({ taskId: "", conversationId: "q-1", workspaceId: "w-1" })).toBe(
      "conversation:q-1\u0001w-1",
    );
    expect(sessionScopeOf({ taskId: "", workspaceId: "" })).toBe("project:root");
    expect(sessionScopeOf({ taskId: "", workspaceId: "w-2" })).toBe("project:w-2");
  });

  it("enforces two-level repo and per-profile concurrency in RunQueue", () => {
    const started: string[] = [];
    const queue = new RunQueue(() => 3);
    expect(queue.admit("r1", () => started.push("r1"), { id: "ada", limit: 1 })).toBe(0);
    expect(queue.admit("r2", () => started.push("r2"), { id: "ada", limit: 1 })).toBeGreaterThan(0);
    // Bob is not head-of-line blocked by Ada's per-profile queue.
    expect(queue.admit("r3", () => started.push("r3"), { id: "bob", limit: 2 })).toBe(0);
    expect(queue.admit("r4", () => started.push("r4"), { id: "bob", limit: 2 })).toBe(0);
    // Repo limit (3) is now full.
    expect(queue.admit("r5", () => started.push("r5"), { id: "carol", limit: 1 })).toBeGreaterThan(
      0,
    );
    expect(started).toEqual(["r1", "r3", "r4"]);

    // Releasing Bob frees a repo slot, but Ada is still at 1, so Carol starts ahead of r2.
    queue.release("r3");
    expect(started).toEqual(["r1", "r3", "r4", "r5"]);

    // Releasing Ada frees Ada's profile slot and a repo slot -> r2 starts.
    queue.release("r1");
    expect(started).toEqual(["r1", "r3", "r4", "r5", "r2"]);
  });

  it("persists maxConcurrent, queues 2nd task for same profile, and releases board claims on finish", async () => {
    const bench = makeBench();
    benches.push(bench);
    const host = await openHost(bench, [{ ...ada, maxConcurrent: 1 }]);
    expect((await host.agents())[0]?.maxConcurrent).toBe(1);
    expect(readFileSync(join(bench.repo, ".work", "agents.yaml"), "utf8")).toContain(
      "maxConcurrent: 1",
    );

    const t1 = await host.createTask({ title: `First ${ASK_MARKER}`, areaId: "core" });
    const t2 = await host.createTask({ title: "Second", areaId: "core" });
    const r1 = await host.dispatch(t1.id, { kind: "agent", id: "ada" });
    await waitFor(async () => (await host.inbox()).length === 1);

    await host.claimBoardPaths({
      runId: r1.id,
      taskId: t1.id,
      agentId: "ada",
      channelId: "core",
      paths: ["src/a.ts"],
    });
    expect(await host.boardClaims("core")).toHaveLength(1);

    // 2nd task for same profile queues cleanly instead of throwing agentBusy.
    const r2 = await host.dispatch(t2.id, { kind: "agent", id: "ada" });
    expect((await runOf(host, r2.id))?.queued).toBe(true);

    await host.resolveInbox((await host.inbox())[0]!.id, "go");
    await waitFor(async () => (await taskStatus(host, t1.id)) === "review");
    await waitFor(async () => (await taskStatus(host, t2.id)) === "review");
    expect(await host.boardClaims("core")).toEqual([]);
    await host.close();
  });

  it("records committed ownership and completion once, with immutable recipients and task filtering", async () => {
    const bench = makeBench();
    benches.push(bench);
    const host = await openHost(bench, [ada, { ...ada, id: "bob", name: "Bob" }]);
    const task = await host.createTask({
      title: "Timeline",
      areaId: "core",
      assignee: { kind: "agent", id: "ada" },
    });
    const child = await host.createTask({
      title: "Branch",
      areaId: "core",
      parentId: task.id,
      assignee: { kind: "agent", id: "ada" },
    });
    const read = async () => (await host.boardEntries({ taskId: child.id })).entries;
    await host.updateTask(child.id, { assignee: { kind: "agent", id: "bob" } });
    await host.updateTask(child.id, { status: "review" });
    expect((await read()).some((e) => e.kind === "completed")).toBe(false);
    await host.updateTask(child.id, { status: "done" });
    await host.updateTask(child.id, { title: "Renamed" });
    await host.updateTask(child.id, { status: "todo", assignee: { kind: "agent", id: "ada" } });
    const events = await read();
    expect(events.map((e) => e.kind)).toEqual(["handoff", "handoff", "completed", "handoff"]);
    expect(events[1]?.transition).toMatchObject({
      from: { id: "ada" },
      to: { id: "bob" },
      parentTaskId: task.id,
    });
    expect(events[2]?.transition?.to?.id).toBe("bob");
    expect(events.every((e) => e.taskId === child.id && e.scopeId === "core")).toBe(true);
    const note = { scopeType: "task" as const, scopeId: child.id, summary: "Background activity" };
    await host.postBoardEntry({ ...note, kind: "progress" });
    await host.close();
    const reopened = await openHost(bench);
    const recent = await reopened.boardEntries({
      taskId: child.id,
      excludeProgress: true,
      limit: 2,
    });
    expect(recent.entries).toEqual(events.slice(-2));
    const legacy = await reopened.postBoardEntry({ ...note, kind: "handoff" });
    expect((await reopened.boardEntries({ taskId: child.id, limit: 1 })).entries).toEqual([legacy]);
    expect(legacy.transition).toBeUndefined();
    await reopened.close();
  });

  it("handles task.update, auto-handoff, board.* and memory.*", async () => {
    const state = tempDir("align-tools-");
    const store = new RunStore("/repo", state);
    await store.load();
    const registry = createRegistry();
    const memories: GlobalMemoryItem[] = [];
    const tasks: Task[] = [
      {
        id: "t-1",
        title: "Worker Task",
        areaId: "ch-api",
        parentId: null,
        status: "running",
        assignee: { kind: "agent", id: "ada" },
        acceptance: "",
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "t-2",
        title: "Peer Task",
        areaId: "ch-api",
        parentId: null,
        status: "todo",
        assignee: { kind: "agent", id: "bob" },
        acceptance: "",
        createdAt: "",
        updatedAt: "",
      },
    ];
    const makeCtx = (caller: "run" | "user"): CommandContext => ({
      runId: caller === "user" ? null : "run-1",
      agentId: "ada",
      taskId: "t-1",
      agentName: "Ada",
      language: "en",
      project: {
        id: "proj",
        name: "proj",
        repoRoot: "/repo",
        checks: [],
        defaultProvider: "codex",
        coordinatorId: null,
        language: "en",
      },
      deps: {
        store,
        bridge: {
          ask: async () => ({ kind: "question" as const, answer: "" }),
          declareSummary: () => undefined,
          guardSend: () => null,
          recordSend: () => undefined,
          url: () => "http://127.0.0.1:1",
        },
        host: stubHost({
          taskList: tasks,
          updateTask: async (id, patch) => {
            const found = tasks.find((t) => t.id === id)!;
            return { ...found, ...patch };
          },
          globalMemories: async () => memories,
          saveGlobalMemory: async (input) => {
            const item: GlobalMemoryItem = {
              id: `mem-${memories.length + 1}`,
              title: input.title,
              body: input.body,
              ...(input.channelTag ? { channelTag: input.channelTag } : {}),
              updatedAt: new Date().toISOString(),
            };
            memories.push(item);
            return item;
          },
        }),
      },
    });

    // A run cannot bypass review by setting done or review itself, but may move tasks between
    // running and waiting; task.done posts a candidate handoff, not a committed completion.
    for (const status of ["done", "review"])
      await expect(
        registry.run(makeCtx("run"), "task.update", { id: "t-1", status }),
      ).rejects.toMatchObject({ code: "use_task_done" });
    await registry.run(makeCtx("run"), "task.update", { id: "t-1", status: "waiting" });
    await registry.run(makeCtx("run"), "task.done", { summary: "candidate" });
    await registry.run(makeCtx("user"), "task.update", { id: "t-1", status: "done" });
    await expect(
      registry.run(makeCtx("run"), "task.update", { id: "t-2", status: "review" }),
    ).rejects.toMatchObject({ code: "use_task_done" });

    await registry.run(makeCtx("run"), "board.claim", { paths: ["src/api/**"] });
    await registry.run(makeCtx("run"), "board.post", {
      summary: "API contract frozen",
      kind: "decision",
      refs: ["src/api/schema.ts"],
    });
    const read = (await registry.run(makeCtx("run"), "board.read", {
      scopeType: "channel",
      scopeId: "ch-api",
    })) as { entries: { kind: string }[]; claims: { paths: string[] }[]; latestSeq: number };
    expect(read.entries.map((e) => e.kind)).toEqual(["handoff", "decision"]);
    expect(read.claims).toHaveLength(1);
    expect(read.latestSeq).toBeGreaterThanOrEqual(2);

    await registry.run(makeCtx("run"), "memory.save", {
      title: "API rule",
      content: "Always validate schema",
      tags: ["ch-api"],
    });
    const listed = (await registry.run(makeCtx("run"), "memory.list", {
      channel: "ch-api",
      query: "schema",
    })) as { memories: GlobalMemoryItem[] };
    expect(listed.memories).toHaveLength(1);
    store.close();
  });

  it("holds routine done completions until quiescence, bypasses blockers/failures immediately, and prevents starvation", async () => {
    const state = tempDir("align-quiescence-");
    const store = new RunStore("/repo", state);
    await store.load();
    let clock = 1_000_000;
    const wakes: string[] = [];
    const tasks: Task[] = ["t-1", "t-2", "t-3", "t-4", "t-5", "t-6"].map((id) => ({
      id,
      title: `Task ${id}`,
      areaId: "core",
      parentId: null,
      status: "running",
      assignee: { kind: "agent", id: "worker" },
      acceptance: "",
      createdAt: "",
      updatedAt: "",
    }));
    const loop = new SupervisionLoop({
      store,
      supervisorId: () => "front",
      agents: async () => [],
      tasks: async () => tasks,
      language: () => "en",
      wake: async (_id, text) => void wakes.push(text),
      coalesceMs: 15,
      now: () => clock,
    });
    loop.start();

    const r1 = freshRun(
      { taskId: "t-1", agentId: "worker", workspaceId: "w1" },
      { model: "", effort: "" },
    );
    const r2 = freshRun(
      { taskId: "t-2", agentId: "worker", workspaceId: "w2" },
      { model: "", effort: "" },
    );
    store.runs.set(r1.id, r1);
    store.runs.set(r2.id, r2);

    // r1 finishes while r2 is still running -> held (0 wakes).
    store.updateRun(r1.id, {
      outcome: "done",
      endedAt: new Date().toISOString(),
      summary: "r1 ok",
    });
    store.push(r1.id, {
      kind: "status",
      at: new Date().toISOString(),
      outcome: "done",
      summary: "r1 ok",
    });
    await new Promise((r) => setTimeout(r, 60));
    expect(wakes).toHaveLength(0);

    // Blackboard blocker bypasses wait immediately (0 delay) even while r2 runs.
    store.postBoardEntry({
      scopeType: "channel",
      scopeId: "core",
      kind: "blocker",
      summary: "Need schema confirmation",
      taskId: "t-2",
    });
    await waitFor(async () => wakes.length === 1);
    expect(wakes[0]).toContain("[board blocker]");

    // r2 finishes -> quiescence -> single digest with both r1 and r2, <= 1500 chars.
    store.updateRun(r2.id, {
      outcome: "done",
      endedAt: new Date().toISOString(),
      summary: "r2 ok",
    });
    store.push(r2.id, {
      kind: "status",
      at: new Date().toISOString(),
      outcome: "done",
      summary: "r2 ok",
    });
    await waitFor(async () => wakes.length === 2);
    expect(wakes[1]).toContain("t-1");
    expect(wakes[1]).toContain("t-2");
    expect(wakes[1]!.length).toBeLessThanOrEqual(1500);

    // Anti-starvation: t-6 stays running, 5 other tasks complete after >= 10 min -> single digest <= 1500 chars.
    const rLong = freshRun(
      { taskId: "t-6", agentId: "worker", workspaceId: "w6" },
      { model: "", effort: "" },
    );
    store.runs.set(rLong.id, rLong);
    clock += 11 * 60_000;
    for (const tid of ["t-1", "t-2", "t-3", "t-4", "t-5"]) {
      const rx = freshRun(
        { taskId: tid, agentId: "worker", workspaceId: `w-${tid}` },
        { model: "", effort: "" },
      );
      store.runs.set(rx.id, rx);
      const longSummary = "x".repeat(600);
      store.updateRun(rx.id, {
        outcome: "done",
        endedAt: new Date().toISOString(),
        summary: longSummary,
      });
      store.push(rx.id, {
        kind: "status",
        at: new Date().toISOString(),
        outcome: "done",
        summary: longSummary,
      });
    }
    await waitFor(async () => wakes.length === 3);
    expect(wakes[2]!.length).toBeLessThanOrEqual(1500);
    await loop.stop();
    store.close();
  });

  it("injects matched channel/global memories (max 8) and registers align-core builtin skill", () => {
    const chain: Area[] = [
      {
        id: "ch-core",
        title: "Core Engine",
        parentId: null,
        owner: null,
        paths: [],
        dir: "",
        summary: "",
        docs: [],
      },
    ];
    const items: GlobalMemoryItem[] = [
      {
        id: "m-other",
        title: "Unrelated",
        body: "ignore",
        channelTag: "ch-ui",
        updatedAt: "2026-12-01",
      },
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `m-${i}`,
        title: `Rule ${i}`,
        body: `Body ${i}`,
        ...(i < 3 ? { channelTag: "ch-core" } : {}),
        updatedAt: `2026-12-${String(i + 1).padStart(2, "0")}`,
      })),
    ];
    const matched = selectRelevantMemories(items, chain, "ch-core");
    expect(matched).toHaveLength(8);
    expect(matched.some((m) => m.id === "m-other")).toBe(false);
    expect(matched.slice(0, 3).every((m) => m.channelTag === "ch-core")).toBe(true);

    const prompt = assemblePrompt({
      lang: "en",
      runtime: {
        taskId: "t-1",
        workspace: "/tmp",
        commandFamilies: ["task"],
        nodeDecisionsPath: ".work/decisions/core.md",
      },
      agentInstructions: "",
      contextFiles: [],
      memories: matched,
      task: { title: "Build", acceptance: "", areaPath: "Core Engine", paths: [] },
      checks: [],
    });
    expect(prompt.firstMessage).toContain("# Team memories");
    expect(prompt.firstMessage).toContain("Rule 0");
    expect(BUILTIN_SKILL_IDS).toContain("align-core");
    expect(builtinSkillIdsForTurn({})).toContain("align-core");
    expect(builtinSkillIdsForTurn({ coordinator: true })).toContain("align-core");
  });
});
