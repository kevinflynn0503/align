import type { AgentInput, AreaInput, TimelineEvent } from "@align/contracts";
import { hostText } from "@align/contracts";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  AGENT_OUTPUT,
  installAlignCliAgent,
  installFakeClis,
  SEND_MARKER,
} from "../../fake-clis.fixture.js";
import { RealHost } from "../../platform/real-host.js";

/**
 * End to end through the `align` command instead of MCP: the Host writes the
 * shim into `<stateDir>/bin`, the test puts that directory on PATH the way the
 * Host will for a real Run, and a fake `codex` reports its progress, its
 * completion and its messages to another task by shelling out to it.
 */

const CLI_ENTRY = join(import.meta.dirname, "..", "..", "..", "..", "cli", "dist", "main.js");

let dir: string;
let repo: string;
let stateDir: string;
let originalPath: string | undefined;
let originalHome: string | undefined;
let originalCodexHome: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "align-cli-e2e-"));
  repo = join(dir, "repo");
  stateDir = join(dir, "state");
  mkdirSync(repo);
  mkdirSync(join(dir, "home", ".codex"), { recursive: true });
  mkdirSync(join(dir, "home", ".claude"), { recursive: true });
  installFakeClis(join(dir, "bin"));
  installAlignCliAgent(join(dir, "bin"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
  writeFileSync(join(repo, "README.md"), "# demo\n");
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "add", "."], { cwd: repo });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init"], {
    cwd: repo,
  });
  originalPath = process.env.PATH;
  originalHome = process.env.HOME;
  originalCodexHome = process.env.CODEX_HOME;
  process.env.HOME = join(dir, "home");
  process.env.CODEX_HOME = join(dir, "home", ".codex");
});

afterEach(async () => {
  // a Host still watching `.work/` must not outlive the repository it watches
  await Promise.all(hosts.splice(0).map((host) => host.close(500).catch(() => undefined)));
  process.env.PATH = originalPath;
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
  if (originalCodexHome === undefined) delete process.env.CODEX_HOME;
  else process.env.CODEX_HOME = originalCodexHome;
  delete process.env.ALIGN_FAKE_TARGET;
  delete process.env.ALIGN_FAKE_WAIT_OUT;
  rmSync(dir, { recursive: true, force: true });
});

/** The note the fake sender leaves, exactly as the Host words it. */
const NOTE = hostText("zh").events.noteFrom("Ada", "写文件", "帮我把接口定下来");

/** Every timeline entry of the receiving task that is that note. */
const notesOn = async (host: RealHost, taskId: string) =>
  (await host.taskTimeline(taskId)).filter((e) => e.kind === "message" && e.text === NOTE);

const waitFor = async (predicate: () => Promise<boolean>, ms = 30_000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
};

const area = (over: Partial<AreaInput>): AreaInput => ({
  id: "core",
  title: "核心",
  parentId: null,
  owner: { kind: "agent", id: "ada" },
  paths: [],
  summary: "",
  docs: [],
  ...over,
});

const agent = (over: Partial<AgentInput>): AgentInput => ({
  id: "ada",
  name: "Ada",
  provider: "codex",
  model: "",
  instructions: "",
  isolation: "worktree",
  effort: "",
  ...over,
});

const hosts: RealHost[] = [];

async function open() {
  const host = new RealHost({ stateDir, cliEntryPath: CLI_ENTRY });
  hosts.push(host);
  await host.openProject(repo);
  // What the Host will do for every child process (docs/product/32 §6.4).
  process.env.PATH = `${join(stateDir, "bin")}:${join(dir, "bin")}:${originalPath}`;
  return host;
}

/**
 * A person's terminal: no ALIGN_* variables, credentials from bridge.json.
 * Spawned asynchronously — the bridge it talks to is served by this very
 * process, so a synchronous child would deadlock against its own Host.
 */
function terminal(
  args: readonly string[],
  command = "align",
): Promise<{ code: number; stdout: string }> {
  const env: NodeJS.ProcessEnv = { ...process.env, ALIGN_STATE_DIR: stateDir };
  delete env.ALIGN_BRIDGE_URL;
  delete env.ALIGN_TOKEN;
  return new Promise((resolve) => {
    execFile(command, [...args], { encoding: "utf8", env, cwd: repo }, (error, stdout, stderr) => {
      const code = (error as { code?: number } | null)?.code ?? 0;
      resolve({ code, stdout: `${stdout}${error ? stderr : ""}` });
    });
  });
}

describe("the align command from a Run", () => {
  it("carries progress and completion into the timeline through the PATH shim", async () => {
    const host = await open();
    await host.saveAgent(agent({}));
    await host.saveArea(area({}));
    await host.updateProject({ checks: [] });
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    const run = await host.dispatch(task.id);
    await waitFor(
      async () => (await host.tasks()).find((t) => t.id === task.id)?.status === "review",
    );

    const events: TimelineEvent[] = [];
    for await (const e of host.runStream(run.id)) events.push(e);
    expect(events.some((e) => e.kind === "progress" && e.text === "读到一半")).toBe(true);
    expect(
      events.some(
        (e) => e.kind === "message" && e.role === "agent" && e.text.includes("align CLI"),
      ),
      "task done through the CLI should reach the Run",
    ).toBe(true);
    const review = (await host.reviews()).find((r) => r.runId === run.id)!;
    expect(review.files.map((f) => f.path)).toEqual([AGENT_OUTPUT]);
  });

  it("delivers a send to another task, wakes its owner and returns their stop point", async () => {
    const host = await open();
    await host.saveAgent(agent({}));
    await host.saveAgent(agent({ id: "bob", name: "Bob", isolation: "shared" }));
    await host.saveArea(area({}));
    await host.saveArea(area({ id: "docs", title: "文档", owner: { kind: "agent", id: "bob" } }));
    await host.updateProject({ checks: [], coordinatorId: "ada" });

    const receiver = await host.createTask({ title: "定接口", areaId: "docs" });
    // The marker rides on the acceptance criteria, not the title: the title
    // travels inside the message and would otherwise make the receiver send back.
    const sender = await host.createTask({
      title: "写文件",
      areaId: "core",
      acceptance: SEND_MARKER,
    });
    process.env.ALIGN_FAKE_TARGET = receiver.id;
    process.env.ALIGN_FAKE_WAIT_OUT = join(dir, "wait.json");
    await host.dispatch(sender.id);
    await waitFor(
      async () => (await host.tasks()).find((t) => t.id === sender.id)?.status === "review",
    );

    // Recorded once, attributed to its sender — not again as if a person had typed it.
    expect(await notesOn(host, receiver.id)).toMatchObject([{ role: "agent" }]);
    expect((await host.runs()).some((r) => r.taskId === receiver.id)).toBe(true);

    const waited = JSON.parse(readFileSync(join(dir, "wait.json"), "utf8")) as {
      delivered: boolean;
      stop: string | null;
      events: TimelineEvent[];
    };
    expect(waited.delivered).toBe(true);
    expect(waited.stop).toBe("run");
    expect(waited.events.length).toBeGreaterThan(0);
  });
});

describe("align from a person's terminal", () => {
  it("finds the Host through bridge.json and reports the connection", async () => {
    const host = await open();
    await host.saveAgent(agent({}));
    await host.saveArea(area({}));
    await host.createTask({ title: "写文件", areaId: "core" });

    const doctor = await terminal(["doctor", "--json"]);
    expect(doctor.code).toBe(0);
    const report = JSON.parse(doctor.stdout) as {
      connected: boolean;
      url: string;
      source: string;
      families: string[];
      commands: number;
    };
    expect(report).toMatchObject({ connected: true, source: "bridge.json" });
    expect(report.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(report.families).toContain("run");
    expect(report.commands).toBeGreaterThan(report.families.length);

    const listed = await terminal(["--json", "task", "list"]);
    expect(listed.code).toBe(0);
    expect((JSON.parse(listed.stdout) as { tasks: { title: string }[] }).tasks).toMatchObject([
      { title: "写文件" },
    ]);
  });

  it("says so, with a hint, when no Host is listening", async () => {
    mkdirSync(stateDir, { recursive: true });
    const offline = await terminal([CLI_ENTRY, "doctor", "--json"], process.execPath);
    expect(offline.code).toBe(1);
    const report = JSON.parse(offline.stdout) as { connected: boolean; hint: string };
    expect(report).toMatchObject({ connected: false, url: null });
    expect(report.hint).toContain("ALIGN_BRIDGE_URL");
  });
});
