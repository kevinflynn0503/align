import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { RpcClient } from "../../runtime/transport/rpc.js";
import type { Project, Run } from "@align/contracts";
import { AgentBridge } from "../agent-bridge.js";
import { stubHost } from "../tools/stub-host.fixture.js";
import { RunStore } from "../../work/run-store.js";
import { endGroup, registerSessionProcess } from "../../runtime/process-group.js";
import type { McpServerSpec } from "../../runtime/types.js";
import { checkMcp } from "./probe.js";
import { McpRegistry, mcpLaunchSpec, registration } from "./registry.js";

const roots: string[] = [];
const leases: { bridge: AgentBridge; store: RunStore; child: ChildProcess }[] = [];
afterEach(async () => {
  for (const { bridge, store, child } of leases.splice(0)) {
    try {
      await bridge.stop();
    } finally {
      await endGroup(child, 100);
      store.close();
    }
  }
  delete process.env.ALIGN_MCP_TEST_REF;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function fixture(mode = "ready") {
  const root = mkdtempSync(join(tmpdir(), "align-mcp-"));
  roots.push(root);
  mkdirSync(join(root, ".work"));
  const script = join(root, "server.cjs");
  writeFileSync(
    script,
    `const fs=require('node:fs');const {spawn}=require('node:child_process');
    const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
    fs.writeFileSync(${JSON.stringify(join(root, "pids.json"))},JSON.stringify([process.pid,child.pid]));
    process.stderr.write(process.env.TOKEN||'');
    require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
      const m=JSON.parse(line);if(m.id===undefined||${JSON.stringify(mode)}==='timeout')return;
      const result=m.method==='initialize'?{protocolVersion:${JSON.stringify(mode === "bad" ? "unsupported" : "2024-11-05")},capabilities:{tools:{}},serverInfo:{name:process.env.TOKEN||'fake',version:'1'}}:{tools:[]};
      process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\\n');
    });`,
  );
  return {
    root,
    server: registration({
      name: "fixture",
      command: process.execPath,
      args: [script],
      env: { TOKEN: "ALIGN_MCP_TEST_REF" },
      enabled: true,
    }),
  };
}
// A provider owns the launcher; only the real Bridge can approve its detached worker.
async function leasedProvider(
  root: string,
  spec: Extract<McpServerSpec, { command: string }>,
  pidFile?: string,
) {
  const store = new RunStore(root, join(root, "lease-state"));
  await store.load();
  const run: Run = {
    id: "lease-run",
    taskId: "",
    agentId: "agent",
    workspaceId: "",
    model: "",
    effort: "",
    outcome: "running",
    startedAt: new Date().toISOString(),
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: "",
  };
  store.runs.set(run.id, run);
  store.emit("runs", [run.id]);
  const project: Project = {
    id: "p",
    name: "p",
    repoRoot: root,
    checks: [],
    defaultProvider: "codex",
    coordinatorId: null,
    language: "zh",
  };
  const bridge = new AgentBridge(store, stubHost(), {
    repoRoot: root,
    stateDir: join(root, "lease-state"),
    project: async () => project,
  });
  await bridge.start();
  const token = bridge.register(run.id, async () => ({
    run,
    task: null,
    context: [],
    checks: [],
    agentName: "Agent",
    language: "zh",
  }));
  const child = spawn(
    process.execPath,
    [
      "-e",
      `
    const {spawn}=require('node:child_process'),fs=require('node:fs');
    const child=spawn(${JSON.stringify(spec.command)},${JSON.stringify(spec.args)},{env:process.env,detached:true,stdio:'inherit'});
    ${pidFile ? `fs.writeFileSync(${JSON.stringify(pidFile)},String(child.pid));setInterval(()=>{},1000);` : "child.on('exit',code=>process.exit(code??1));"}
  `,
    ],
    {
      env: {
        ...process.env,
        ...spec.env,
        ALIGN_MCP_LEASE_URL: bridge.url,
        ALIGN_MCP_LEASE_TOKEN: token,
      },
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  leases.push({ bridge, store, child });
  registerSessionProcess(child, { processes: store, runId: run.id });
  return child;
}
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test.each([
  ["ready", "ready"],
  ["timeout", "timeout"],
  ["bad", "protocol"],
])("probe %s returns safe health and cleans its whole process group", async (mode, expected) => {
  const { root, server } = fixture(mode);
  process.env.ALIGN_MCP_TEST_REF = "unique-probe-secret-317";
  const result = await checkMcp(server, root, 300);
  expect(result.status === "ready" ? result.status : result.error).toBe(expected);
  expect(JSON.stringify(result)).not.toContain(process.env.ALIGN_MCP_TEST_REF);
  const pids = JSON.parse(readFileSync(join(root, "pids.json"), "utf8")) as number[];
  await expect.poll(() => pids.some(alive)).toBe(false);
});

test("launcher resolves names only in its process and its launch spec carries no secret", async () => {
  const { root, server } = fixture();
  process.env.ALIGN_MCP_TEST_REF = "unique-launch-secret-913";
  const saved = await new McpRegistry(root).save({
    name: server.name,
    enabled: server.enabled,
    definition: server.definition,
  });
  const spec = await mcpLaunchSpec(saved, root);
  if (!("command" in spec)) throw new Error("Expected STDIO");
  expect(JSON.stringify(spec)).not.toContain(process.env.ALIGN_MCP_TEST_REF);
  const child = await leasedProvider(root, spec!);
  let stderr = "";
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const rpc = new RpcClient(child.stdin, child.stdout, {
    notification: () => {},
    request: () => {},
    unusable: () => {},
  });
  const result = await rpc.request<{ serverInfo: { name: string } }>("initialize", {});
  expect(result.serverInfo.name).toBe(process.env.ALIGN_MCP_TEST_REF);
  process.kill(-child.pid!, "SIGTERM");
  await new Promise((resolve) => child.once("close", resolve));
  expect(stderr).toBe("");
  delete process.env.ALIGN_MCP_TEST_REF;
  await expect(mcpLaunchSpec(saved, root)).rejects.toThrow();
  if (saved.definition.transport !== "stdio") throw new Error("Expected STDIO");
  await expect(
    mcpLaunchSpec(
      { ...saved, definition: { ...saved.definition, command: join(root, "missing") } },
      root,
    ),
  ).rejects.toThrow();
});

test.skipIf(process.platform === "win32").each(["pipe", "parent"])(
  "MCP server lease ends when its %s disappears",
  async (ending) => {
    const { root, server } = fixture();
    process.env.ALIGN_MCP_TEST_REF = "lease-fixture-only";
    const saved = await new McpRegistry(root).save({
      name: server.name,
      enabled: server.enabled,
      definition: server.definition,
    });
    const spec = await mcpLaunchSpec(saved, root);
    if (!("command" in spec)) throw new Error("Expected STDIO");
    const pidFile = join(root, "launcher-pid.json");
    const parent = await leasedProvider(root, spec!, pidFile);
    let pids: number[] = [],
      launcher = 0;
    try {
      await expect
        .poll(() => {
          try {
            pids = JSON.parse(readFileSync(join(root, "pids.json"), "utf8"));
            launcher = Number(readFileSync(pidFile, "utf8"));
            return pids.length === 2;
          } catch {
            return false;
          }
        })
        .toBe(true);
      expect(pids.every(alive)).toBe(true);
      if (ending === "parent") parent.kill("SIGKILL");
      else parent.stdin.end();
      await expect.poll(() => [...pids, launcher].some(alive)).toBe(false);
    } finally {
      parent.stdin.destroy();
      parent.kill("SIGKILL");
      for (const pid of pids) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {}
      }
      if (launcher) {
        try {
          process.kill(launcher, "SIGKILL");
        } catch {}
      }
    }
  },
);
