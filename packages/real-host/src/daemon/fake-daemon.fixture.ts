import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/*
 * A stand-in for `align-runtime daemon` (Multica's daemon with Align's patch
 * set) in tests. It speaks the same HTTP protocol to the Host's DaemonHub
 * (register, batch heartbeat, claim, start, messages, session, complete/fail,
 * status, supplements, cancel-ack, model list, local skills, and the task's
 * attachment download/upload), so every test runs the Host's real daemon path.
 * Like the real runtime it reads its profile from ALIGN_RUNTIME_HOME.
 *
 * What it runs for a task:
 *   - a fake CLI from `fake-clis.fixture.ts` when one is installed for the
 *     provider (ALIGN_RUNTIME_<P>_PATH or PATH; only files mentioning ALIGN_FAKE
 *     count, so a real CLI is never started), with the argv the old engine
 *     used, its JSON stream turned into the daemon's task messages;
 *   - for providers named in ALIGN_FAKE_DAEMON_CANNED instead, a canned turn
 *     steered by the markers below (registered whether a CLI is installed or not).
 * Worktree mode follows the daemon's local_directory contract
 * (third_party/multica/<commit>/server/internal/daemon/execenv/local_worktree.go),
 * reduced to what Align relies on: a fresh worktree outside the repository per
 * turn, one branch per conversation, leftovers committed, the worktree removed
 * and the branch reported (or deleted when a new one stayed empty). Unlike the
 * daemon it does not replay the user's uncommitted files.
 * Every claimed task is appended to ALIGN_FAKE_DAEMON_LOG.
 */

export const HANG_MARKER = "[hang]";
export const CRASH_MARKER = "[crash]";
export const WRITE_MARKER = "[write]";
export const DELAY_MARKER = "[delay]";
export const PROPOSAL_MARKER = "[proposal]";
/** The turn ends cleanly having said and done nothing. */
export const EMPTY_MARKER = "[empty]";
/** The turn downloads every attachment of its message and says what it got. */
export const ATTACH_MARKER = "[attach]";
/** The turn uploads a small file, as `attachment upload` does. */
export const UPLOAD_MARKER = "[upload]";

const SOURCE = String.raw`#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { spawn, execFileSync } = require("node:child_process");

const argv = process.argv.slice(2);
if (argv.includes("--version") || argv[0] === "version") {
  console.log("align-runtime 0.0.0-fake");
  process.exit(0);
}
const flag = (name) => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : "";
};
const server = flag("--server-url");
const profile = flag("--profile");
const workspaces = flag("--workspaces-root") || os.tmpdir();
const token = JSON.parse(
  fs.readFileSync(path.join(process.env.ALIGN_RUNTIME_HOME, "profiles", profile, "config.json"), "utf8"),
).token;
const logFile = process.env.ALIGN_FAKE_DAEMON_LOG;
const record = (entry) => {
  if (logFile) fs.appendFileSync(logFile, JSON.stringify({ t: Date.now(), ...entry }) + "\n");
};
process.on("SIGTERM", () => process.exit(0));

const api = async (method, route, body) => {
  try {
    const res = await fetch(server + "/api/daemon/" + route, {
      method,
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return {};
    }
  } catch {
    return {};
  }
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const git = (cwd, ...args) =>
  execFileSync("git", ["-c", "user.name=Align Agent", "-c", "user.email=agent@align.local", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

const BINARIES = { claude: "claude", codex: "codex", opencode: "opencode", cursor: "cursor-agent", kiro: "kiro-cli", antigravity: "agy" };
const PROVIDERS = ["antigravity", "claude", "codex", "copilot", "cursor", "dsh", "hermes", "kimi", "kiro", "opencode", "pi"];
const canned = (process.env.ALIGN_FAKE_DAEMON_CANNED || "").split(",").map((p) => p.trim()).filter(Boolean);

function fakeCli(provider) {
  const pinned = process.env["ALIGN_RUNTIME_" + provider.toUpperCase() + "_PATH"];
  const name = BINARIES[provider] || provider;
  const candidates = pinned ? [pinned] : (process.env.PATH || "").split(path.delimiter).map((dir) => path.join(dir, name));
  for (const candidate of candidates) {
    try {
      // Only the head: a real CLI on PATH can be a large binary.
      const fd = fs.openSync(candidate, "r");
      const head = Buffer.alloc(8192);
      const size = fs.readSync(fd, head, 0, head.length, 0);
      fs.closeSync(fd);
      if (head.subarray(0, size).toString("utf8").includes("ALIGN_FAKE")) return candidate;
    } catch {}
  }
  return null;
}

const found = {};
for (const provider of PROVIDERS) {
  const binary = canned.includes(provider) ? null : fakeCli(provider);
  if (binary) {
    let version = "1.0.0";
    try {
      version = execFileSync(binary, ["--version"], { encoding: "utf8", timeout: 5000 }).trim().split("\n")[0] || version;
    } catch {}
    found[provider] = { binary, version };
  } else if (canned.includes(provider)) found[provider] = { binary: null, version: "1.0.0" };
}

const MODELS = {
  claude: [
    { id: "claude-sonnet-4-6", label: "Sonnet", default: true, thinking: { supported_levels: [{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }], default_level: "medium" } },
    { id: "claude-opus-4-6", label: "Opus" },
  ],
  codex: [{ id: "gpt-fake-1", default: true }],
};

function localSkills(provider) {
  const home = os.homedir();
  const root =
    provider === "claude"
      ? path.join(home, ".claude", "skills")
      : provider === "codex"
        ? path.join(process.env.CODEX_HOME || path.join(home, ".codex"), "skills")
        : path.join(home, ".agents", "skills");
  const skills = [];
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {}
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    let text;
    try {
      text = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
    } catch {
      continue;
    }
    const description = (/^description:\s*(.+)$/m.exec(text) || [])[1] || "";
    skills.push({
      key: entry.name,
      name: (/^name:\s*(.+)$/m.exec(text) || [])[1] || entry.name,
      description,
      source_path: dir,
      provider,
      root: "provider",
      can_disable: true,
      file_count: fs.readdirSync(dir).length,
    });
  }
  return skills;
}

/** Claude's user MCP servers, named and typed only, as runtime_mcp.go reports them. */
function localMcp(provider) {
  if (provider !== "claude") return { mcp_servers: [], mcp_supported: false };
  let config;
  try {
    config = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".claude.json"), "utf8"));
  } catch (error) {
    if (error && error.code === "ENOENT") return { mcp_servers: [], mcp_supported: true };
    return { mcp_servers: [], mcp_supported: false };
  }
  const servers = Object.entries(config.mcpServers || {}).map(([name, server]) => ({
    name,
    transport: server.type || (server.command ? "stdio" : "http"),
    source: "User config",
    enabled: true,
  }));
  return { mcp_servers: servers.sort((a, b) => a.name.localeCompare(b.name)), mcp_supported: true };
}

let runtimes = [];
const providerOf = new Map();

async function register() {
  const reply = await api("POST", "register", {
    daemon_id: "fake-daemon",
    device_name: "fake",
    runtimes: Object.entries(found).map(([provider, info]) => ({ type: provider, name: provider, version: info.version, status: "online" })),
  });
  runtimes = Array.isArray(reply.runtimes) ? reply.runtimes : [];
  for (const runtime of runtimes) providerOf.set(runtime.id, runtime.provider);
}

async function heartbeat() {
  if (!runtimes.length) return;
  const batch = await api("POST", "heartbeat", { runtime_ids: runtimes.map((r) => r.id), reason: "ws_disconnected" });
  for (const reply of batch.runtimes || []) {
    const runtime = runtimes.find((r) => r.id === reply.runtime_id);
    if (!runtime) continue;
    if (reply.runtime_gone) return register();
    if (reply.pending_model_list)
      await api("POST", "runtimes/" + runtime.id + "/models/" + reply.pending_model_list.id + "/result", {
        status: "completed",
        models: MODELS[runtime.provider] || [],
        supported: Boolean(MODELS[runtime.provider]),
      });
    if (reply.pending_local_skills)
      await api("POST", "runtimes/" + runtime.id + "/local-skills/" + reply.pending_local_skills.id + "/result", {
        status: "completed",
        skills: localSkills(runtime.provider),
        supported: true,
        ...localMcp(runtime.provider),
      });
  }
}

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "agent";
}

function prepareWorktree(task, root) {
  const branch = "agent/" + slug(task.agent.name) + "/chat-" + task.chat_session_id.replaceAll("-", "").slice(-8);
  const dir = path.join(workspaces, task.id);
  fs.mkdirSync(dir, { recursive: true });
  const wt = path.join(dir, "workdir");
  const continued = Boolean(execFileSync("git", ["branch", "--list", branch], { cwd: root, encoding: "utf8" }).trim());
  if (continued) git(root, "worktree", "add", "-q", wt, branch);
  else git(root, "worktree", "add", "-q", "-b", branch, wt, "HEAD");
  return { root, dir, path: wt, branch, continued, start: git(wt, "rev-parse", "HEAD") };
}

function finalizeWorktree(wt) {
  if (git(wt.path, "status", "--porcelain")) {
    git(wt.path, "add", "-A");
    git(wt.path, "commit", "-q", "--no-verify", "-m", "chore(agent): uncommitted work");
  }
  const tip = git(wt.path, "rev-parse", "HEAD");
  git(wt.root, "worktree", "remove", "--force", wt.path);
  fs.rmSync(wt.dir, { recursive: true, force: true });
  if (!wt.continued && tip === wt.start) git(wt.root, "branch", "-D", wt.branch);
  return git(wt.root, "branch", "--list", wt.branch) ? wt.branch : "";
}

async function cannedTurn(task, cwd, ctl) {
  const text = task.chat_message;
  const sessionId = task.prior_session_id || "native-session-1";
  ctl.session(sessionId);
  if (text.includes("[crash]")) return { error: "agent crashed", sessionId };
  if (text.includes("[delay]")) await sleep(300);
  if (text.includes("[hang]")) {
    while (!ctl.cancelled) {
      const supplement = ctl.takeSupplement();
      if (supplement) await ctl.send([{ type: "text", content: "steered: " + supplement }]);
      await sleep(50);
    }
    return { sessionId };
  }
  if (text.includes("[empty]")) return { output: "", sessionId };
  if (text.includes("[attach]")) {
    const got = [];
    for (const item of task.chat_message_attachments || []) {
      const auth = { authorization: "Bearer " + task.auth_token };
      const meta = await (await fetch(server + "/api/attachments/" + item.id, { headers: auth })).json();
      const bytes = Buffer.from(await (await fetch(server + meta.download_url, { headers: auth })).arrayBuffer());
      got.push(meta.filename + " " + meta.content_type + " " + bytes.length);
    }
    const output = "attachments: " + got.join(", ");
    await ctl.send([{ type: "text", content: output }]);
    return { output, sessionId };
  }
  if (text.includes("[upload]")) {
    const form = new FormData();
    form.append("file", new Blob(["made by the agent\n"]), "report.txt");
    form.append("task_id", task.id);
    const res = await fetch(server + "/api/upload-file", {
      method: "POST",
      headers: { authorization: "Bearer " + task.auth_token },
      body: form,
    });
    const output = "uploaded " + res.status + " " + JSON.stringify(await res.json());
    await ctl.send([{ type: "text", content: output }]);
    return { output, sessionId };
  }
  if (text.includes("[write]")) fs.writeFileSync(path.join(cwd, "agent-output.txt"), "written through the daemon\n");
  let output = "daemon: " + text;
  if (text.includes("[proposal]")) {
    // A planning turn answers through the align tool, as the real runtime would via MCP.
    const env = ((task.agent.mcp_config || {}).mcpServers || {}).align || {};
    const creds = env.env || {};
    await fetch(creds.ALIGN_BRIDGE_URL + "/command", {
      method: "POST",
      headers: { "content-type": "application/json", "x-align-token": creds.ALIGN_TOKEN },
      body: JSON.stringify({ name: "plan.propose", args: { areas: [{ id: "planned", title: "Planned area" }], tasks: [] } }),
    }).catch(() => null);
    output = "I propose one planned area.";
  }
  await ctl.send([
    { type: "thinking", content: "daemon planning" },
    { type: "tool_use", call_id: "tool-1", tool: "shell", input: { command: "echo ok" } },
    { type: "tool_result", call_id: "tool-1", tool: "shell", output: "ok" },
    { type: "text", content: output },
  ]);
  return { output, sessionId };
}

function cliTurn(task, cwd, binary, provider, ctl) {
  const agent = task.agent;
  const servers = (agent.mcp_config && agent.mcp_config.mcpServers) || {};
  const alignEnv = (servers.align && servers.align.env) || {};
  const env = { ...process.env, ...(agent.custom_env || {}), ...alignEnv };
  const prompt = agent.instructions ? agent.instructions + "\n\n" + task.chat_message : task.chat_message;
  const resume = task.prior_session_id || "";
  const args = [];
  let tmp = null;
  if (provider === "claude") {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fake-daemon-claude-"));
    const mcp = path.join(tmp, "mcp.json");
    fs.writeFileSync(mcp, JSON.stringify({ mcpServers: servers }));
    args.push("--print", "--output-format", "stream-json", "--verbose", "--mcp-config", mcp);
    if (agent.model) args.push("--model", agent.model);
    if (resume) args.push("--resume", resume);
  } else if (provider === "codex") {
    args.push("exec", "--json");
    if (agent.thinking_level) args.push("-c", "model_reasoning_effort=" + JSON.stringify(agent.thinking_level));
    if (Object.keys(alignEnv).length)
      args.push("-c", "mcp_servers.align.env={" + Object.entries(alignEnv).map(([k, v]) => k + "=" + JSON.stringify(v)).join(",") + "}");
    if (resume) args.push("resume", resume, "-");
    else args.push("-");
  } else {
    args.push("run", "--format", "json");
    if (resume) args.push("--session", resume);
  }
  return new Promise((resolve) => {
    const child = spawn(binary, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    ctl.onCancel(() => {
      try {
        child.kill("SIGTERM");
      } catch {}
    });
    child.stdin.end(prompt);
    let output = "";
    let sessionId = resume || null;
    const pending = [];
    const send = (messages) => pending.push(ctl.send(messages));
    const setSession = (id) => {
      if (id && id !== sessionId) {
        sessionId = id;
        ctl.session(id);
      }
    };
    if (sessionId) ctl.session(sessionId);
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      if (!line.trim()) return;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        msg = null;
      }
      if (!msg || (typeof msg === "object" && !msg.type && !msg.part)) {
        output = output ? output + "\n" + line : line;
        return send([{ type: "text", content: line }]);
      }
      if (msg.session_id) setSession(msg.session_id);
      if (msg.type === "thread.started") setSession(msg.thread_id);
      if (msg.part && msg.part.sessionID) setSession(msg.part.sessionID);
      if (msg.type === "assistant" && msg.message && Array.isArray(msg.message.content))
        for (const block of msg.message.content) {
          if (block.type === "thinking" && block.thinking) send([{ type: "thinking", content: block.thinking }]);
          if (block.type === "tool_use") send([{ type: "tool_use", call_id: block.id, tool: block.name, input: block.input || {} }]);
          if (block.type === "text" && block.text) {
            output = block.text;
            send([{ type: "text", content: block.text }]);
          }
        }
      if (msg.type === "user" && msg.message && Array.isArray(msg.message.content))
        for (const block of msg.message.content)
          if (block.type === "tool_result")
            send([{ type: "tool_result", call_id: block.tool_use_id, output: String(block.content || "") }]);
      if (msg.type === "result" && typeof msg.result === "string" && msg.result && !output) {
        output = msg.result;
        send([{ type: "text", content: output }]);
      }
      if (msg.type === "item.completed" && msg.item) {
        const it = msg.item;
        if (it.type === "reasoning" && it.text) send([{ type: "thinking", content: it.text }]);
        if (it.type === "command_execution")
          send([
            { type: "tool_use", call_id: it.id || "cmd-1", tool: "shell", input: { command: it.command || "" } },
            { type: "tool_result", call_id: it.id || "cmd-1", tool: "shell", output: it.aggregated_output || "" },
          ]);
        if (it.type === "file_change" && Array.isArray(it.changes))
          send([
            { type: "tool_use", call_id: it.id || "patch-1", tool: "apply_patch", input: { changes: it.changes } },
            { type: "tool_result", call_id: it.id || "patch-1", tool: "apply_patch", output: "ok" },
          ]);
        if (it.type === "agent_message" && it.text) {
          output = it.text;
          send([{ type: "text", content: it.text }]);
        }
      }
      if (msg.part && msg.part.type === "text" && msg.part.text) {
        output = msg.part.text;
        send([{ type: "text", content: msg.part.text }]);
      }
    });
    child.on("close", async (code) => {
      await Promise.all(pending);
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
      resolve(code === 0 || ctl.cancelled ? { output, sessionId } : { error: "exit " + code, output, sessionId });
    });
  });
}

const running = new Set();

async function run(task) {
  record({ kind: "task", task });
  await api("POST", "tasks/" + task.id + "/start", {});
  const provider = providerOf.get(task.runtime_id);
  const resource = (task.project_resources || [])[0];
  const local = resource ? resource.resource_ref.local_path : process.cwd();
  let wt = null;
  let failure = null;
  try {
    if (resource && resource.resource_ref.execution_mode === "worktree") wt = prepareWorktree(task, local);
  } catch (error) {
    failure = String(error && error.message ? error.message : error);
  }
  const cwd = wt ? wt.path : local;
  let seq = 0;
  let workDir = cwd;
  const supplements = [];
  const cancelHooks = [];
  const ctl = {
    cancelled: false,
    send: (messages) => api("POST", "tasks/" + task.id + "/messages", { messages: messages.map((m) => ({ seq: ++seq, ...m })) }),
    session: (id) => api("POST", "tasks/" + task.id + "/session", { session_id: id, work_dir: workDir }),
    takeSupplement: () => supplements.shift(),
    onCancel: (hook) => cancelHooks.push(hook),
  };
  let done = false;
  const watch = (async () => {
    while (!done) {
      const status = await api("GET", "tasks/" + task.id + "/status");
      if (status.status === "cancelled" && !ctl.cancelled) {
        ctl.cancelled = true;
        for (const hook of cancelHooks) hook();
      }
      const claimed = await api("POST", "tasks/" + task.id + "/supplements/claim", {});
      if (claimed.comment_id) {
        const live = !found[provider] || !found[provider].binary;
        if (live) supplements.push(claimed.content);
        await api("POST", "tasks/" + task.id + "/supplements/" + claimed.comment_id + "/ack", { delivered: live });
      }
      await sleep(50);
    }
  })();
  let result;
  if (failure) result = { error: failure };
  else if (!found[provider]) result = { error: provider + " is not installed" };
  else if (found[provider].binary) result = await cliTurn(task, cwd, found[provider].binary, provider, ctl);
  else result = await cannedTurn(task, cwd, ctl);
  done = true;
  await watch;
  let branch = "";
  if (wt) {
    try {
      branch = finalizeWorktree(wt);
    } catch (error) {
      result = { ...result, error: String(error && error.message ? error.message : error) };
    }
  }
  const session = result.sessionId ? { session_id: result.sessionId, work_dir: workDir } : {};
  if (ctl.cancelled) await api("POST", "tasks/" + task.id + "/cancel-ack", {});
  else if (result.error) await api("POST", "tasks/" + task.id + "/fail", { error: result.error, ...session });
  else
    await api("POST", "tasks/" + task.id + "/complete", {
      output: result.output || "",
      ...session,
      ...(branch ? { branch_name: branch } : {}),
    });
}

(async () => {
  await api("GET", "workspaces");
  await register();
  let beat = 0;
  for (;;) {
    if (beat++ % 3 === 0) await heartbeat();
    if (runtimes.length) {
      const reply = await api("POST", "tasks/claim", { runtime_ids: runtimes.map((r) => r.id), max_tasks: 8 });
      for (const task of reply.tasks || []) {
        const job = run(task).catch((error) => record({ kind: "error", error: String(error) }));
        running.add(job);
        job.finally(() => running.delete(job));
      }
    }
    await sleep(50);
  }
})();
`;

/** Writes the fake `align-runtime` into `binDir` and returns its path. */
export function installFakeDaemon(binDir: string): string {
  mkdirSync(binDir, { recursive: true });
  const path = join(binDir, "align-runtime");
  writeFileSync(path, SOURCE);
  chmodSync(path, 0o755);
  return path;
}

/** The tasks the fake daemon claimed, oldest first. */
export function readDaemonTasks(log: string): Record<string, unknown>[] {
  try {
    return readFileSync(log, "utf8")
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as { kind: string; task?: Record<string, unknown> })
      .filter((entry) => entry.kind === "task" && entry.task)
      .map((entry) => entry.task!);
  } catch {
    return [];
  }
}
