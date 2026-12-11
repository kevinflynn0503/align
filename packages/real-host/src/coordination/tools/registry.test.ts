import { COMMANDS, type Area, type Run, type Task } from "@align/contracts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { RunStore } from "../../work/run-store.js";
import { createRegistry } from "./commands/index.js";
import { CommandError, type CommandContext, type CommandDeps } from "./registry.js";
import { stubHost, type StubOverrides } from "./stub-host.fixture.js";

/**
 * The registry gives every caller the same flat command table; the run's token
 * only says who made the call.
 */

const registry = createRegistry();
let dir: string;
let store: RunStore;
const written: { path: string; content: string }[] = [];

const task: Task = {
  id: "t-1",
  title: "写文件",
  areaId: "core",
  parentId: null,
  status: "todo",
  assignee: { kind: "agent", id: "ada" },
  acceptance: "",
  createdAt: "",
  updatedAt: "",
};

const area: Area = {
  id: "core",
  title: "核心",
  parentId: null,
  owner: { kind: "agent", id: "ada" },
  paths: [],
  dir: "core",
  summary: "",
  docs: [],
};

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "align-registry-"));
  store = new RunStore("/repo", dir);
  await store.load();
  written.length = 0;
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function ctx(caller: "run" | "user", overrides: StubOverrides = {}): CommandContext {
  const deps: CommandDeps = {
    host: stubHost({
      taskList: [task],
      areaList: [area],
      writeFile: async (path, content) => void written.push({ path, content }),
      readFile: async () => "",
      ...overrides,
    }),
    store,
    bridge: {
      ask: async () => ({ kind: "question" as const, answer: "" }),
      declareSummary: () => undefined,
      guardSend: () => null,
      recordSend: () => undefined,
      url: () => "http://127.0.0.1:1",
    },
  };
  return {
    runId: caller === "user" ? null : "run-1",
    agentId: caller === "user" ? null : "ada",
    taskId: caller === "user" ? null : task.id,
    agentName: "Ada",
    language: "zh",
    project: null,
    deps,
  };
}

const failure = async (
  caller: "run" | "user",
  name: string,
  args: Record<string, unknown> = {},
  overrides: StubOverrides = {},
) => {
  try {
    await registry.run(ctx(caller, overrides), name, args);
    return null;
  } catch (error) {
    return error as CommandError;
  }
};

describe("the command registry", () => {
  it("has a handler for every command in the table and shows all of them to every caller", () => {
    expect(registry.missing(COMMANDS)).toEqual([]);
    expect(registry.descriptors().map((d) => d.name)).toEqual(COMMANDS.map((c) => c.name));
  });

  it("lets a worker run create a task and dispatch it", async () => {
    const started = { id: "run-2", taskId: "t-new", agentId: "ada" } as Run;
    const created = { ...task, id: "t-new", title: "split" };
    let dispatched = "";
    const overrides: StubOverrides = {
      createTask: async () => created,
      dispatch: async (id) => ((dispatched = id), started),
      taskList: [task, created],
    };
    const made = await registry.run(ctx("run", overrides), "task.create", {
      title: "split",
      area: "core",
    });
    expect(made).toMatchObject({ task: { id: "t-new" } });
    const result = await registry.run(ctx("run", overrides), "task.dispatch", { id: "t-new" });
    expect(dispatched).toBe("t-new");
    expect(result).toMatchObject({ runId: "run-2" });
  });

  it("lets any run create channels and propose a plan", async () => {
    const saved: string[] = [];
    await registry.run(
      ctx("run", { saveArea: async (input) => (saved.push(input.id), { ...area, id: input.id }) }),
      "area.create",
      { id: "docs", title: "Docs" },
    );
    const proposed = await registry.run(
      ctx("run", { submitProposal: async () => ({ inboxItemId: "inbox-1" }) }),
      "plan.propose",
      { areas: [], tasks: [] },
    );
    expect(saved).toEqual(["docs"]);
    expect(proposed).toMatchObject({ inboxItemId: "inbox-1" });
  });

  it("names an unknown command instead of guessing", async () => {
    const unknown = await failure("user", "task.explode");
    expect(unknown?.code).toBe("unknown_command");
    expect(unknown?.message).toContain("task.explode");
  });

  it("lets a run write any repository file the Host accepts", async () => {
    await registry.run(ctx("run"), "file.write", { path: "src/x.ts", content: "y" });
    expect(written).toEqual([{ path: "src/x.ts", content: "y" }]);
  });

  it("accepts the MCP name of a command as well as its dotted name", async () => {
    await registry.run(ctx("run"), "task_progress", { text: "读完了" });
    expect(store.events.get("run-1")).toMatchObject([
      { kind: "progress", text: "读完了" },
      { kind: "message", role: "agent", text: "读完了", writebackSource: "mcp" },
    ]);
  });

  it("keeps done with review: a run cannot set done, task_done hands the candidate over", async () => {
    const refused = await failure("run", "task.update", { id: task.id, status: "done" });
    expect(refused?.code).toBe("use_task_done");
    await registry.run(ctx("run"), "task.done", { summary: "verified" });
    expect(store.events.get("run-1")).toMatchObject([
      { kind: "message", role: "agent", text: "verified", writebackSource: "mcp" },
    ]);
  });

  it("asks for a missing required argument by name, hinting the usage line", async () => {
    const bad = await failure("user", "task.send", { taskId: "t-1" });
    expect(bad?.code).toBe("bad_args");
    expect(bad?.message).toContain("text");
    expect(bad?.hint).toBe("align task send <taskId> <text> [--wait] [--timeout <timeout>]");
  });
});
