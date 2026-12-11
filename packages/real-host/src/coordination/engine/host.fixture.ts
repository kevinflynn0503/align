import type { AgentInput, AreaInput } from "@align/contracts";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { installFakeClis } from "../../fake-clis.fixture.js";
import { projectStateDir } from "../../work/store/project-registry.js";
import { RealHost } from "../../platform/real-host.js";

/*
 * Shared scaffolding for the Engine tests: a throwaway git repository, the
 * fake CLIs on PATH (the fake Multica daemon of fake-daemon.setup.ts runs
 * them), and a `RealHost` over both. Every test file keeps its own
 * assertions; only the setup lives here.
 */

export interface Bench {
  readonly dir: string;
  readonly repo: string;
  readonly stateDir: string;
  /** Where the fake CLIs record their launches (`ALIGN_FAKE_LOG`). */
  readonly log: string;
  /** Where the fake daemon records the tasks it claimed (`ALIGN_FAKE_DAEMON_LOG`). */
  readonly daemonLog: string;
  /** Hosts `openHost` made on this bench; `dispose` closes them before the repository goes. */
  readonly hosts: RealHost[];
  dispose(): Promise<void>;
}

export const ada: AgentInput = {
  id: "ada",
  name: "Ada",
  provider: "codex",
  model: "",
  instructions: "",
  isolation: "worktree",
};

export const core = (over: Partial<AreaInput> = {}): AreaInput => ({
  id: "core",
  title: "核心",
  parentId: null,
  owner: { kind: "agent", id: "ada" },
  paths: [],
  summary: "",
  docs: [],
  ...over,
});

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd,
    encoding: "utf8",
  });
}

/** A repo with one commit; the fake one-shot `codex` is on PATH afterwards. */
export function makeBench(files: Record<string, string> = {}): Bench {
  const dir = mkdtempSync(join(tmpdir(), "align-bench-"));
  const repo = join(dir, "repo");
  const bin = join(dir, "bin");
  const home = join(dir, "bench-home");
  const log = join(dir, "invocations.jsonl");
  mkdirSync(repo);
  mkdirSync(join(home, ".codex"), { recursive: true });
  mkdirSync(join(home, ".claude"), { recursive: true });
  installFakeClis(bin);
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "README.md"), "# demo\n");
  for (const [name, content] of Object.entries(files)) writeFileSync(join(repo, name), content);
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
  const originalPath = process.env.PATH;
  const originalHome = process.env.HOME;
  const originalCodexHome = process.env.CODEX_HOME;
  const binaries = {
    ALIGN_CODEX_BIN: "codex",
    ALIGN_CLAUDE_BIN: "claude",
    ALIGN_OPENCODE_BIN: "opencode",
  };
  const originalBinaries = Object.entries(binaries).map(([key, name]) => {
    const original = process.env[key];
    process.env[key] = join(bin, name);
    return [key, original] as const;
  });
  process.env.PATH = `${bin}:${originalPath}`;
  process.env.HOME = home;
  process.env.CODEX_HOME = join(home, ".codex");
  process.env.ALIGN_FAKE_LOG = log;
  const daemonLog = join(dir, "daemon.jsonl");
  process.env.ALIGN_FAKE_DAEMON_LOG = daemonLog;
  const hosts: RealHost[] = [];
  return {
    dir,
    repo,
    stateDir: join(dir, "state"),
    log,
    daemonLog,
    hosts,
    async dispose() {
      // A Host still watching `.work/` would read a repository that no longer exists.
      await Promise.all(hosts.splice(0).map((host) => host.close(500).catch(() => undefined)));
      delete process.env.ALIGN_FAKE_LOG;
      delete process.env.ALIGN_FAKE_DAEMON_LOG;
      if (originalHome === undefined) delete process.env.HOME;
      else process.env.HOME = originalHome;
      if (originalCodexHome === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = originalCodexHome;
      process.env.PATH = originalPath;
      for (const [key, value] of originalBinaries)
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * A Host on the bench's repository with the given roster and one node,
 * `core`, owned by the first Agent — `.work` refuses a node whose owner the
 * project does not define, so the default owner follows the roster.
 */
export async function openHost(bench: Bench, agents: AgentInput[] = [ada]): Promise<RealHost> {
  const host = new RealHost({
    stateDir: bench.stateDir,
    mcpShimPath: join(bench.dir, "shim", "mcp-stdio.js"),
  });
  bench.hosts.push(host);
  await host.openProject(bench.repo);
  for (const agent of agents) await host.saveAgent(agent);
  await host.saveArea(core({ owner: agents[0] ? { kind: "agent", id: agents[0].id } : null }));
  return host;
}

/** `runs/<id>` of this repository's project, the way `RunStore` lays it out. */
export function runDirFor(bench: Bench, runId: string): string {
  return join(projectStateDir(bench.stateDir, bench.repo), "runs", runId);
}

export async function waitFor(predicate: () => Promise<boolean> | boolean, ms = 10_000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("timed out");
}

export const taskStatus = async (host: RealHost, taskId: string) =>
  (await host.tasks()).find((t) => t.id === taskId)?.status;

export const runOf = async (host: RealHost, runId: string) =>
  (await host.runs()).find((r) => r.id === runId);
