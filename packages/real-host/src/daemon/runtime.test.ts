import { expect, it } from "vitest";

import type { SessionOptions } from "../runtime/types.js";
import type { DaemonHub, RegisteredRuntime, TaskHandlers } from "./hub.js";
import type { DaemonTask } from "./protocol.js";
import { createDaemonRuntime } from "./runtime.js";

/** The hub as the runtime sees it: tasks go in, the daemon's reports come back. */
function fakeHub(report: (task: DaemonTask, handlers: TaskHandlers) => void) {
  const tasks: DaemonTask[] = [];
  const runtime: RegisteredRuntime = {
    id: "rt-claude",
    provider: "claude",
    version: "1",
    models: [],
  };
  const hub = {
    start: async () => undefined,
    runtimes: async () => [runtime],
    runtime: () => runtime,
    withModels: async () => runtime,
    enqueue: (task: DaemonTask, handlers: TaskHandlers) => {
      tasks.push(task);
      queueMicrotask(() => report(task, handlers));
      return task.id;
    },
    supplement: () => false,
    cancel: () => undefined,
  } as unknown as DaemonHub;
  return { hub, tasks };
}

const options = (over: Partial<SessionOptions> = {}): SessionOptions => ({
  runId: "run-1",
  cwd: "/repo",
  model: "",
  effort: "",
  systemPrompt: "You review code.",
  mcpServers: [{ name: "align", command: "node", args: ["shim.js"], env: { ALIGN_TOKEN: "t" } }],
  env: {},
  resume: null,
  skills: [{ name: "align", description: "Align", content: "# Align", files: [] }],
  isolation: "worktree",
  identity: { agentId: "agent-uuid", agentName: "Ada", conversationId: "conv-uuid" },
  ...over,
});

it("runs dispatched work as a worktree task and hands back the branch the daemon delivered", async () => {
  const { hub, tasks } = fakeHub((task, handlers) => {
    handlers.onSession("sess-1", "/daemon/task/workdir");
    handlers.onComplete({
      output: "done",
      branch: "agent/ada/chat-1234",
      workDir: "/daemon/task/workdir",
    });
  });
  const runtime = createDaemonRuntime({ key: "claude", kind: "sidecar", provider: "claude" }, hub);

  const first = await (await runtime.openSession(options())).prompt({ text: "Do it" }, () => {});
  expect(first).toMatchObject({
    stop: "end_turn",
    sessionId: "sess-1",
    branch: "agent/ada/chat-1234",
  });
  const task = tasks[0]!;
  expect(task.project_resources[0]!.resource_ref).toMatchObject({
    local_path: "/repo",
    execution_mode: "worktree",
  });
  expect(task.agent).toMatchObject({
    id: "agent-uuid",
    name: "Ada",
    instructions: "You review code.",
    skills: [{ name: "align", content: "# Align" }],
    mcp_config: { mcpServers: { align: { command: "node", args: ["shim.js"] } } },
  });
  expect(task.chat_session_id).toBe("conv-uuid");

  expect(first.workDir).toBe("/daemon/task/workdir");

  // A later Run of the same conversation (a new session object, possibly in a
  // new Host) continues the provider session where the daemon left it.
  await (
    await runtime.openSession(options({ resume: "sess-1", resumeWorkDir: first.workDir ?? null }))
  ).prompt({ text: "Again" }, () => {});
  expect(tasks[1]).toMatchObject({
    chat_session_id: "conv-uuid",
    prior_session_id: "sess-1",
    prior_work_dir: "/daemon/task/workdir",
  });

  // In place, the directory itself is where the session lives.
  const { isolation: _isolation, identity: _identity, ...inPlace } = options({ resume: "sess-2" });
  await (await runtime.openSession(inPlace)).prompt({ text: "Chat" }, () => {});
  expect(tasks[2]!.project_resources[0]!.resource_ref.execution_mode).toBe("in_place");
  expect(tasks[2]).toMatchObject({ prior_session_id: "sess-2", prior_work_dir: "/repo" });
});

it("returns text the agent never received so the turn after it can carry it", async () => {
  const { hub } = fakeHub((_task, handlers) => {
    handlers.onUndelivered("late thought");
    handlers.onComplete({ output: "done" });
  });
  const session = await createDaemonRuntime(
    { key: "claude", kind: "sidecar", provider: "claude" },
    hub,
  ).openSession(options());
  const result = await session.prompt({ text: "Do it" }, () => {});
  expect(result.unsent).toEqual(["late thought"]);
  // No turn is running any more, and nothing takes the text silently.
  await expect(session.steer("too late")).rejects.toThrow(/ended/);
});
