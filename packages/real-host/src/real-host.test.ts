import type { AgentInput, AreaInput, TimelineEvent } from "@align/contracts";
import { hostText, HOST_METHODS } from "@align/contracts";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";

import { recordChange, revertChange } from "./work/changes.js";
import type { CoreDeps } from "./work/deps.js";
import { parseCsv, serializeCsv } from "./work/csv.js";
import { installFakeClis, lastInvocation } from "./fake-clis.fixture.js";
import { RealHost } from "./platform/real-host.js";
import { RunStore } from "./work/run-store.js";
import { WorkflowFiles } from "./work/workflow.js";

const ada: AgentInput = {
  id: "ada",
  name: "Ada",
  provider: "codex",
  model: "",
  instructions: "",
  isolation: "worktree",
};

const core = (over: Partial<AreaInput> = {}): AreaInput => ({
  id: "core",
  title: "核心",
  parentId: null,
  owner: { kind: "agent", id: "ada" },
  paths: [],
  summary: "",
  docs: [],
  ...over,
});

/**
 * The fake `codex` from fake-clis.fixture.ts is on PATH here, so the whole
 * dispatch → commit → checks → review → merge loop runs in seconds against a
 * CLI that speaks `codex exec --json`. The project is a fresh repository: the
 * Host writes its `.work/` on first open, and every assertion about what
 * persisted reads those files back.
 */

let dir: string;
let repo: string;
let bin: string;
let log: string;
let originalPath: string | undefined;
let originalCodexHome: string | undefined;
let originalCodexBin: string | undefined;
const hosts: RealHost[] = [];

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "align-real-host-")));
  repo = join(dir, "repo");
  bin = join(dir, "bin");
  log = join(dir, "invocations.jsonl");
  mkdirSync(repo);
  const codexHome = join(dir, "codex-home");
  mkdirSync(codexHome, { recursive: true });
  installFakeClis(bin);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
  writeFileSync(join(repo, "README.md"), "# demo\n");
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "add", "."], { cwd: repo });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init"], {
    cwd: repo,
  });
  originalPath = process.env.PATH;
  originalCodexHome = process.env.CODEX_HOME;
  originalCodexBin = process.env.ALIGN_CODEX_BIN;
  process.env.PATH = `${bin}:${originalPath}`;
  process.env.CODEX_HOME = codexHome;
  process.env.ALIGN_CODEX_BIN = join(bin, "codex");
  process.env.ALIGN_FAKE_LOG = log;
  process.env.ALIGN_RUNTIME_CODEX = "oneshot";
});

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close(500).catch(() => undefined);
  delete process.env.ALIGN_RUNTIME_CODEX;
  if (originalCodexHome === undefined) delete process.env.CODEX_HOME;
  else process.env.CODEX_HOME = originalCodexHome;
  if (originalCodexBin === undefined) delete process.env.ALIGN_CODEX_BIN;
  else process.env.ALIGN_CODEX_BIN = originalCodexBin;
  process.env.PATH = originalPath;
  delete process.env.ALIGN_FAKE_LOG;
  rmSync(dir, { recursive: true, force: true });
});

/** A session on the repository, closed again after the test. */
async function open(state = "state"): Promise<RealHost> {
  const host = new RealHost({ stateDir: join(dir, state) });
  hosts.push(host);
  await host.openProject(repo);
  return host;
}

const waitFor = async (predicate: () => Promise<boolean>, ms = 8000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
};

const inReview = (host: RealHost, taskId: string) =>
  waitFor(async () => (await host.tasks()).find((t) => t.id === taskId)?.status === "review");

const workFile = (name: string) => join(repo, ".work", name);

/** The native `state` a node carries in `.work/nodes.yaml`. */
function workState(nodeId: string): string | undefined {
  const tree = parse(readFileSync(workFile("nodes.yaml"), "utf8")) as {
    nodes: { id: string; state?: string }[];
  };
  return tree.nodes.find((node) => node.id === nodeId)?.state;
}

describe("csv", () => {
  it("round-trips quoted fields", () => {
    const text = serializeCsv(["a", "b"], [{ a: 'x, "y"', b: "line\nbreak" }]);
    expect(parseCsv(text).rows[0]).toEqual({ a: 'x, "y"', b: "line\nbreak" });
  });
});

describe("RealHost", () => {
  it("initialises .work on first open and persists areas, agents and tasks as files", async () => {
    expect(existsSync(workFile("project.yaml"))).toBe(false);
    const host = await open();
    const project = (await host.project())!;
    expect(project).toMatchObject({ name: "repo", dataMode: "workflow", coordinatorId: null });
    for (const name of ["project.yaml", "definition.yaml", "nodes.yaml", "context.yaml"])
      expect(existsSync(workFile(name)), name).toBe(true);
    expect(existsSync(join(repo, ".align"))).toBe(false);
    expect((await host.areas()).map((a) => a.id)).toEqual(["repo"]);
    expect(await host.agents()).toEqual([]);

    await host.saveAgent(ada);
    await host.saveArea(core({ paths: ["src/**"] }));
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    expect(task).toMatchObject({ status: "todo", workState: "draft", assignee: null });

    const again = await open();
    expect((await again.agents()).map((a) => a.id)).toEqual(["ada"]);
    expect(readFileSync(workFile("agents.yaml"), "utf8")).toContain("id: ada");
    expect((await again.areas()).find((a) => a.id === "core")).toMatchObject({
      owner: { kind: "agent", id: "ada" },
      paths: ["src/**"],
      parentId: "repo",
    });
    expect((await again.tasks()).find((t) => t.id === task.id)?.title).toBe("写文件");
    expect(readFileSync(workFile("nodes.yaml"), "utf8")).toContain(task.id);
  });

  it("refuses an Agent the project does not define as owner or assignee", async () => {
    const host = await open();
    await expect(host.saveArea(core({ owner: { kind: "agent", id: "nobody" } }))).rejects.toThrow(
      /nobody/,
    );
    await host.saveArea(core({ owner: null }));
    await expect(
      host.createTask({ title: "x", areaId: "core", assignee: { kind: "agent", id: "nobody" } }),
    ).rejects.toThrow(/nobody/);
    await expect(host.updateProject({ coordinatorId: "nobody" })).rejects.toThrow(/nobody/);
  });

  it("ends a refused dispatch and allows retry after its task definition is corrected", async () => {
    const host = await open();
    await host.saveAgent(ada);
    await host.saveArea(core());
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    const path = workFile("definition.yaml");
    const original = readFileSync(path, "utf8");
    const definition = parse(original);
    definition.types.task.states = ["draft", "done"];
    writeFileSync(path, stringify(definition));
    await expect(host.dispatch(task.id)).rejects.toThrow(/no state/);
    expect((await host.runs()).map((run) => run.outcome)).toEqual(["failed"]);
    expect((await host.tasks()).find((item) => item.id === task.id)?.status).toBe("todo");
    writeFileSync(path, original);
    const retry = await host.dispatch(task.id);
    await waitFor(
      async () => (await host.runs()).find((run) => run.id === retry.id)?.outcome === "done",
    );
    await waitFor(
      async () => (await host.tasks()).find((item) => item.id === task.id)?.status === "review",
    );
  });

  it("dispatches to a worktree, collects a candidate commit, reviews and merges it", async () => {
    const host = await open();
    await host.saveAgent(ada);
    await host.saveArea(core());
    const task = await host.createTask({
      title: "写文件",
      areaId: "core",
      acceptance: "有 agent-output.txt",
    });

    const run = await host.dispatch(task.id);
    expect(run.agentId).toBe("ada");
    // The Engine's "running" lands on the node as its native in-progress state.
    expect((await host.tasks()).find((t) => t.id === task.id)?.status).toBe("running");
    expect(workState(task.id)).toBe("in_progress");
    const ws = (await host.workspaces()).find((w) => w.taskId === task.id);
    expect(ws?.kind).toBe("worktree");

    await inReview(host, task.id);
    expect(workState(task.id)).toBe("review");
    const review = (await host.reviews()).find((r) => r.runId === run.id)!;
    expect(review.files.map((f) => f.path)).toEqual(["agent-output.txt"]);
    const timeline = await host.taskTimeline(task.id);
    expect(timeline.some((e) => e.kind === "tool" && e.category === "bash")).toBe(true);

    await host.merge(run.id);
    expect((await host.tasks()).find((t) => t.id === task.id)?.status).toBe("done");
    expect(workState(task.id)).toBe("done");
    expect(
      execFileSync("git", ["show", "HEAD:agent-output.txt"], { cwd: repo }).toString(),
    ).toContain("hello from agent");
    expect((await host.workspaces()).length).toBe(0);
  });

  it("hands a stopped Run's task back without touching a state that already reads as todo", async () => {
    const host = await open();
    await host.saveAgent(ada);
    await host.saveArea(core());
    const task = await host.createTask({ title: "写文件", areaId: "core", workState: "ready" });
    const run = await host.dispatch(task.id);
    expect(workState(task.id)).toBe("in_progress");
    await host.stopRun(run.id);
    expect((await host.tasks()).find((t) => t.id === task.id)?.status).toBe("todo");
    // "todo" is written as `ready`, the first state of the type that means it.
    expect(workState(task.id)).toBe("ready");
  });

  it("turns a proposal turn into an inbox item and materialises it on accept", async () => {
    const host = await open();
    await host.saveAgent(ada);
    await host.updateProject({ coordinatorId: "ada" });
    await host.proposeTree("ada", "");
    await waitFor(async () => (await host.inbox()).length === 1);
    const item = (await host.inbox())[0]!;
    if (item.kind !== "proposal") throw new Error("expected proposal");
    await host.acceptProposal(item.id, item.proposal);
    expect((await host.areas()).map((a) => a.id)).toEqual(["repo", "core"]);
    expect((await host.tasks()).map((t) => t.title)).toEqual(["任务一"]);
  });

  it("rewrites a table's schema in definition.yaml and keeps renamed cells", async () => {
    const host = await open();
    const row = await host.saveRow("requirements", {
      values: { title: "支持 OAuth", priority: "高" },
    });
    const next = await host.saveTable({
      id: "requirements",
      title: "需求池",
      columns: [{ key: "channel", label: "渠道", type: "select", options: ["高", "中", "低"] }],
      renames: { priority: "channel" },
    });
    expect(next.columns.map((c) => c.key)).toEqual([
      "title",
      "status",
      "area",
      "assignee",
      "desc",
      "source",
      "task",
      "channel",
    ]);
    const reopened = await open("state2");
    const table = (await reopened.tables()).find((t) => t.id === "requirements")!;
    expect(table.title).toBe("需求池");
    const saved = table.rows.find((r) => r.id === row.id)!;
    expect(saved.values.channel).toBe("高");
    expect("priority" in saved.values).toBe(false);
    expect(readFileSync(workFile("definition.yaml"), "utf8")).toContain("channel");
  });

  it("keeps record tables as nodes in .work and links a row to a task", async () => {
    const host = await open();
    expect((await host.tables()).map((t) => [t.id, t.rows.length])).toEqual([
      ["requirements", 0],
      ["bugs", 0],
    ]);
    await host.saveArea(core({ owner: null }));
    const row = await host.saveRow("requirements", {
      values: { title: "支持 OAuth 登录", desc: "微信与 GitHub", status: "ready", area: "core" },
    });
    expect(row.id).toMatch(/^req-/);
    expect(row.values).toMatchObject({ status: "ready", area: "core", task: "" });
    expect(readFileSync(workFile("nodes.yaml"), "utf8")).toContain(row.id);
    const task = await host.rowToTask("requirements", row.id);
    expect(task).toMatchObject({
      title: "支持 OAuth 登录",
      goal: "微信与 GitHub",
      acceptance: "",
      areaId: row.id,
      assignee: null,
    });

    const again = await open();
    const requirements = (await again.tables()).find((t) => t.id === "requirements")!;
    expect(requirements.columns.map((c) => c.key)).toContain("priority");
    expect(requirements.rows[0]?.values.task).toBe(task.id);
    expect((await again.tables()).some((t) => t.id === "bugs")).toBe(true);
    // A row that still has a task under it stays; the task goes first.
    await expect(again.deleteRow("requirements", row.id)).rejects.toThrow();
    await again.deleteTask(task.id);
    await again.deleteRow("requirements", row.id);
    expect((await again.tables()).find((t) => t.id === "requirements")?.rows).toEqual([]);
  });

  it("persists annotations and the coordinator across a reopen", async () => {
    const host = await open();
    expect((await host.project())?.coordinatorId).toBeNull();
    await host.saveAgent(ada);
    await host.updateProject({ coordinatorId: "ada" });
    const created = await host.saveAnnotation({
      path: "README.md",
      quote: "# demo",
      comment: "改成产品名",
      author: "human",
      taskId: null,
    });
    const updated = await host.saveAnnotation({ ...created, comment: "改成 Align" });
    expect(updated).toMatchObject({ id: created.id, createdAt: created.createdAt });
    await expect(host.saveAnnotation({ ...created, path: "../outside.md" })).rejects.toThrow();

    const again = await open();
    expect((await again.project())?.coordinatorId).toBe("ada");
    expect(readFileSync(workFile("project.yaml"), "utf8")).toContain("coordinatorId: ada");
    expect(existsSync(workFile("annotations.yaml"))).toBe(true);
    expect(await again.annotations()).toEqual([updated]);
    await again.deleteAnnotation(created.id);
    expect(await again.annotations()).toEqual([]);
    await again.updateProject({ coordinatorId: null });
    expect((await again.project())?.coordinatorId).toBeNull();
  });

  it("keeps the shared understanding under .work/understanding", async () => {
    const host = await open();
    await host.saveArea(core({ owner: null }));
    const changes: string[] = [];
    host.subscribe((change) => changes.push(change.collection));
    expect((await host.understanding(null)).goal.text).toBe("");
    const project = await host.updateUnderstanding(null, "goal", "先把登录做稳。", "human");
    expect(project.goal).toMatchObject({ text: "先把登录做稳。", source: "human" });
    const area = await host.updateUnderstanding("core", "current", "只剩 OAuth 回调。", "agent");
    expect(area.current.source).toBe("agent");
    expect(existsSync(workFile("understanding/project.md"))).toBe(true);
    expect(readFileSync(workFile("understanding/core.md"), "utf8")).toContain("只剩 OAuth 回调。");
    expect(changes).toContain("understanding");
    await expect(host.updateUnderstanding("nope", "goal", "x", "human")).rejects.toThrow();

    const again = await open();
    expect((await again.understanding(null)).goal.text).toBe("先把登录做稳。");
    expect((await again.understanding("core")).current.text).toBe("只剩 OAuth 回调。");
  });

  it("creates a canvas under .work/canvas and lets the registered file be written", async () => {
    const host = await open();
    const canvas = await host.createCanvas({ title: "登录流程" });
    expect(canvas).toMatchObject({
      kind: "canvas",
      ownerId: "repo",
      path: ".work/canvas/登录流程.excalidraw.json",
    });
    expect((await host.contextResources()).some((r) => r.id === canvas.id)).toBe(true);
    expect((await host.listFiles()).some((f) => f.path === canvas.path)).toBe(true);
    expect(JSON.parse(await host.readFile(canvas.path))).toMatchObject({ type: "excalidraw" });
    await host.writeFile(canvas.path, '{"type":"excalidraw","elements":[1]}');
    expect(await host.readFile(canvas.path)).toContain('"elements":[1]');
    const second = await host.createCanvas({ title: "登录流程" });
    expect(second.path).toBe(".work/canvas/登录流程-2.excalidraw.json");
    await expect(host.createCanvas({ title: "x", owner: "nope" })).rejects.toThrow();
  });

  it("chats with an idle agent without a task, in the repo root, and reads file history", async () => {
    const host = await open();
    await host.saveAgent(ada);
    const run = await host.say({ agentId: "ada" }, "你好，先看看仓库");
    expect(run).toMatchObject({ taskId: "", workspaceId: "", agentId: "ada" });
    await waitFor(async () => (await host.runs()).find((r) => r.id === run.id)?.outcome === "done");
    const events: TimelineEvent[] = [];
    for await (const e of host.runStream(run.id)) events.push(e);
    expect(events.some((e) => e.kind === "message" && e.role === "human")).toBe(true);
    expect(events.some((e) => e.kind === "message" && e.role === "agent")).toBe(true);
    expect(await host.workspaces()).toEqual([]);

    const history = await host.fileHistory("README.md");
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ author: "t", subject: "init" });
    expect(await host.fileHistory("missing.md")).toEqual([]);

    // Any file in the repository can be read; only registered documents can be written.
    const committed = await host.readFile("README.md");
    await expect(host.writeFile("README.md", `${committed}\n改了一行\n`)).rejects.toThrow();
    writeFileSync(join(repo, "README.md"), `${committed}\n改了一行\n`);
    expect(await host.readFileAt("README.md", "HEAD")).toBe(committed);
    expect(await host.readFileAt("README.md", history[0]!.hash)).toBe(committed);
    await expect(host.readFileAt("../outside.md", "HEAD")).rejects.toThrow();
    await expect(host.readFile("../outside.md")).rejects.toThrow();
  });

  /*
   * The session's pure forwards are generated from `HOST_METHODS`, so what a
   * compiler cannot see is the step from that list to a live object. A name the
   * generator did not cover is not a type error — `Host` declares most members
   * optional — it is an RPC reply of "method not available", i.e. a feature
   * that is simply missing from the product.
   */
  it("answers to every method the protocol serves, and says so when no project is open", async () => {
    const host = new RealHost({ stateDir: join(dir, "surface") });
    hosts.push(host);
    const members = host as unknown as Record<string, unknown>;

    expect(HOST_METHODS.filter((name) => typeof members[name] !== "function")).toEqual([]);

    // Reads still answer empty before a project is open…
    expect(await host.tasks()).toEqual([]);
    expect(await host.workspaceUsage()).toEqual({ worktrees: [], runs: { bytes: 0, runs: 0 } });
    // …and a call that needs one names that, rather than being absent.
    const noProject = hostText(undefined).errors.noProject;
    expect(() => host.understanding(null)).toThrow(noProject);
    expect(() => host.createTask({ title: "写文件", areaId: "core" })).toThrow(noProject);
  });
});

describe("forgetting a project", () => {
  it("drops it from the recent list and returns the session to no project", async () => {
    const host = await open();
    const changes: string[] = [];
    host.subscribe((change) => changes.push(change.collection));
    expect((await host.recentProjects()).map((p) => p.repoRoot)).toContain(realpathSync(repo));
    const remaining = await host.forgetProject(repo);
    expect(remaining.map((p) => p.repoRoot)).not.toContain(repo);
    expect((await host.recentProjects()).length).toBe(remaining.length);
    expect(await host.project()).toBeNull();
    expect(changes).toContain("project");
    await host.openProject(repo);
    expect((await host.recentProjects()).map((p) => p.repoRoot)).toContain(realpathSync(repo));
  });
});

describe("deleting a task with its subtasks", () => {
  it("removes them together and strips references, but refuses without the option", async () => {
    const host = await open();
    await host.saveAgent(ada);
    await host.saveArea(core());
    const parent = await host.createTask({ title: "父", areaId: "core" });
    const child = await host.createTask({ title: "子", areaId: "core", parentId: parent.id });
    const other = await host.createTask({
      title: "后续",
      areaId: "core",
      dependsOn: [parent.id, child.id],
    });
    await expect(host.deleteTask(parent.id)).rejects.toThrow();
    await host.deleteTask(parent.id, { withContents: true });
    const left = await host.tasks();
    expect(left.map((t) => t.id)).toEqual([other.id]);
    expect(left[0]?.dependsOn).toEqual([]);
  });
});

describe("documents registered on a node", () => {
  it("persists them in nodes.yaml, reads them back and hands the live ones to a dispatch", async () => {
    const host = await open();
    await host.saveAgent(ada);
    mkdirSync(join(repo, "docs"));
    writeFileSync(join(repo, "docs/spec.md"), "# 规格\n\n会话 cookie 名固定为 ca_session。\n");
    const saved = await host.saveArea(core({ docs: ["docs/spec.md", "docs/gone.md"] }));
    expect(saved.docs).toEqual(["docs/spec.md", "docs/gone.md"]);
    expect(readFileSync(workFile("nodes.yaml"), "utf8")).toContain("docs/spec.md");
    await expect(host.saveArea(core({ docs: ["../outside.md"] }))).rejects.toThrow();
    const task = await host.createTask({ title: "写文件", areaId: "core", goal: "最初方案" });
    const goal = "## 本次工作\n保留现有登录流程，只修复回调校验。";
    await host.updateTask(task.id, { goal });

    const again = await open();
    expect((await again.tasks()).find((item) => item.id === task.id)?.goal).toBe(goal);
    expect((await again.areas()).find((a) => a.id === "core")?.docs).toEqual([
      "docs/spec.md",
      "docs/gone.md",
    ]);

    await again.dispatch(task.id);
    await inReview(again, task.id);
    const prompt = lastInvocation(log, "codex")!.prompt;
    expect(prompt).toContain("docs/spec.md");
    expect(prompt).toContain("会话 cookie 名固定为 ca_session");
    expect(prompt).toContain(goal);
    expect(prompt).not.toContain("docs/gone.md");
    const timeline = await again.taskTimeline(task.id);
    expect(
      timeline.some((e) => e.kind === "progress" && e.text.includes("docs/gone.md")),
      "the Run should say which registered document it skipped",
    ).toBe(true);
  });

  it("drops a node's own docs when saveArea is given an empty list", async () => {
    const host = await open();
    await host.saveArea(core({ owner: null, docs: ["README.md"] }));
    expect((await host.saveArea(core({ owner: null, docs: [] }))).docs).toEqual([]);
    expect((await host.areas()).find((a) => a.id === "core")?.docs).toEqual([]);
  });
});

describe("what a coordinator writes", () => {
  /** The Host's own write path: `WorkflowFiles` for the files, `RunStore` for the Run. */
  async function opened() {
    const host = await open();
    await host.saveAgent(ada);
    await host.saveArea(core());
    const files = new WorkflowFiles(repo);
    const store = new RunStore(repo, join(dir, "changes-state"));
    await store.load();
    const project = await files.readProject();
    const deps: CoreDeps = {
      files,
      store,
      project: () => project,
      text: () => hostText(project.language),
      emit: () => undefined,
    };
    return { host, deps, store };
  }

  it("says on the run what it created and puts the file back when undone", async () => {
    const { host, deps, store } = await opened();
    const nodesPath = workFile("nodes.yaml");
    const before = readFileSync(nodesPath, "utf8");
    const created = await recordChange(
      deps,
      { runId: "run-chat", kind: "task.create", paths: [".work/nodes.yaml"] },
      () => host.createTask({ title: "加验证码", areaId: "core" }),
      (task) => hostText("zh").events.taskCreated(task.id, task.title),
    );
    expect(readFileSync(nodesPath, "utf8")).toContain(created.id);
    const said = store.events.get("run-chat")?.at(-1);
    if (said?.kind !== "message") throw new Error("expected a system message on the run");
    expect(said.role).toBe("system");
    expect(said.text).toContain(created.id);

    await revertChange(deps, said.changeId!);
    expect(readFileSync(nodesPath, "utf8")).toBe(before);
    expect((await host.tasks()).some((t) => t.id === created.id)).toBe(false);
    await expect(host.revertAlignChange("chg-nope")).rejects.toThrow(/写入记录/);
    store.close();
  });

  it("rejects the whole undo before touching a matching file when another file has a later edit", async () => {
    const { host, deps, store } = await opened();
    await recordChange(
      deps,
      { runId: "run-chat", kind: "task.create", paths: [".work/nodes.yaml", ".work/agents.yaml"] },
      async () => {
        await host.createTask({ title: "Recorded task", areaId: "core" });
        await host.saveAgent({ ...ada, name: "Recorded Agent" });
      },
      () => "recorded",
    );
    const message = store.events.get("run-chat")!.at(-1)!;
    if (message.kind !== "message") throw new Error("missing change receipt");
    await host.saveAgent({ ...ada, name: "Later human edit" });
    const nodes = readFileSync(workFile("nodes.yaml"), "utf8");
    await expect(revertChange(deps, message.changeId!)).rejects.toThrow("CHANGE_CONTENT_CONFLICT");
    expect(readFileSync(workFile("nodes.yaml"), "utf8")).toBe(nodes);
    expect((await host.agents()).find((agent) => agent.id === ada.id)?.name).toBe(
      "Later human edit",
    );
    store.close();
  });

  it("asks who owns a task nobody owns instead of losing the dispatch", async () => {
    const host = await open();
    await host.saveAgent(ada);
    await host.saveArea(core({ owner: null }));
    const task = await host.createTask({ title: "写文件", areaId: "core" });

    await expect(host.dispatch(task.id)).rejects.toThrow(/没有负责人/);
    expect(workState(task.id)).toBe("draft");
    const item = (await host.inbox()).find((i) => i.kind === "assign");
    if (item?.kind !== "assign") throw new Error("expected an assign item");
    expect(item).toMatchObject({ taskId: task.id, candidates: ["ada"] });

    await host.resolveInbox(item.id, "ada");
    expect((await host.runs()).some((r) => r.taskId === task.id)).toBe(true);
    expect((await host.tasks()).find((t) => t.id === task.id)?.assignee).toEqual({
      kind: "agent",
      id: "ada",
    });
    expect(
      parse(readFileSync(workFile("nodes.yaml"), "utf8")).nodes.find(
        (node: { id: string }) => node.id === task.id,
      ).assignment,
    ).toEqual({ kind: "agent", id: "ada" });
    await inReview(host, task.id);
  });
});

describe("agent settings", () => {
  it("rejects an unknown runtime before an Agent can be dispatched", async () => {
    const host = await open();
    await expect(host.saveAgent({ ...ada, runtime: "acp:not-installed" })).rejects.toThrow(
      /unknown runtime acp:not-installed/,
    );
    // Retiring an old Agent remains possible even if its runtime disappeared
    // from the current catalog.
    await expect(
      host.saveAgent({ ...ada, runtime: "acp:not-installed", archived: true }),
    ).resolves.toMatchObject({ archived: true, runtime: "acp:not-installed" });
  });

  it("runs a shared-isolation agent in the repo root, with no worktree to merge", async () => {
    const host = await open();
    await host.saveAgent({ ...ada, isolation: "shared" });
    await host.saveArea(core());
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    const run = await host.dispatch(task.id);
    await inReview(host, task.id);

    const ws = (await host.workspaces()).find((w) => w.taskId === task.id)!;
    expect(ws).toMatchObject({ kind: "shared", branch: null, path: repo });
    expect(realpathSync(lastInvocation(log, "codex")!.cwd)).toBe(realpathSync(repo));
    expect(existsSync(join(repo, ".align-worktrees"))).toBe(false);
    expect(existsSync(join(repo, "agent-output.txt"))).toBe(true);

    await host.merge(run.id);
    expect((await host.tasks()).find((t) => t.id === task.id)?.status).toBe("done");
    expect(
      execFileSync("git", ["show", "HEAD:agent-output.txt"], { cwd: repo }).toString(),
    ).toContain("hello from agent");
    expect(await host.workspaces()).toEqual([]);
  });

  it("refuses an archived agent and stops inheriting it as the owner", async () => {
    const host = await open();
    await host.saveAgent({ ...ada, archived: true });
    await host.saveArea(core());
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    await expect(host.dispatch(task.id, { kind: "agent", id: "ada" })).rejects.toThrow(/已归档/);
    await expect(host.dispatch(task.id)).rejects.toThrow(/没有负责人/);

    await host.saveAgent({ ...ada, archived: false, instructions: "只改 src 下的文件。" });
    expect((await host.dispatch(task.id)).agentId).toBe("ada");
    await inReview(host, task.id);
    expect(lastInvocation(log, "codex")!.prompt).toContain("只改 src 下的文件。");
  });

  it("persists effort in agents.yaml and defaults it to the provider default", async () => {
    const host = await open();
    expect((await host.saveAgent(ada)).effort).toBe("");
    await host.saveAgent({ ...ada, id: "bob", name: "Bob", effort: "high" });
    expect(readFileSync(workFile("agents.yaml"), "utf8")).toContain("effort: high");
    await expect(host.saveAgent({ ...ada, id: "../x" })).rejects.toThrow();

    const again = await open();
    expect((await again.agents()).map((a) => [a.id, a.effort])).toEqual([
      ["ada", ""],
      ["bob", "high"],
    ]);
  });
});

describe("project language", () => {
  it("defaults to zh, persists in project.yaml and switches every Host-authored text", async () => {
    const host = await open();
    expect((await host.project())?.language).toBe("zh");
    await host.updateProject({ language: "en" });
    expect(readFileSync(workFile("project.yaml"), "utf8")).toContain("language: en");

    const again = await open();
    expect((await again.project())?.language).toBe("en");
    await again.saveAgent({ ...ada, instructions: "Only touch files under src." });
    await again.saveArea(core({ title: "Core", docs: ["docs/gone.md"] }));
    await expect(again.dispatch("nope")).rejects.toThrow("Unknown task nope");

    const task = await again.createTask({
      title: "Write the file",
      areaId: "core",
      acceptance: "agent-output.txt exists",
    });
    await again.dispatch(task.id);
    await inReview(again, task.id);
    expect(lastInvocation(log, "codex")!.prompt).toContain("Only touch files under src.");
    const timeline = await again.taskTimeline(task.id);
    expect(
      timeline.some(
        (e) =>
          e.kind === "progress" &&
          e.text === "Skipped registered documents that no longer exist: docs/gone.md",
      ),
    ).toBe(true);
    for (const e of timeline)
      if (e.kind === "progress" || (e.kind === "status" && e.summary))
        expect(e.kind === "progress" ? e.text : e.summary).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it("proposes a tree in English and lands an English inbox item", async () => {
    const host = await open();
    await host.updateProject({ language: "en" });
    await host.saveAgent(ada);
    await host.updateProject({ coordinatorId: "ada" });
    await host.proposeTree("ada", "", { effort: "low" });
    await waitFor(async () => (await host.inbox()).length === 1);
    const item = (await host.inbox())[0]!;
    expect(item.title).toBe("Initial work tree proposal");
    // The proposal lands mid-turn (plan.propose); the Run's summary is written when the turn ends.
    await waitFor(async () =>
      Boolean((await host.runs()).find((r) => r.id === item.runId)?.summary),
    );
    const run = (await host.runs()).find((r) => r.id === item.runId)!;
    expect(run).toMatchObject({ effort: "low", summary: "The proposal is in the Inbox." });
    expect(lastInvocation(log, "codex")!.argv).toContain('model_reasoning_effort="low"');
  });
});
