import type { Change } from "@align/contracts";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

import {
  type Bench,
  ada,
  core,
  makeBench,
  openHost,
  runDirFor,
  waitFor,
} from "./coordination/engine/host.fixture.js";
import { RealHost } from "./platform/real-host.js";

let bench: Bench;

beforeEach(() => {
  bench = makeBench();
  process.env.ALIGN_SUPERVISE_COALESCE_MS = "40";
});

afterEach(async () => {
  delete process.env.ALIGN_SUPERVISE_COALESCE_MS;
  delete process.env.WORKER_SECRET_TOKEN;
  await bench.dispose();
});

test("persists channel pins in .work/pins.yaml, wires personal apps & memories, and serves channel/app commands", async () => {
  const changes: Change[] = [];
  const host = new RealHost({ stateDir: bench.stateDir });
  bench.hosts.push(host);
  host.subscribe((c) => changes.push(c));
  expect(await host.channelPins()).toEqual([]);

  const project = await host.openProject(bench.repo);
  const pin = await host.saveChannelPin({
    channelId: "ch-core",
    kind: "doc",
    title: "Project Readme",
    target: "README.md",
    subtitle: "Overview",
  });
  expect(existsSync(join(bench.repo, ".work", "pins.yaml"))).toBe(true);
  expect(await host.channelPins("ch-core")).toEqual([
    expect.objectContaining({ id: pin.id, title: "Project Readme", subtitle: "Overview" }),
  ]);
  expect(await host.channelPins("other")).toEqual([]);
  expect(changes).toContainEqual({ collection: "channelPins", ids: [pin.id] });

  const bridgeFile = JSON.parse(
    readFileSync(join(runDirFor(bench, "probe"), "..", "..", "bridge.json"), "utf8"),
  ) as { url: string; userToken: string };
  const callCmd = async (name: string, args: Record<string, unknown>) =>
    (
      await fetch(`${bridgeFile.url}/command`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-align-token": bridgeFile.userToken },
        body: JSON.stringify({ name, args }),
      })
    ).json() as Promise<{ result?: unknown; error?: unknown }>;

  const viaCmd = await callCmd("channel.pin", {
    channelId: "ch-core",
    kind: "web",
    title: "Docs Portal",
    target: "https://example.com/docs",
  });
  expect(viaCmd.error).toBeUndefined();
  expect((await host.channelPins("ch-core")).length).toBe(2);
  const inspected = await callCmd("app.inspect", {});
  expect(inspected.result).toMatchObject({ guestGlobal: "window.alignApp" });

  const savedApp = await host.savePersonalApp({
    id: "kanban-app",
    title: "Kanban",
    sourceCode: "export default () => null",
  });
  expect(
    (await host.personalApps(project.id)).some((a) => a.manifest.id === savedApp.manifest.id),
  ).toBe(true);
  await host.setPersonalAppChannels(savedApp.manifest.id, project.id, ["ch-core"]);
  expect(
    (await host.personalApps(project.id)).find((a) => a.manifest.id === savedApp.manifest.id)
      ?.pinnedChannelIds,
  ).toEqual(["ch-core"]);
  expect((await host.pluginApiCatalog()).guestGlobal).toBe("window.alignApp");

  const memory = await host.saveGlobalMemory({
    title: "Style",
    body: "No shadows",
    projectId: project.id,
  });
  expect((await host.globalMemories(project.id)).some((m) => m.id === memory.id)).toBe(true);
  await host.removeGlobalMemory(memory.id);
  expect((await host.globalMemories(project.id)).some((m) => m.id === memory.id)).toBe(false);

  await host.removePersonalApp(savedApp.manifest.id);
  await host.removeChannelPin(pin.id);
  expect((await host.channelPins("ch-core")).length).toBe(1);
});

test("synthesizes secret-redacted fallback writeback on silent task completion and wakes Coordinator Ada", async () => {
  process.env.WORKER_SECRET_TOKEN = "super-secret-canary-token-99";
  const silentCodex = join(bench.dir, "bin", "codex");
  writeFileSync(
    silentCodex,
    `#!/usr/bin/env node
// ALIGN_FAKE: a fixture the fake Multica daemon may run
"use strict";
const fs = require("node:fs");
const argv = process.argv.slice(2);
if (argv.includes("--version")) { console.log("codex-cli 0.153.4"); process.exit(0); }
const prompt = fs.readFileSync(0, "utf8");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
out({ type: "thread.started", thread_id: "t-silent" });
if (!argv.includes("read-only")) {
  fs.writeFileSync("agent-output.txt", "updated\\n");
  out({ type: "item.completed", item: { type: "agent_message", text: "Finished work using " + (process.env.PROJECT_API_KEY || "") + " and sk-liveSecretKey1234567890" } });
} else {
  out({ type: "item.completed", item: { type: "agent_message", text: "Coordinator reviewed update: " + prompt.slice(0, 24) } });
}
out({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 5 } });
`,
  );
  chmodSync(silentCodex, 0o755);

  const worker = {
    ...ada,
    id: "bob",
    name: "Bob",
    envRefs: { PROJECT_API_KEY: "WORKER_SECRET_TOKEN" },
  };
  const coordinator = { ...ada, id: "ada", name: "Ada" };
  const host = await openHost(bench, [worker, coordinator]);
  await host.updateProject({ coordinatorId: "ada" });
  await host.saveArea(core({ owner: { kind: "agent", id: "bob" } }));

  const task = await host.createTask({ title: "Silent worker task", areaId: "core" });
  const run = await host.dispatch(task.id, { kind: "agent", id: "bob" });
  await waitFor(async () => (await host.runs()).find((r) => r.id === run.id)?.outcome === "done");

  const timeline = await host.taskTimeline(task.id);
  const fallback = timeline.filter((e) => e.kind === "message" && e.writebackSource === "fallback");
  expect(fallback).toHaveLength(1);
  expect(JSON.stringify(fallback)).not.toContain("super-secret-canary-token-99");
  expect(JSON.stringify(fallback)).not.toContain("sk-liveSecretKey1234567890");
  expect(JSON.stringify(timeline)).not.toContain("super-secret-canary-token-99");
  expect(fallback[0]?.kind === "message" && fallback[0].text).toContain("[REDACTED]");

  await waitFor(async () =>
    (await host.runs()).some(
      (r) => r.purpose === "supervision" && r.agentId === "ada" && r.outcome === "done",
    ),
  );
});

test("persists channel execution policy in .work/nodes.yaml and enforces worktree, pinned-doc, and gate behavior", async () => {
  const host = await openHost(bench);
  writeFileSync(join(bench.repo, "PINNED-SPEC.md"), "CHANNEL_PINNED_INVARIANT_42\n");
  await host.saveChannelPin({
    channelId: "core",
    kind: "doc",
    title: "Pinned Spec",
    target: "PINNED-SPEC.md",
  });
  await host.saveArea(
    core({
      policy: { worktreeIsolation: false, adversarialGate: true, autoInjectPinnedDocs: true },
    }),
  );
  await host.close(0);
  const reopened = new RealHost({
    stateDir: bench.stateDir,
    mcpShimPath: join(bench.dir, "shim", "mcp-stdio.js"),
  });
  bench.hosts.push(reopened);
  await reopened.openProject(bench.repo);
  expect((await reopened.areas()).find((a) => a.id === "core")?.policy).toEqual({
    worktreeIsolation: false,
    adversarialGate: true,
    autoInjectPinnedDocs: true,
  });
  const task = await reopened.createTask({ title: "Check channel policy", areaId: "core" });
  const run = await reopened.dispatch(task.id);
  await waitFor(
    async () => (await reopened.runs()).find((r) => r.id === run.id)?.outcome === "done",
  );
  const ws = (await reopened.workspaces()).find((w) => w.id === run.workspaceId);
  expect(ws?.kind).toBe("shared");
  const log = readFileSync(bench.log, "utf8");
  expect(log).toContain("CHANNEL_PINNED_INVARIANT_42");
  expect(log).toContain("对抗审查门禁");
});
