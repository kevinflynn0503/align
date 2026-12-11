/*
 * Fake `codex`, `claude` and `opencode` executables for the provider contract
 * tests. Each one:
 *
 *   1. records how it was invoked (argv, cwd, the env vars that carry the MCP
 *      injection, and the prompt it got on stdin) as one JSON line in the file
 *      named by ALIGN_FAKE_LOG, so a test can pin an argv snapshot;
 *   2. writes the JSON stream shape its real CLI writes — `codex exec --json`
 *      thread/item events, Claude's `--output-format stream-json` system /
 *      assistant / user / result envelopes, OpenCode's `run --format json`
 *      message parts;
 *   3. reports completion the way that CLI can: codex and claude call
 *      `task_done` on the align MCP server they were injected with (reading
 *      the credentials the way their real CLI would — codex from its `-c`
 *      overrides, claude from `--mcp-config`), opencode just exits with a
 *      final text part;
 *   4. (codex only) when the prompt carries the marker `[ask]`, first calls
 *      `task_ask` as a free-text question, waits for the person's answer and
 *      writes it into the output file, so a test can drive one ask round trip.
 *
 * The tool calls go straight to the AgentBridge over loopback HTTP, which is
 * exactly what `mcp-stdio.js` forwards; `agent-bridge.test.ts` covers the
 * shim's stdio half against the same endpoint.
 */

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type FakeCli = "codex" | "claude" | "opencode";

/** One recorded launch of a fake CLI. */
export interface Invocation {
  readonly cli: FakeCli;
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly prompt: string;
}

/** The output file the agent is expected to leave behind in its workspace. */
export const AGENT_OUTPUT = "agent-output.txt";

/** Put this in a task title to make the fake codex ask a free-text question first. */
export const ASK_MARKER = "[ask]";

/**
 * Put this in a task title to make the `align`-speaking fake codex send a
 * message to the task named by ALIGN_FAKE_TARGET and wait for its stop point.
 */
export const SEND_MARKER = "[send]";

const PRELUDE = (cli: FakeCli) => `#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const argv = process.argv.slice(2);
if (argv.includes("--version")) {
  console.log({ codex: "codex-cli 0.153.4", claude: "2.1.220 (Claude Code)", opencode: "opencode 1.4.7" }[${JSON.stringify(cli)}]);
  process.exit(0);
}
const prompt = fs.readFileSync(0, "utf8");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const env = {};
for (const key of ["ALIGN_BRIDGE_URL", "ALIGN_TOKEN", "OPENCODE_CONFIG"])
  if (process.env[key] !== undefined) env[key] = process.env[key];
if (process.env.ALIGN_FAKE_LOG)
  fs.appendFileSync(
    process.env.ALIGN_FAKE_LOG,
    JSON.stringify({ cli: ${JSON.stringify(cli)}, argv, cwd: process.cwd(), env, prompt }) + "\\n",
  );
const call = async (creds, name, args) => {
  if (!creds || !creds.ALIGN_BRIDGE_URL || !creds.ALIGN_TOKEN) return null;
  const res = await fetch(creds.ALIGN_BRIDGE_URL + "/command", {
    method: "POST",
    headers: { "content-type": "application/json", "x-align-token": creds.ALIGN_TOKEN },
    body: JSON.stringify({ name, args }),
  }).catch(() => null);
  if (!res) return null;
  const body = await res.json().catch(() => ({}));
  return body.result === undefined ? null : body.result;
};
const taskDone = (creds, summary) => call(creds, "task.done", { summary });
const write = (text) => fs.writeFileSync(${JSON.stringify(AGENT_OUTPUT)}, text);
`;

/**
 * `codex exec --json`: a thread id, one command, one file change, one agent
 * message, then `turn.completed`. `exec resume <id>` re-announces the same
 * thread id, like the real CLI continuing a stored thread.
 */
const FAKE_CODEX = `${PRELUDE("codex")}
const readOnly = argv.includes("read-only");
const resumed = argv.includes("resume") ? argv[argv.length - 2] : null;
const creds = {};
for (const arg of argv) {
  const m = /^mcp_servers\\.align\\.env=\\{(.*)\\}$/.exec(arg);
  if (!m) continue;
  for (const pair of m[1].split(",")) {
    const [k, v] = pair.split("=");
    creds[k] = JSON.parse(v);
  }
}
(async () => {
  out({ type: "thread.started", thread_id: resumed || "thread-1" });
  out({ type: "item.completed", item: { type: "reasoning", text: "listing the directory first" } });
  out({
    type: "item.completed",
    item: { type: "command_execution", id: "cmd-1", command: "ls", exit_code: 0, aggregated_output: "README.md" },
  });
  if (!readOnly) {
    write("hello from agent\\n");
    out({
      type: "item.completed",
      item: {
        type: "file_change",
        id: "patch-1",
        changes: [
          {
            path: ${JSON.stringify(AGENT_OUTPUT)},
            kind: "add",
            diff: "--- /dev/null\\n+++ b/${AGENT_OUTPUT}\\n@@ -0,0 +1 @@\\n+hello from agent\\n",
          },
        ],
      },
    });
  }
  if (!readOnly && prompt.includes(${JSON.stringify(ASK_MARKER)})) {
    // A free-text question: no options, and whatever the person typed comes back in \`answer\`.
    const reply = await call(creds, "task.ask", {
      kind: "question",
      title: "Which name?",
      body: "No options offered; answer freely.",
    });
    const answer = reply && reply.answer;
    write("answer: " + answer + "\\n");
    out({ type: "item.completed", item: { type: "agent_message", text: "human said: " + answer } });
  }
  if (/areas.{1,2}(is the list|empty|是频道列表|为空数组)/.test(prompt)) {
    // A planning turn answers through the tool, then says what it proposed in plain words.
    await call(creds, "plan.propose", {
      areas: [{ id: "core", title: "核心", paths: ["src/**"], summary: "s" }],
      tasks: [{ id: "t1", title: "任务一", areaId: "core", acceptance: "运行 pnpm test 全部通过并记录结果" }],
      summary: "提议一个核心节点和一个任务。",
    });
    out({ type: "item.completed", item: { type: "agent_message", text: "我提议先建一个核心节点，并做任务一。" } });
  } else {
    if (!readOnly) await taskDone(creds, "codex 通过 task_done 汇报完成");
    out({ type: "item.completed", item: { type: "agent_message", text: "done: " + prompt.slice(0, 20) } });
  }
  out({ type: "turn.completed", usage: { input_tokens: 340, output_tokens: 52 } });
})();
`;

/**
 * `claude --print --output-format stream-json --verbose`: the `system`/`init`
 * envelope carrying the session id and the MCP servers it loaded, assistant
 * messages whose content blocks are `tool_use` and `text`, the matching
 * `user`/`tool_result` turn, then the `result` envelope.
 */
const FAKE_CLAUDE = `${PRELUDE("claude")}
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : null;
};
const plan = flag("--permission-mode") === "plan";
const session = flag("--resume") || "sess-claude-1";
const configPath = flag("--mcp-config");
let creds = {};
let servers = [];
if (configPath) {
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  creds = (config.mcpServers && config.mcpServers.align && config.mcpServers.align.env) || {};
  servers = Object.keys(config.mcpServers || {}).map((name) => ({ name, status: "connected" }));
}
const message = (content) => ({
  type: "assistant",
  message: {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: flag("--model") || "claude-sonnet-4-5",
    content,
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 12, output_tokens: 7 },
  },
  parent_tool_use_id: null,
  session_id: session,
});
(async () => {
  out({
    type: "system",
    subtype: "init",
    cwd: process.cwd(),
    session_id: session,
    tools: ["Bash", "Read", "Write"],
    mcp_servers: servers,
    model: flag("--model") || "claude-sonnet-4-5",
    permissionMode: flag("--permission-mode") || "default",
    apiKeySource: "none",
  });
  out(message([{ type: "tool_use", id: "toolu_1", name: "Bash", input: { command: "ls" } }]));
  out({
    type: "user",
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "README.md" }],
    },
    parent_tool_use_id: null,
    session_id: session,
  });
  if (!plan) {
    write("hello from agent\\n");
    out(
      message([
        {
          type: "tool_use",
          id: "toolu_2",
          name: "Write",
          input: { file_path: ${JSON.stringify(AGENT_OUTPUT)}, content: "hello from agent" },
        },
      ]),
    );
    await taskDone(creds, "claude 通过 task_done 汇报完成");
  }
  const text = "done: " + prompt.slice(0, 20);
  out(message([{ type: "text", text }]));
  out({
    type: "result",
    subtype: "success",
    is_error: false,
    duration_ms: 42,
    duration_api_ms: 40,
    num_turns: 2,
    result: text,
    session_id: session,
    total_cost_usd: 0.0012,
    usage: { input_tokens: 12, output_tokens: 7 },
  });
})();
`;

/**
 * `opencode run --format json`: one JSON object per message part, each part
 * carrying its own `sessionID`. Tool parts hold their input and status under
 * `state`. This CLI has no MCP call back into the product here: the turn is
 * finished by its final text part and a zero exit.
 */
const FAKE_OPENCODE = `${PRELUDE("opencode")}
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : null;
};
const plan = flag("--agent") === "plan";
const session = flag("--session") || "ses_opencode_1";
const part = (fields) => out({ part: { id: "prt_" + Math.random().toString(36).slice(2, 8), sessionID: session, messageID: "msg_1", ...fields } });
part({
  type: "tool",
  callID: "call_1",
  tool: "bash",
  state: {
    status: "completed",
    input: { command: "ls" },
    output: "README.md",
    title: "ls",
    metadata: {},
    time: { start: 1, end: 2 },
  },
});
if (!plan) {
  write("hello from agent\\n");
  part({
    type: "tool",
    callID: "call_2",
    tool: "write",
    state: {
      status: "completed",
      input: { filePath: ${JSON.stringify(AGENT_OUTPUT)}, content: "hello from agent" },
      output: "",
      title: "write",
      metadata: {},
      time: { start: 3, end: 4 },
    },
  });
}
part({ type: "text", text: "done: " + prompt.slice(0, 20) });
`;

const SCRIPTS: Record<FakeCli, string> = {
  codex: FAKE_CODEX,
  claude: FAKE_CLAUDE,
  opencode: FAKE_OPENCODE,
};

/**
 * A fake `codex` that reports through the `align` command on PATH instead of
 * MCP — the shape docs/product/32 §7.1 expects of every runtime that has bash.
 * It reads the loopback credentials out of its own `-c mcp_servers.align.env`
 * argv and hands them to `align` as ALIGN_BRIDGE_URL / ALIGN_TOKEN, which
 * is what the Host will put in the child's environment. With `[send]` in the
 * prompt it also messages ALIGN_FAKE_TARGET and waits for that task's next
 * stop point, writing the answer as JSON into ALIGN_FAKE_WAIT_OUT.
 */
const FAKE_CODEX_CLI = `${PRELUDE("codex")}
const { execFileSync } = require("node:child_process");
const readOnly = argv.includes("read-only");
const creds = {};
for (const arg of argv) {
  const m = /^mcp_servers\\.align\\.env=\\{(.*)\\}$/.exec(arg);
  if (!m) continue;
  for (const pair of m[1].split(",")) {
    const [k, v] = pair.split("=");
    creds[k] = JSON.parse(v);
  }
}
const align = (args) =>
  execFileSync("align", args, {
    encoding: "utf8",
    env: { ...process.env, ...creds },
  });
out({ type: "thread.started", thread_id: "thread-1" });
align(["task", "progress", "读到一半"]);
if (!readOnly) {
  write("hello from agent\\n");
  out({
    type: "item.completed",
    item: { type: "file_change", changes: [{ path: ${JSON.stringify(AGENT_OUTPUT)}, kind: "add" }] },
  });
}
if (prompt.includes(${JSON.stringify(SEND_MARKER)}) && process.env.ALIGN_FAKE_TARGET) {
  const reply = align([
    "--json", "task", "send", process.env.ALIGN_FAKE_TARGET,
    "帮我把接口定下来", "--wait", "--timeout", "60",
  ]);
  if (process.env.ALIGN_FAKE_WAIT_OUT) fs.writeFileSync(process.env.ALIGN_FAKE_WAIT_OUT, reply);
}
align(["task", "done", "--summary", "codex 通过 align CLI 汇报完成"]);
out({ type: "item.completed", item: { type: "agent_message", text: "done: " + prompt.slice(0, 20) } });
out({ type: "turn.completed" });
`;

/**
 * Overwrite the fake `codex` in `binDir` with the one that speaks `align`.
 * The caller must also put the Host's `<stateDir>/bin` on PATH, the way the
 * Host does for a real Run.
 */
export function installAlignCliAgent(binDir: string): void {
  mkdirSync(binDir, { recursive: true });
  const path = join(binDir, "codex");
  writeFileSync(path, FAKE_CODEX_CLI);
  chmodSync(path, 0o755);
}

/** Put the fake CLIs in `binDir`; the caller puts that directory first on PATH. */
export function installFakeClis(binDir: string): void {
  mkdirSync(binDir, { recursive: true });
  for (const [name, source] of Object.entries(SCRIPTS)) {
    const path = join(binDir, name);
    writeFileSync(path, source);
    chmodSync(path, 0o755);
  }
}

/** Every launch of a fake CLI recorded in `logPath`, oldest first. */
export function readInvocations(logPath: string): Invocation[] {
  let raw = "";
  try {
    raw = readFileSync(logPath, "utf8");
  } catch {
    return [];
  }
  return raw
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as Invocation);
}

/** The last launch of `cli`, or `undefined` if it was never run. */
export function lastInvocation(logPath: string, cli: FakeCli): Invocation | undefined {
  return readInvocations(logPath)
    .filter((i) => i.cli === cli)
    .at(-1);
}
