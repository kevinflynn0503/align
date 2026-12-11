import type { Change, Run, TimelineEvent } from "@align/contracts";
import { describe, expect, it } from "vitest";

import { MockHost } from "./mock.js";
import { seedRecordIds } from "./seed-records.js";
import { seedAreaDocs, seedTaskIds } from "./seed.js";
import { runStream } from "./streams.js";

const instant = () => new MockHost({ tickMs: 0 });

async function eventsOf(host: MockHost, runId: string): Promise<TimelineEvent[]> {
  const out: TimelineEvent[] = [];
  for await (const e of host.runStream(runId)) out.push(e);
  return out;
}

/** Let the scripted agents run, answering any question they raise. */
async function drive(host: MockHost, runId: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await host.settle();
    // reports are read, not answered: only gates that block the run are resolved here
    const gate = (await host.inbox()).find(
      (item) => item.runId === runId && item.kind !== "report",
    );
    if (!gate) return;
    await host.resolveInbox(gate.id, "ok");
  }
}

describe("first run", () => {
  it("opens a project, receives a proposal, and materializes the tree", async () => {
    const host = new MockHost({ tickMs: 0, seeded: false });
    expect(await host.project()).toBeNull();
    await host.openProject("/tmp/demo");
    await host.saveAgent({
      id: "a",
      name: "A",
      provider: "codex",
      model: "m",
      instructions: "",
      isolation: "worktree",
    });
    await host.proposeTree("a", "扫一下仓库");
    await host.settle();
    const [item] = await host.inbox();
    expect(item?.kind).toBe("proposal");
    if (item?.kind !== "proposal") throw new Error("expected proposal");
    await host.acceptProposal(item.id, item.proposal);
    expect((await host.areas()).filter((area) => area.workType !== "project")).toHaveLength(2);
    expect((await host.tasks()).length).toBe(2);
    expect(await host.inbox()).toHaveLength(0);
  });
});

describe("dispatch and concurrency", () => {
  it("keeps task descriptions separate from acceptance and allows clearing them", async () => {
    const host = instant();
    const task = await host.createTask({
      title: "登录",
      areaId: "auth",
      goal: "修复回调",
      acceptance: "会话保留",
    });
    expect(task.goal).toBe("修复回调");
    await host.updateTask(task.id, { goal: "" });
    expect((await host.tasks()).find((item) => item.id === task.id)).toMatchObject({
      goal: "",
      acceptance: "会话保留",
    });
  });

  it("routes to the inherited owner and runs to review", async () => {
    const host = instant();
    const run = await host.dispatch(seedTaskIds.todo);
    expect(run.agentId).toBe("ada");
    expect((await host.workspaces()).some((w) => w.taskId === seedTaskIds.todo)).toBe(true);
    await drive(host, run.id);
    const task = (await host.tasks()).find((t) => t.id === seedTaskIds.todo);
    expect(task?.status).toBe("review");
    expect((await host.reviews()).find((r) => r.taskId === seedTaskIds.todo)?.decision).toBe(
      "pending",
    );
  });

  it("asks who owns a task nobody owns, and dispatches to whoever is picked", async () => {
    const host = instant();
    await expect(host.dispatch(seedTaskIds.unowned)).rejects.toThrow(/没有负责人/);
    const item = (await host.inbox()).find((i) => i.kind === "assign");
    if (item?.kind !== "assign") throw new Error("expected an assign item");
    expect(item.taskId).toBe(seedTaskIds.unowned);
    expect(item.candidates).toContain("ada");
    // A second ownerless wake joins the item that is already waiting.
    await expect(host.dispatch(seedTaskIds.unowned)).rejects.toThrow(/没有负责人/);
    expect((await host.inbox()).filter((i) => i.kind === "assign")).toHaveLength(1);

    await host.resolveInbox(item.id, "ada");
    expect((await host.runs()).some((r) => r.taskId === seedTaskIds.unowned)).toBe(true);
    expect((await host.tasks()).find((t) => t.id === seedTaskIds.unowned)?.assignee).toEqual({
      kind: "agent",
      id: "ada",
    });
    expect((await host.inbox()).some((i) => i.kind === "assign")).toBe(false);
  });

  it("resumes a run a Host restart interrupted, on the same task and agent", async () => {
    const host = instant();
    host.interrupt("run-captcha");
    const interrupted = (await host.runs()).find((r) => r.id === "run-captcha")!;
    expect(interrupted.outcome).toBe("interrupted");
    const next = await host.resumeRun("run-captcha");
    expect(next).toMatchObject({ taskId: interrupted.taskId, agentId: interrupted.agentId });
    expect(next.id).not.toBe("run-captcha");
    expect((await host.tasks()).find((t) => t.id === interrupted.taskId)?.status).toBe("running");
    await expect(host.resumeRun(next.id)).rejects.toThrow(/续跑/);
  });

  it("records the Agent's model and effort on the Run, or a per-turn override", async () => {
    const host = instant();
    const bob = (await host.agents()).find((a) => a.id === "bob")!;
    expect(bob).toMatchObject({ provider: "codex", model: "gpt-5", effort: "high" });
    const running = (await host.runs()).find((r) => r.id === "run-captcha");
    expect(running).toMatchObject({ agentId: "bob", model: "gpt-5", effort: "high" });

    const plain = await host.dispatch(seedTaskIds.todo);
    expect(plain).toMatchObject({ model: "claude-sonnet-4.5", effort: "" });
    await drive(host, plain.id);
    const overridden = await host.dispatch(
      "t-theme-flash",
      { kind: "agent", id: "ada" },
      { model: "x", effort: "low" },
    );
    expect(overridden).toMatchObject({ model: "x", effort: "low" });
    expect((await host.agents()).find((a) => a.id === "ada")).toMatchObject({
      model: "claude-sonnet-4.5",
      effort: "",
    });
    const chat = await host.say({ agentId: "cy" }, "hi", { effort: "medium" });
    expect(chat).toMatchObject({ model: "kimi-k2", effort: "medium" });
    const { effort: _dropped, ...withoutEffort } = bob;
    expect((await host.saveAgent(withoutEffort)).effort).toBe("");
  });

  it("queues extra tasks per Agent Profile maxConcurrent and still rejects duplicate task dispatch", async () => {
    const host = instant();
    const first = await host.dispatch(seedTaskIds.todo); // ada (default maxConcurrent = 1)
    await expect(host.dispatch(seedTaskIds.todo)).rejects.toThrow();
    const second = await host.dispatch("t-theme-flash", { kind: "agent", id: "ada" });
    expect(second.queued).toBe(true);
    await drive(host, first.id);
    await drive(host, second.id);
    expect((await host.runs()).find((r) => r.id === second.id)).toMatchObject({
      queued: false,
      outcome: "done",
    });

    const ada = (await host.agents()).find((a) => a.id === "ada")!;
    await host.saveAgent({ ...ada, maxConcurrent: 2 });
    const a = await host.createTask({ title: "并发甲", areaId: "auth" });
    const b = await host.createTask({ title: "并发乙", areaId: "auth" });
    const [r1, r2] = await Promise.all([host.dispatch(a.id), host.dispatch(b.id)]);
    expect(r1.queued).toBeFalsy();
    expect(r2.queued).toBeFalsy();
  });

  it("refuses an archived agent and stops treating it as the owner", async () => {
    const host = instant();
    const ada = (await host.agents()).find((a) => a.id === "ada")!;
    await host.saveAgent({ ...ada, archived: true });
    await expect(host.dispatch(seedTaskIds.todo, { kind: "agent", id: "ada" })).rejects.toThrow(
      /已归档/,
    );
    // The captcha task inherits Ada from the auth node, so it now has no owner.
    await expect(host.dispatch(seedTaskIds.todo)).rejects.toThrow(/没有负责人/);
    await host.saveAgent({ ...ada, archived: false });
    expect((await host.dispatch(seedTaskIds.todo)).agentId).toBe("ada");
  });
});

describe("registered documents", () => {
  it("hands registered documents to the agent root first, skipping the missing one", async () => {
    const host = instant();
    const run = await host.dispatch(seedTaskIds.todo); // captcha, under auth
    await drive(host, run.id);
    const read = (await host.taskTimeline(seedTaskIds.todo))
      .filter((e) => e.kind === "tool" && e.category === "read" && e.status === "running")
      .map((e) => (e.kind === "tool" ? ((e.input as { file_path?: string }).file_path ?? "") : ""));
    expect(read).toContain(seedAreaDocs.auth);
    expect(read).toContain(seedAreaDocs.captcha);
    expect(read.indexOf(seedAreaDocs.auth)).toBeLessThan(read.indexOf(seedAreaDocs.captcha));
    expect(read.indexOf(".work/modules/auth.md")).toBeLessThan(
      read.indexOf(".work/modules/captcha.md"),
    );
    expect(read).not.toContain(seedAreaDocs.missing);
  });

  it("keeps registering and unregistering documents on a node", async () => {
    const host = instant();
    const perf = (await host.areas()).find((a) => a.id === "perf")!;
    const saved = await host.saveArea({ ...perf, docs: ["README.md", seedAreaDocs.auth] });
    expect(saved.docs).toEqual(["README.md", seedAreaDocs.auth]);
    expect((await host.areas()).find((a) => a.id === "perf")?.docs).toEqual([
      "README.md",
      seedAreaDocs.auth,
    ]);
    expect((await host.saveArea({ ...saved, docs: [] })).docs).toEqual([]);
  });

  it("notes the skipped document on the run of a node whose document is gone", async () => {
    const host = instant();
    const run = await host.dispatch("t-startup", { kind: "agent", id: "ada" });
    await drive(host, run.id);
    const timeline = await host.taskTimeline("t-startup");
    expect(
      timeline.some((e) => e.kind === "progress" && e.text.includes(seedAreaDocs.missing)),
    ).toBe(true);
  });
});

describe("inbox", () => {
  it("resumes a parked run when the question is answered", async () => {
    const host = instant();
    const before = (await host.tasks()).find((t) => t.id === seedTaskIds.waiting);
    expect(before?.status).toBe("waiting");
    await host.resolveInbox("inbox-pwd-env", "用代码里的常量");
    expect(await host.inbox()).toHaveLength(0);
    await host.settle();
    const after = (await host.tasks()).find((t) => t.id === seedTaskIds.waiting);
    expect(after?.status).toBe("review");
  });
});

describe("review", () => {
  it("merge completes the task and releases its workspace", async () => {
    const host = instant();
    await host.merge("run-sidebar");
    expect((await host.tasks()).find((t) => t.id === seedTaskIds.review)?.status).toBe("done");
    expect((await host.workspaces()).some((w) => w.taskId === seedTaskIds.review)).toBe(false);
  });

  it("reject records the reason and re-queues the task", async () => {
    const host = instant();
    await host.reject("run-sidebar", "缺少深色主题下的测试");
    const timeline = await host.taskTimeline(seedTaskIds.review);
    expect(timeline.findLast((e) => e.kind === "review")).toMatchObject({
      decision: "rejected",
      reason: "缺少深色主题下的测试",
    });
    const task = (await host.tasks()).find((t) => t.id === seedTaskIds.review);
    // Bob is busy on another task in the seed, so the work waits in todo.
    expect(task?.status).toBe("todo");
    expect((await host.reviews()).find((r) => r.runId === "run-sidebar")?.decision).toBe(
      "rejected",
    );
  });
});

describe("streams", () => {
  it("replays history then completes with the run", async () => {
    const host = instant();
    const run = await host.dispatch(seedTaskIds.todo);
    const kinds: string[] = [];
    const reading = (async () => {
      for await (const e of host.runStream(run.id)) kinds.push(e.kind);
    })();
    await drive(host, run.id);
    await reading;
    // A scripted run opens with its turn and closes with its outcome.
    expect(kinds[0]).toBe("turn");
    expect(kinds.at(-1)).toBe("status");
  });

  it("reads a file as HEAD left it, and an older version that is stable and shorter", async () => {
    const host = instant();
    const now = await host.readFile("README.md");
    await host.writeFile("README.md", `${now}\n改动\n`);
    expect(await host.readFileAt("README.md", "HEAD")).toBe(now);
    const older = await host.readFileAt("README.md", "abc1234def");
    expect(older).not.toBe(now);
    expect(older.length).toBeLessThan(now.length);
    expect(await host.readFileAt("README.md", "abc1234def")).toBe(older);
    expect(await host.readFileAt("missing.md", "HEAD")).toBe("");
  });

  it("loses nothing pushed while a slow reader is still replaying the history", async () => {
    const host = instant();
    const run = await host.dispatch(seedTaskIds.todo);
    // Let a few events accumulate before anyone reads, so there is a history to replay.
    await host.settle();
    const seen: TimelineEvent[] = [];
    let steps = 0;
    const reading = (async () => {
      for await (const e of host.runStream(run.id)) {
        seen.push(e);
        // A UI reader awaits a render between events; the run keeps going meanwhile.
        if (steps++ < 2) await drive(host, run.id);
      }
    })();
    await drive(host, run.id);
    await reading;
    const whole = await host.taskTimeline(seedTaskIds.todo);
    expect(seen.length).toBe(whole.filter((e) => e.runId === run.id).length);
    expect(seen.at(-1)).toMatchObject({ kind: "status", outcome: "done" });
  });

  it("does not replay an event that arrived between subscription and the history snapshot", async () => {
    const host = instant();
    const runId = "race-run";
    const human: TimelineEvent = {
      kind: "message",
      at: "2026-10-04T00:00:00.000Z",
      role: "human",
      text: "hi",
    };
    const status: TimelineEvent = {
      kind: "status",
      at: "2026-10-04T00:00:01.000Z",
      outcome: "done",
    };
    host.state.runs.set(runId, {
      id: runId,
      taskId: "",
      agentId: "ada",
      workspaceId: "",
      model: "",
      effort: "",
      outcome: "running",
      startedAt: human.at,
      endedAt: null,
      summary: null,
      changedFiles: 0,
      lastActivity: human.at,
    } satisfies Run);
    host.state.events.set(runId, [human]);
    const originalGet = host.state.events.get.bind(host.state.events);
    let injected = false;
    host.state.events.get = ((id: string) => {
      const history = originalGet(id);
      if (id === runId && !injected) {
        injected = true;
        host.bus.emitEvent(runId, human);
        host.bus.emitEvent(runId, status);
      }
      return history;
    }) as typeof host.state.events.get;

    const seen: TimelineEvent[] = [];
    for await (const event of runStream(host.state, host.bus, runId)) seen.push(event);
    expect(seen).toEqual([human, status]);
  });
});

describe("record tables", () => {
  it("seeds 需求 and 缺陷 with the base columns and linked tasks", async () => {
    const tables = await instant().tables();
    expect(tables.map((t) => t.id)).toEqual(seedRecordIds.tables);
    for (const table of tables) {
      const keys = table.columns.map((c) => c.key);
      expect(keys).toEqual(
        expect.arrayContaining(["title", "status", "area", "assignee", "desc", "task"]),
      );
      for (const row of table.rows)
        expect(Object.keys(row.values).sort()).toEqual([...keys].sort());
    }
    expect(tables[0]?.rows.map((r) => r.id)).toEqual(seedRecordIds.requirementRows);
    expect(tables[1]?.rows.map((r) => r.id)).toEqual(seedRecordIds.bugRows);
  });

  it("creates, patches and deletes rows, announcing the table each time", async () => {
    const host = instant();
    const changes: Change[] = [];
    host.subscribe((c) => changes.push(c));
    const created = await host.saveRow("bugs", { values: { title: "崩溃", severity: "P0" } });
    expect(created.id).toBe("B-4");
    // a record starts in the first state of its own type, and is a node of the tree
    expect(created.values).toMatchObject({ status: "draft", severity: "P0", area: "" });
    expect((await host.areas()).find((a) => a.id === created.id)).toMatchObject({
      title: "崩溃",
      workType: "issue",
      workState: "draft",
    });
    const patched = await host.saveRow("bugs", { id: created.id, values: { status: "review" } });
    expect(patched.values).toMatchObject({ title: "崩溃", status: "review" });
    await host.deleteRow("bugs", created.id);
    const bugs = (await host.tables()).find((t) => t.id === "bugs");
    expect(bugs?.rows.some((r) => r.id === created.id)).toBe(false);
    expect((await host.areas()).some((a) => a.id === created.id)).toBe(false);
    expect(changes.filter((c) => c.collection === "tables")).toHaveLength(3);
    await expect(host.saveRow("nope", { values: {} })).rejects.toThrow();
  });

  it("reshapes a table: base columns pinned, renamed keys keep cells, dropped ones lose them", async () => {
    const host = instant();
    const bugs = (await host.tables()).find((t) => t.id === "bugs")!;
    const withCells = bugs.rows.filter((r) => r.values.severity).length;
    expect(withCells).toBeGreaterThan(0);
    const next = await host.saveTable({
      id: "bugs",
      title: "缺陷与故障",
      columns: [
        ...bugs.columns.filter((c) => c.key !== "severity" && c.key !== "reporter"),
        { key: "priority", label: "优先级", type: "select", options: ["P0", "P1", "P2", "P3"] },
        { key: "component", label: "模块", type: "text" },
      ],
      renames: { severity: "priority" },
    });
    expect(next.title).toBe("缺陷与故障");
    expect(next.columns.map((c) => c.key)).toEqual([
      "title",
      "status",
      "area",
      "assignee",
      "desc",
      "task",
      "priority",
      "component",
    ]);
    expect(next.rows.filter((r) => r.values.priority).length).toBe(withCells);
    expect(next.rows.every((r) => !("severity" in r.values) && !("reporter" in r.values))).toBe(
      true,
    );
    expect(next.rows.every((r) => r.values.component === "")).toBe(true);
    // a base column cannot be dropped
    const stripped = await host.saveTable({ id: "bugs", title: "缺陷", columns: [] });
    expect(stripped.columns.map((c) => c.key)).toEqual([
      "title",
      "status",
      "area",
      "assignee",
      "desc",
      "task",
    ]);
    // the definition file mirrors the new schema
    expect(await host.readFile(".work/definition.yaml")).toContain("title: 缺陷");
  });

  it("turns a row into a task once and links them", async () => {
    const host = instant();
    const before = (await host.tasks()).length;
    const task = await host.rowToTask("requirements", seedRecordIds.unlinkedRow);
    // the task hangs under the record itself, which is a node of the tree
    expect(task).toMatchObject({
      areaId: seedRecordIds.unlinkedRow,
      status: "todo",
      assignee: null,
    });
    expect(task.title).toContain("OAuth");
    expect(task.goal?.length).toBeGreaterThan(0);
    const row = (await host.tables())[0]?.rows.find((r) => r.id === seedRecordIds.unlinkedRow);
    expect(row?.values.task).toBe(task.id);
    expect((await host.rowToTask("requirements", seedRecordIds.unlinkedRow)).id).toBe(task.id);
    expect((await host.tasks()).length).toBe(before + 1);
  });
});

describe("annotations", () => {
  it("seeds two on existing files and saves, updates and deletes", async () => {
    const host = instant();
    const seeded = await host.annotations();
    expect(seeded.map((a) => a.id)).toEqual(seedRecordIds.annotations);
    for (const a of seeded) expect(await host.readFile(a.path)).toContain(a.quote);
    const created = await host.saveAnnotation({
      path: "README.md",
      quote: "Demo project",
      comment: "改成产品名",
      author: "human",
      taskId: null,
    });
    expect(created.createdAt).toBeTruthy();
    const updated = await host.saveAnnotation({ ...created, comment: "改成 Align" });
    expect(updated).toMatchObject({
      id: created.id,
      createdAt: created.createdAt,
      comment: "改成 Align",
    });
    await host.deleteAnnotation(created.id);
    expect((await host.annotations()).map((a) => a.id)).toEqual(seedRecordIds.annotations);
  });
});

describe("canvases", () => {
  it("creates an empty scene under .work/canvas, registers it, and reads and writes it back", async () => {
    const host = instant();
    const created = await host.createCanvas({ title: "登录流程草图" });
    expect(created).toMatchObject({ kind: "canvas", title: "登录流程草图", ownerId: "align" });
    expect(created.path).toMatch(/^\.work\/canvas\/.+\.excalidraw\.json$/);
    expect((await host.contextResources()).some((r) => r.id === created.id)).toBe(true);
    expect(JSON.parse(await host.readFile(created.path))).toMatchObject({
      type: "excalidraw",
      elements: [],
    });
    await host.writeFile(created.path, '{"type":"excalidraw","elements":[{"id":"a"}]}');
    expect(await host.readFile(created.path)).toContain('"id":"a"');
    // a second canvas with the same name gets its own file
    const again = await host.createCanvas({ title: "登录流程草图", owner: "auth" });
    expect(again.path).not.toBe(created.path);
    expect(again.ownerId).toBe("auth");
  });
});

describe("coordinator", () => {
  it("is Ada in the seed and can be reassigned", async () => {
    const host = instant();
    expect((await host.project())?.coordinatorId).toBe("ada");
    expect((await host.updateProject({ coordinatorId: "bob" })).coordinatorId).toBe("bob");
    expect((await host.updateProject({ name: "x" })).coordinatorId).toBe("bob");
  });

  it("keeps the worktree setup commands a person writes into the project", async () => {
    const host = instant();
    expect((await host.project())?.setup).toBeUndefined();
    await host.updateProject({ setup: ["pnpm install", "pnpm build"] });
    expect((await host.project())?.setup).toEqual(["pnpm install", "pnpm build"]);
    expect((await host.updateProject({ name: "y" })).setup).toEqual(["pnpm install", "pnpm build"]);
    expect((await host.updateProject({ setup: [] })).setup).toEqual([]);
  });

  it("chats with an idle agent without a task and can continue the same run", async () => {
    const host = instant();
    const run = await host.say({ agentId: "ada" }, "这个季度先做什么？");
    expect(run.taskId).toBe("");
    await host.settle();
    const first = await eventsOf(host, run.id);
    expect(first.some((e) => e.kind === "message" && e.role === "agent")).toBe(true);
    expect(first.at(-1)).toMatchObject({ kind: "status", outcome: "done" });
    const again = await host.say({ runId: run.id }, "再具体一点");
    expect(again.id).toBe(run.id);
    await host.settle();
    const agentReplies = (await eventsOf(host, run.id)).filter(
      (e) => e.kind === "message" && e.role === "agent",
    );
    expect(agentReplies).toHaveLength(2);
  });

  it("writes a task itself when spoken to, says so on the run, and takes it back", async () => {
    const host = instant();
    const before = (await host.tasks()).length;
    const run = await host.say({ agentId: "ada" }, "把登录模块的待办拆成任务。先做验证码。");
    expect((await host.tasks()).length).toBe(before + 1);
    const written = (await host.tasks()).at(-1)!;
    expect(written.title).toBe("把登录模块的待办拆成任务");

    const said = (await eventsOf(host, run.id)).filter((e) => e.kind === "message");
    const system = said.find((e) => e.kind === "message" && e.role === "system");
    if (system?.kind !== "message") throw new Error("expected a system message");
    expect(system.text).toContain(written.id);
    expect(system.changeId).toBeTruthy();

    await host.revertAlignChange(system.changeId!);
    expect((await host.tasks()).some((t) => t.id === written.id)).toBe(false);
    await expect(host.revertAlignChange(system.changeId!)).rejects.toThrow(/写入记录/);
  });

  it("lands a proposal from the coordinator within a few ticks", async () => {
    const host = instant();
    await host.proposeTree("ada", "先把认证做完整");
    await host.settle();
    const proposal = (await host.inbox()).find((i) => i.kind === "proposal");
    expect(proposal?.agentId).toBe("ada");
    expect(proposal?.runId).toBeTruthy();
    expect((await host.runs()).find((r) => r.id === proposal?.runId)?.outcome).toBe("done");
  });
});

describe("project language", () => {
  const CJK = /[\u4e00-\u9fff]/;

  it("is zh in the seed and switches errors, scripted agents and proposals to English", async () => {
    const host = instant();
    expect((await host.project())?.language).toBe("zh");
    await expect(host.dispatch(seedTaskIds.unowned)).rejects.toThrow("该任务没有负责人");

    expect((await host.updateProject({ language: "en" })).language).toBe("en");
    await expect(host.dispatch(seedTaskIds.unowned)).rejects.toThrow("No owner: pick an Agent");
    const ada = (await host.agents()).find((a) => a.id === "ada")!;
    await host.saveAgent({ ...ada, archived: true });
    await expect(host.dispatch(seedTaskIds.todo, { kind: "agent", id: "ada" })).rejects.toThrow(
      /Ada is archived/,
    );
    await host.saveAgent({ ...ada, archived: false });

    const run = await host.dispatch("t-startup", { kind: "agent", id: "ada" }); // perf: its registered doc is missing
    await drive(host, run.id);
    const timeline = await host.taskTimeline("t-startup");
    // User-authored text (the task title) is quoted verbatim inside Host
    // sentences; only the Host's own words must switch language.
    const title = (await host.tasks()).find((t) => t.id === "t-startup")!.title;
    const hostWords = (text: string) => text.split(title).join("");
    for (const e of timeline) {
      if (e.kind === "message" && e.role === "agent") expect(hostWords(e.text)).not.toMatch(CJK);
      if (e.kind === "progress") expect(hostWords(e.text)).not.toMatch(CJK);
      if (e.kind === "status" && e.summary) expect(hostWords(e.summary)).not.toMatch(CJK);
    }
    expect(
      timeline.some((e) => e.kind === "progress" && e.text.startsWith("Skipped registered")),
    ).toBe(true);

    await host.proposeTree("ada", "");
    await host.settle();
    const proposal = (await host.inbox()).find((i) => i.kind === "proposal");
    expect(proposal?.title).toBe("Initial work tree proposal");
    if (proposal?.kind === "proposal")
      expect(proposal.proposal.areas.map((a) => a.title)).toEqual(["Core", "Docs"]);
  });
});

it("classifies the repository by its own files", async () => {
  const host = new MockHost({ tickMs: 0, seeded: false });
  expect(await host.repoKind()).toBe("new");
  host.state.files.set("src/a.ts", "");
  host.state.files.set("src/b.ts", "");
  host.state.files.set("src/c.ts", "");
  expect(await host.repoKind()).toBe("existing");
});

it("classifies the repository by its own files", async () => {
  const host = new MockHost({ tickMs: 0, seeded: false });
  expect(await host.repoKind()).toBe("new");
  for (const name of ["a", "b", "c"]) host.state.files.set(`src/${name}.ts`, "");
  expect(await host.repoKind()).toBe("existing");
});
