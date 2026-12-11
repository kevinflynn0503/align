import { build } from "esbuild";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import type { Project, Run } from "@align/contracts";
import { AgentBridge } from "../agent-bridge.js";
import { stubHost } from "../tools/stub-host.fixture.js";
import { RunStore } from "../../work/run-store.js";
import {
  endGroup,
  registerSessionProcess,
  sampleGroupIdentity,
} from "../../runtime/process-group.js";

const resources: {
  directory: string;
  store: RunStore;
  bridge: AgentBridge;
  children: ChildProcess[];
}[] = [];
afterEach(async () => {
  for (const resource of resources.splice(0)) {
    try {
      await resource.bridge.stop();
    } finally {
      await Promise.all(resource.children.map((child) => endGroup(child, 100)));
      resource.store.close();
      await rm(resource.directory, { recursive: true, force: true });
    }
  }
});
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "align-mcp-lease-")),
    store = new RunStore("/repo", join(directory, "state"));
  await store.load();
  const run: Run = {
    id: "run",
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
    repoRoot: "/repo",
    checks: [],
    defaultProvider: "codex",
    coordinatorId: null,
    language: "zh",
  };
  const bridge = new AgentBridge(store, stubHost(), {
    repoRoot: "/repo",
    stateDir: directory,
    cliEntryPath: join(directory, "unused.js"),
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
  const resource = { directory, store, bridge, children: [] as ChildProcess[] };
  resources.push(resource);
  return { ...resource, run, token };
}

const posixUnavailable = process.platform === "win32" || !process.execve;
test.skipIf(posixUnavailable)(
  "Host reaps a leased MCP server after its outer launcher is SIGKILLed",
  async () => {
    const f = await fixture(),
      launcher = join(f.directory, "launcher.mjs"),
      server = join(f.directory, "server.cjs"),
      native = join(f.directory, "native.cjs");
    const marker = join(f.directory, "server.json"),
      outer = join(f.directory, "outer.pid");
    await build({
      entryPoints: [new URL("./launcher.ts", import.meta.url).pathname],
      bundle: true,
      outfile: launcher,
      platform: "node",
      format: "esm",
      banner: {
        js: 'import {createRequire} from "node:module"; const require=createRequire(import.meta.url);',
      },
    });
    await writeFile(
      server,
      `require('node:fs').writeFileSync(${JSON.stringify(marker)},JSON.stringify({pid:process.pid,secret:process.env.MCP_SECRET,lease:process.env.ALIGN_MCP_LEASE_TOKEN??null,bridge:process.env.ALIGN_TOKEN??null}));process.on('SIGTERM',()=>{});setInterval(()=>{},1000);`,
    );
    const descriptor = {
      name: "fixture",
      command: process.execPath,
      args: [server],
      env: { MCP_SECRET: "SOURCE_SECRET" },
      enabled: true,
    };
    await writeFile(
      native,
      `const child=require('node:child_process').spawn(process.execPath,[${JSON.stringify(launcher)},${JSON.stringify(JSON.stringify(descriptor))}],{stdio:['pipe','ignore','ignore'],env:process.env});require('node:fs').writeFileSync(${JSON.stringify(outer)},String(child.pid));setInterval(()=>{},1000);`,
    );
    const child = spawn(process.execPath, [native], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        ALIGN_MCP_LEASE_URL: f.bridge.url,
        ALIGN_MCP_LEASE_TOKEN: f.token,
        ALIGN_TOKEN: f.token,
        SOURCE_SECRET: "resolved",
      },
    });
    f.children.push(child);
    registerSessionProcess(child, { processes: f.store, runId: f.run.id });
    await expect.poll(() => existsSync(marker), { timeout: 5000 }).toBe(true);
    const receipt = JSON.parse(await readFile(marker, "utf8")) as {
      pid: number;
      secret: string;
      lease: null;
      bridge: null;
    };
    expect(receipt).toMatchObject({ secret: "resolved", lease: null, bridge: null });
    expect(f.store.liveProcessGroupsFor(f.run.id).some((row) => row.pgid === receipt.pid)).toBe(
      true,
    );
    process.kill(Number(await readFile(outer, "utf8")), "SIGKILL");
    await f.bridge.releaseProcesses(f.run.id);
    expect(sampleGroupIdentity(receipt.pid).size).toBe(0);
    expect(f.store.liveProcessGroupsFor(f.run.id).some((row) => row.pgid === receipt.pid)).toBe(
      false,
    );
  },
);

test.skipIf(posixUnavailable)(
  "a valid Run token cannot lease or signal an unrelated process group",
  async () => {
    const f = await fixture();
    const unrelated = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
      detached: true,
      stdio: "ignore",
    });
    f.children.push(unrelated);
    registerSessionProcess(unrelated);
    const response = await fetch(f.bridge.url + "/process-lease", {
      method: "POST",
      headers: { "content-type": "application/json", "x-align-token": f.token },
      body: JSON.stringify({ pid: unrelated.pid }),
    });
    expect(response.status).toBe(403);
    await response.json();
    await f.bridge.releaseProcesses(f.run.id);
    expect(sampleGroupIdentity(unrelated.pid!).has(unrelated.pid!)).toBe(true);
    expect(f.store.liveProcessGroupsFor(f.run.id)).toEqual([]);
  },
);
