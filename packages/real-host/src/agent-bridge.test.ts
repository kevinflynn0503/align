import type { Project, Task } from "@align/contracts";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AgentBridge } from "./coordination/agent-bridge.js";
import { RunStore } from "./work/run-store.js";
import { stubHost, type StubOverrides } from "./coordination/tools/stub-host.fixture.js";

/**
 * Drives the real stdio shim the CLIs would spawn: initialize → tools/list →
 * tools/call task_ask, then answers from the Inbox side. The shim now renders
 * its tool list from the command registry, so the five original names have to
 * keep working through it.
 */

let dir: string;
let store: RunStore;
let bridge: AgentBridge;
let project: Project;
let projectWrites: string[];

const run = {
  id: "run-1",
  taskId: "t-1",
  agentId: "ada",
  workspaceId: "",
  model: "",
  effort: "",
  outcome: "running" as const,
  startedAt: "",
  endedAt: null,
  summary: null,
  changedFiles: 0,
  lastActivity: "",
};

beforeEach(async () => {
  projectWrites = [];
  dir = mkdtempSync(join(tmpdir(), "align-bridge-"));
  store = new RunStore("/repo", join(dir, "state"));
  await store.load();
  project = {
    id: "demo",
    name: "demo",
    repoRoot: "/repo",
    checks: [],
    defaultProvider: "codex",
    coordinatorId: null,
    language: "zh",
  };
  bridge = new AgentBridge(
    store,
    stubHost({
      project: () => project,
      ...hostStub(),
      writeFile: async (path) => {
        projectWrites.push(path);
      },
    }),
    {
      repoRoot: "/repo",
      stateDir: join(dir, "state"),
      cliEntryPath: join(dir, "cli.js"),
      project: async () => project,
    },
  );
  await bridge.start();
});

afterEach(async () => {
  await bridge.stop();
  rmSync(dir, { recursive: true, force: true });
});

const target: Task = {
  id: "t-2",
  title: "定接口",
  areaId: "docs",
  parentId: null,
  status: "todo",
  assignee: { kind: "agent", id: "bob" },
  acceptance: "",
  createdAt: "",
  updatedAt: "",
};

/** Just enough project for `task.create` and `task.send` to reach their target. */
function hostStub(): StubOverrides {
  return {
    taskList: [target],
    areaList: [
      {
        id: "docs",
        title: "文档",
        parentId: null,
        owner: { kind: "agent", id: "bob" },
        paths: [],
        dir: "docs",
        summary: "",
        docs: [],
      },
    ],
    agentList: [
      {
        id: "bob",
        name: "Bob",
        provider: "codex",
        model: "",
        instructions: "",
        isolation: "shared",
        effort: "",
        archived: false,
      },
    ],
    taskTimeline: async () =>
      [...(store.events.get("run-2") ?? [])].map((e) => ({ ...e, runId: "run-2" })),
    createTask: async (input) => ({
      ...target,
      id: "t-new",
      title: input.title,
      areaId: input.areaId,
    }),
    say: async () => {
      const chat = { ...run, id: "run-2", taskId: target.id };
      store.runs.set(chat.id, chat);
      return chat;
    },
  };
}

const context = (language: "zh" | "en") => async () => ({
  run,
  task: null,
  context: [],
  checks: ["pnpm test"],
  agentName: "Ada",
  language,
});

it("gives a formal conversation the same tools as any run, so a write goes through", async () => {
  const question = { ...run, taskId: "", conversationId: "question" };
  store.runs.set(question.id, question);
  const token = bridge.register(question.id, async () => ({
    ...(await context("zh")()),
    run: question,
  }));
  const headers = { "content-type": "application/json", "x-align-token": token };
  const listed = (await (await fetch(`${bridge.url}/commands`, { headers })).json()) as {
    commands: { name: string }[];
  };
  expect(listed.commands.map((command) => command.name)).toEqual(
    expect.arrayContaining(["file.write", "file.read", "task.create", "plan.propose"]),
  );
  const created = (await (
    await fetch(`${bridge.url}/command`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "task.create", args: { title: "新任务", area: "docs" } }),
    })
  ).json()) as { result?: unknown; error?: unknown };
  expect(created.error).toBeUndefined();
  expect(created.result).toMatchObject({ task: { id: "t-new" } });
});

const ask = (token: string, args: Record<string, unknown>) =>
  fetch(`${bridge.url}/command`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-align-token": token },
    body: JSON.stringify({ name: "task.ask", args }),
  }).then((r) => r.json() as Promise<{ result: Record<string, unknown> }>);

const untilInbox = async () => {
  for (let i = 0; i < 100 && store.inbox.size === 0; i++)
    await new Promise((r) => setTimeout(r, 20));
  return [...store.inbox.values()][0]!;
};

function shim(token: string) {
  const child = spawn(
    process.execPath,
    [join(import.meta.dirname, "..", "dist", "coordination", "mcp-stdio.js")],
    {
      env: { ...process.env, ALIGN_BRIDGE_URL: bridge.url, ALIGN_TOKEN: token },
      stdio: ["pipe", "pipe", "inherit"],
    },
  );
  const replies: Record<string, unknown>[] = [];
  let buffer = "";
  child.stdout.on("data", (c: Buffer) => {
    buffer += c.toString("utf8");
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (line.trim()) replies.push(JSON.parse(line));
    }
  });
  const send = (o: unknown) => child.stdin.write(JSON.stringify(o) + "\n");
  const until = async (id: number) => {
    for (let i = 0; i < 200; i++) {
      const r = replies.find((x) => x.id === id);
      if (r) return r;
      await new Promise((res) => setTimeout(res, 25));
    }
    throw new Error(`no reply for ${id}`);
  };
  return { send, until, kill: () => child.kill() };
}

type Listed = { tools: { name: string; description: string; inputSchema: unknown }[] };

describe("AgentBridge over the stdio shim", () => {
  it("lists tools, records progress, and parks task_ask until a human answers", async () => {
    store.runs.set(run.id, run);
    const token = bridge.register(run.id, context("zh"));
    const s = shim(token);
    try {
      s.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
      expect(((await s.until(1)).result as { serverInfo: { name: string } }).serverInfo.name).toBe(
        "align",
      );
      s.send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      const listed = ((await s.until(2)).result as Listed).tools;
      expect(listed.map((t) => t.name)).toContain("task_ask");
      // Tool descriptions are for the agent: English whatever the project language.
      expect(listed.find((t) => t.name === "task_ask")?.description).toMatch(/Ask the human/);
      // OpenCode asks for these on connect (real run 2026-09-06: -32601 in its log).
      s.send({ jsonrpc: "2.0", id: 20, method: "prompts/list" });
      expect((await s.until(20)).result).toEqual({ prompts: [] });
      s.send({ jsonrpc: "2.0", id: 21, method: "resources/list" });
      expect((await s.until(21)).result).toEqual({ resources: [] });

      s.send({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "task_progress", arguments: { text: "读完了" } },
      });
      await s.until(3);
      expect(
        store.events.get(run.id)?.some((e) => e.kind === "progress" && e.text === "读完了"),
      ).toBe(true);

      s.send({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "task_ask", arguments: { title: "用哪个库？", options: ["a", "b"] } },
      });
      const item = await untilInbox();
      expect(item.kind).toBe("question");
      expect(store.runs.get(run.id)?.outcome).toBe("waiting_human");

      expect(bridge.answer(item.id, "b")).toBe(true);
      expect(bridge.answer(item.id, "a")).toBe(false);
      const reply = (await s.until(4)).result as { content: { text: string }[] };
      expect(JSON.parse(reply.content[0]!.text)).toEqual({ kind: "question", answer: "b" });
      expect(store.runs.get(run.id)?.outcome).toBe("running");
    } finally {
      s.kill();
    }
  });

  it("describes its tools in English for an English project, five original names included", async () => {
    store.runs.set(run.id, run);
    const s = shim(bridge.register(run.id, context("en")));
    try {
      s.send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
      const listed = ((await s.until(1)).result as Listed).tools;
      expect(listed.map((t) => t.name)).toEqual(
        expect.arrayContaining(["task_get", "task_progress", "task_ask", "task_done"]),
      );
      // Every run is offered the same tools, messaging another task included.
      expect(listed.map((t) => t.name)).toContain("task_send");
      for (const tool of listed) expect(tool.description).not.toMatch(/[\u4e00-\u9fff]/);
    } finally {
      s.kill();
    }
  });

  it("returns a free-text answer verbatim, even an empty one", async () => {
    store.runs.set(run.id, run);
    const token = bridge.register(run.id, context("en"));
    const pending = ask(token, { title: "Name?" });
    const item = await untilInbox();
    expect(item.kind === "question" && item.options).toEqual([]);
    expect(bridge.answer(item.id, "")).toBe(true);
    expect((await pending).result).toEqual({ kind: "question", answer: "" });
  });

  it("tells the agent when the Run ended before anyone answered", async () => {
    store.runs.set(run.id, run);
    const token = bridge.register(run.id, context("zh"));
    const pending = ask(token, { title: "still there?" });
    await untilInbox();
    await bridge.release(run.id);
    expect((await pending).result).toMatchObject({ answer: null, timedOut: true });
  });

  it("rejects unknown tokens", async () => {
    const res = await fetch(`${bridge.url}/command`, {
      method: "POST",
      headers: { "x-align-token": "nope" },
      body: "{}",
    });
    expect(res.status).toBe(401);
  });

  it("lets a worker run create a task, with no level in the way", async () => {
    store.runs.set(run.id, run);
    const token = bridge.register(run.id, context("zh"));
    const created = await fetch(`${bridge.url}/command`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-align-token": token },
      body: JSON.stringify({ name: "task.create", args: { title: "新任务", area: "docs" } }),
    }).then((r) => r.json() as Promise<{ result?: unknown; error?: unknown }>);
    expect(created.error).toBeUndefined();
    expect(created.result).toMatchObject({ task: { id: "t-new" } });
  });

  it("lets a run message another task as often as it needs, up to a generous loop backstop", async () => {
    store.runs.set(run.id, run);
    const token = bridge.register(run.id, context("zh"));
    const send = () =>
      fetch(`${bridge.url}/command`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-align-token": token },
        body: JSON.stringify({ name: "task.send", args: { taskId: "t-2", text: "在吗" } }),
      }).then(
        (r) => r.json() as Promise<{ result?: unknown; error?: { code: string; hint: string } }>,
      );
    expect((await send()).result).toMatchObject({ delivered: true });
    const second = await send();
    expect(second.error).toBeUndefined();
    expect(second.result).toMatchObject({ delivered: true });
  });

  it("publishes bridge.json and an executable align shim for a terminal", async () => {
    // One bridge per open repository, so the file lives in that repository's
    // own state directory — the one the store already keeps `state.db` in.
    const file = JSON.parse(readFileSync(join(store.dir, "bridge.json"), "utf8")) as {
      url: string;
      userToken: string;
      repoRoot: string;
      pid: number;
      startedAt: string;
    };
    expect(file).toMatchObject({ url: bridge.url, userToken: bridge.userToken, repoRoot: "/repo" });
    expect(file.pid).toBe(process.pid);
    expect(Date.parse(file.startedAt)).not.toBeNaN();

    const shimPath = join(dir, "state", "bin", "align");
    expect(readFileSync(shimPath, "utf8")).toContain(join(dir, "cli.js"));
    expect(statSync(shimPath).mode & 0o111).toBeGreaterThan(0);

    const res = await fetch(`${bridge.url}/commands`, {
      headers: { "x-align-token": file.userToken },
    });
    expect(await res.json()).toMatchObject({ language: expect.any(String) });
  });
});

describe("a run whose context cannot be read", () => {
  it("answers 500 and keeps serving instead of crashing the Host", async () => {
    const token = bridge.register("run-broken", () => Promise.reject(new Error("store gone")));
    const call = (path: string, userToken: string) =>
      fetch(`${bridge.url}${path}`, { headers: { "x-align-token": userToken } });
    expect((await call("/commands", token)).status).toBe(500);
    expect((await call("/commands", bridge.userToken)).status).toBe(200);
  });
});
