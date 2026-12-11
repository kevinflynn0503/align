import type { Run, TimelineEvent } from "@align/contracts";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { sampleGroupIdentity } from "./runtime/process-group.js";
import { RunStore } from "./work/run-store.js";

/**
 * The runtime store is what a Host restart reads back: Runs, their events,
 * the Inbox, and the process groups of Agents that outlived their Host.
 */

let base: string;
const repo = "/tmp/align-store-test-repo";

const run = (over: Partial<Run> = {}): Run => ({
  id: "run-1",
  taskId: "t-1",
  agentId: "ada",
  workspaceId: "ws-1",
  model: "",
  effort: "",
  outcome: "running",
  startedAt: "2026-09-05T00:00:00.000Z",
  endedAt: null,
  summary: null,
  changedFiles: 0,
  lastActivity: "2026-09-05T00:00:00.000Z",
  ...over,
});

const message = (text: string): TimelineEvent => ({
  kind: "message",
  at: new Date().toISOString(),
  role: "agent",
  text,
});

const open = async (language: "zh" | "en" = "zh") => {
  const store = new RunStore(repo, base, { language });
  await store.load();
  return store;
};

beforeEach(() => {
  base = mkdtempSync(join("/tmp", "align-store-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe("runtime store", () => {
  it("keeps runs, events and the inbox across a restart, and writes an events.jsonl", async () => {
    const first = await open();
    first.runs.set("run-1", run());
    first.events.set("run-1", []);
    first.emit("runs", ["run-1"]);
    first.push("run-1", message("第一条"));
    first.push("run-1", message("第二条"));
    first.inbox.set("i-1", {
      id: "i-1",
      kind: "question",
      runId: "run-1",
      taskId: "t-1",
      agentId: "ada",
      createdAt: new Date().toISOString(),
      title: "要继续吗",
      body: "",
      options: [],
    });
    first.emit("inbox", ["i-1"]);
    // The daemon resumes a session only from where it ran (`prior_work_dir`).
    first.setSessionFor("ada", "ws-1", "acp:cursor", {
      sessionId: "thread-7",
      workDir: "/daemon/workspaces/task-1/workdir",
    });
    first.setSessionFor("ada", "ws-1", "acp:opencode", {
      sessionId: "opencode-session",
      workDir: null,
    });
    first.close();

    const again = await open();
    // Whatever looked live before the restart was interrupted, and says why.
    expect(again.runs.get("run-1")?.outcome).toBe("interrupted");
    expect(again.runs.get("run-1")?.summary).toContain("Host");
    expect(again.history("run-1").map((e) => (e.kind === "message" ? e.text : e.kind))).toEqual([
      "第一条",
      "第二条",
      "status",
    ]);
    // and the closing marker on the timeline says the same word as the Run
    expect(again.history("run-1").at(-1)).toMatchObject({
      kind: "status",
      outcome: "interrupted",
    });
    expect(again.taskHistory("t-1")).toHaveLength(3);
    expect([...again.inbox.keys()]).toEqual(["i-1"]);
    expect(again.sessionFor("ada", "ws-1", "acp:cursor")).toEqual({
      sessionId: "thread-7",
      workDir: "/daemon/workspaces/task-1/workdir",
    });
    expect(again.sessionFor("ada", "ws-1", "acp:opencode")).toEqual({
      sessionId: "opencode-session",
      workDir: null,
    });
    expect(again.sessionFor("ada", "another-ws", "acp:cursor")).toBeNull();
    expect(again.sessionFor("bob", "ws-1", "acp:cursor")).toBeNull();
    const jsonl = readFileSync(join(again.dir, "runs", "run-1", "events.jsonl"), "utf8");
    expect(jsonl.trim().split("\n")).toHaveLength(3);
    again.close();
  });

  it("allows concurrent live runs per agent profile while refusing a second live run for the same task", async () => {
    const store = await open();
    store.runs.set("run-1", run());
    store.emit("runs", ["run-1"]);

    // Same agent on a different task is allowed (per-profile concurrency / queueing).
    store.runs.set("run-2", run({ id: "run-2", taskId: "t-2" }));
    expect(() => store.emit("runs", ["run-2"])).not.toThrow();
    expect(store.runs.has("run-2")).toBe(true);

    // Same task on another agent is still guarded by run_live_task.
    store.runs.set("run-3", run({ id: "run-3", agentId: "bob" }));
    expect(() => store.emit("runs", ["run-3"])).toThrow(/该任务已在执行/);
    expect(store.runs.has("run-3")).toBe(false);

    // Once the first run ends, the task is free again.
    store.updateRun("run-1", { outcome: "done", endedAt: new Date().toISOString() });
    store.runs.set("run-4", run({ id: "run-4" }));
    expect(() => store.emit("runs", ["run-4"])).not.toThrow();
    const historical = store.runs.get("run-1");
    expect(() => store.updateRun("run-1", { outcome: "running" })).toThrow();
    expect(store.runs.get("run-1")).toEqual(historical);
    store.close();
    const reopened = await open();
    expect(reopened.runs.get("run-1")).toEqual(historical);
    expect(reopened.runs.has("run-3")).toBe(false);
    reopened.close();
  });

  it("serves the whole history of a run that produced more events than it keeps in memory", async () => {
    const store = await open();
    store.runs.set("run-1", run());
    store.emit("runs", ["run-1"]);
    for (let i = 0; i < 5100; i++) store.push("run-1", message(`第 ${i} 条`));
    expect(store.events.get("run-1")).toHaveLength(5000);
    const history = store.history("run-1");
    expect(history).toHaveLength(5100);
    expect(history[0]).toMatchObject({ text: "第 0 条" });
    expect(store.taskHistory("t-1")).toHaveLength(5100);
    store.close();
  }, 30_000);

  it("kills the process groups a previous Host left behind", async () => {
    const first = await open();
    const child = spawn("sleep", ["60"], { detached: true, stdio: "ignore" });
    child.unref();
    const pgid = child.pid!;
    first.runs.set("run-1", run());
    first.emit("runs", ["run-1"]);
    first.registerProcess(pgid, "run-1");
    expect(first.livePgids()).toEqual([pgid]);
    first.close();

    const again = await open();
    const swept = await again.sweep(sampleGroupIdentity, 2000);
    expect(swept.killed).toEqual([pgid]);
    expect(swept.runIds).toEqual(["run-1"]);
    expect(again.livePgids()).toEqual([]);
    expect(() => process.kill(-pgid, 0)).toThrow();
    again.close();
  });
});
