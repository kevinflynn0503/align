import type { AgentInput, AreaInput, Change } from "@align/contracts";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ASK_MARKER, installFakeClis } from "./fake-clis.fixture.js";
import { HostCore } from "./platform/host-core.js";
import { RealHost } from "./platform/real-host.js";
import { RpcClient } from "./platform/rpc/client.js";
import { RpcServer } from "./platform/rpc/server.js";

/**
 * One Host, several open repositories (docs/product/32 §4.4 rule 6). A
 * `RealHost` is a session: it points at one of the core's projects, and what
 * happens in another one is none of its business.
 */

const ada: AgentInput = {
  id: "ada",
  name: "Ada",
  provider: "codex",
  model: "",
  instructions: "",
  isolation: "worktree",
};

const area = (over: Partial<AreaInput> = {}): AreaInput => ({
  id: "core",
  title: "核心",
  parentId: null,
  owner: { kind: "agent", id: "ada" },
  paths: [],
  summary: "",
  docs: [],
  ...over,
});

let dir: string;
let alpha: string;
let beta: string;
let core: HostCore;
let originalPath: string | undefined;
let originalHome: string | undefined;
let originalCodexHome: string | undefined;

function repoAt(name: string): string {
  const repo = join(dir, name);
  mkdirSync(repo);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo });
  git("init", "-q", "-b", "main");
  writeFileSync(join(repo, "README.md"), `# ${name}\n`);
  writeFileSync(join(repo, "same.md"), `${name} contents\n`);
  git("add", ".");
  git("commit", "-q", "-m", "init");
  return repo;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "align-multi-project-"));
  mkdirSync(join(dir, "home", ".codex"), { recursive: true });
  mkdirSync(join(dir, "home", ".claude"), { recursive: true });
  installFakeClis(join(dir, "bin"));
  originalPath = process.env.PATH;
  originalHome = process.env.HOME;
  originalCodexHome = process.env.CODEX_HOME;
  process.env.PATH = `${join(dir, "bin")}:${originalPath}`;
  process.env.HOME = join(dir, "home");
  process.env.CODEX_HOME = join(dir, "home", ".codex");
  alpha = repoAt("alpha");
  beta = repoAt("beta");
  core = new HostCore({ stateDir: join(dir, "state") });
});

afterEach(async () => {
  await core.close(0).catch(() => undefined);
  process.env.PATH = originalPath;
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
  if (originalCodexHome === undefined) delete process.env.CODEX_HOME;
  else process.env.CODEX_HOME = originalCodexHome;
  rmSync(dir, { recursive: true, force: true });
});

const waitFor = async (predicate: () => Promise<boolean>, ms = 8000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timed out");
};

const settle = () => new Promise((r) => setTimeout(r, 150));

describe("two sessions on one Host", () => {
  it("serve two repositories whose tasks, runs and changes never mix", async () => {
    const one = new RealHost(core);
    const two = new RealHost(core);
    await one.openProject(alpha);
    await two.openProject(beta);
    for (const session of [one, two]) {
      await session.saveAgent(ada);
      await session.saveArea(area());
    }

    const heardByTwo: Change[] = [];
    two.subscribe((c) => heardByTwo.push(c));
    await one.createTask({ title: "甲", areaId: "core" });
    await settle();

    // beta's own delayed `.work/` watcher notices (nodes.yaml carries areas and tasks alike) are
    // valid wake-ups; alpha's Runs must not leak into beta.
    expect(heardByTwo.filter((c) => c.collection === "runs")).toEqual([]);
    expect((await one.tasks()).map((t) => t.title)).toEqual(["甲"]);
    expect(await two.tasks()).toEqual([]);

    const run = await one.dispatch((await one.tasks())[0]!.id);
    expect((await two.runs()).map((r) => r.id)).toEqual([]);
    await waitFor(async () => (await one.runs()).find((r) => r.id === run.id)?.outcome === "done");
    // The run verdict precedes task writeback; leave the fixture alive until that result is saved.
    await waitFor(
      async () => (await one.tasks()).find((t) => t.id === run.taskId)?.status === "review",
    );
    expect((await two.runs()).length).toBe(0);
  });

  it("join the repository that is already open, leaving its live Run alone", async () => {
    const one = new RealHost(core);
    await one.openProject(alpha);
    await one.saveAgent(ada);
    await one.saveArea(area());
    const task = await one.createTask({ title: `写文件 ${ASK_MARKER}`, areaId: "core" });
    const run = await one.dispatch(task.id);
    await waitFor(async () => (await one.inbox()).some((i) => i.kind === "question"));

    const two = new RealHost(core);
    await two.openProject(alpha);
    expect(core.openProjects.length).toBe(1);
    expect((await two.runs()).map((r) => [r.id, r.outcome])).toEqual([[run.id, "waiting_human"]]);

    const question = (await two.inbox()).find((i) => i.kind === "question")!;
    await two.resolveInbox(question.id, "Align");
    await waitFor(
      async () => (await one.tasks()).find((t) => t.id === task.id)?.status === "review",
    );
  });

  it("stop hearing the repository a session moves away from", async () => {
    const mover = new RealHost(core);
    const stays = new RealHost(core);
    await mover.openProject(alpha);
    await stays.openProject(alpha);
    await stays.saveAgent(ada);
    await stays.saveArea(area());

    const heard: Change[] = [];
    mover.subscribe((c) => heard.push(c));
    const alphaRead = mover.readFile("same.md", alpha);
    await mover.openProject(beta);
    heard.length = 0;
    expect(await alphaRead).toBe("alpha contents\n");
    for (const stale of [
      mover.contextResources(alpha),
      mover.readContextAsset(".work/assets/missing.png", alpha),
      mover.fileHistory("same.md", alpha),
      mover.readFileAt("same.md", "HEAD", alpha),
    ])
      await expect(stale).rejects.toThrow(/项目已切换/);
    await expect(mover.writeFile("same.md", "wrong\n", alpha)).rejects.toThrow(/项目已切换/);

    await stays.createTask({ title: "留在 alpha", areaId: "core" });
    await settle();
    expect(heard).toEqual([]);
    expect(core.openProjects.length).toBe(2);

    await mover.saveAgent(ada);
    await mover.saveArea(area());
    await mover.createTask({ title: "在 beta", areaId: "core" });
    expect(heard.some((c) => c.collection === "tasks")).toBe(true);
    expect((await mover.tasks()).map((t) => t.title)).toEqual(["在 beta"]);
  });
});

describe("the Host process", () => {
  it("gives each connection a session, so two clients hold two repositories", async () => {
    const socket = join(dir, "host.sock");
    const server = new RpcServer(() => new RealHost(core), { socketPath: socket, token: "s3cret" });
    await server.listen();
    const first = await RpcClient.connect(socket, "s3cret", "one");
    const second = await RpcClient.connect(socket, "s3cret", "two");
    try {
      expect((await first.openProject(alpha)).name).toBe("alpha");
      expect((await second.openProject(beta)).name).toBe("beta");

      const heardByFirst: Change[] = [];
      first.subscribe((c) => heardByFirst.push(c));
      const heardBySecond: Change[] = [];
      second.subscribe((c) => heardBySecond.push(c));
      await settle();

      await second.saveAgent(ada);
      await second.saveArea(area());
      await waitFor(async () => heardBySecond.some((c) => c.collection === "areas"));
      expect(heardByFirst).toEqual([]);
      // each `.work` starts with its own project node; only beta gained `core`
      expect((await first.areas()).map((a) => a.id)).not.toContain("core");
      expect((await second.areas()).map((a) => a.id)).toContain("core");
    } finally {
      first.close();
      second.close();
      await server.close();
    }
  });

  it("closes a project nobody is attached to once it has been idle", async () => {
    const brief = new HostCore({
      stateDir: join(dir, "brief"),
      idleProjectMs: 0,
      idleCheckMs: 20,
    });
    const session = new RealHost(brief);
    await session.openProject(alpha);
    expect(brief.openProjects.map((p) => p.repoRoot)).toEqual([alpha]);

    await session.close();
    await waitFor(async () => brief.openProjects.length === 0);
    await brief.close(0);
  });
});
