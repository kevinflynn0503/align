import type { TimelineEvent } from "@align/contracts";
import { chmodSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  type Bench,
  git,
  makeBench,
  openHost,
  waitFor,
} from "./coordination/engine/host.fixture.js";
import { AGENT_OUTPUT, lastInvocation, readInvocations } from "./fake-clis.fixture.js";
import { WORKTREES_DIR } from "./workspace/git.js";
import { RealHost } from "./platform/real-host.js";

/*
 * The five end-to-end main paths of docs/product/29 §5.3 on the shipping Host:
 * a throwaway git repository, the fake `codex` from fake-clis.fixture.ts on
 * PATH, and every assertion against what a person would see afterwards — the
 * Host's own answers and what is on disk. The UI layer of the same five paths
 * is packages/ui/src/golden-paths.test.tsx.
 */

let bench: Bench;
let host: RealHost | null = null;

beforeEach(() => (bench = makeBench()));
afterEach(async () => {
  // a failed assertion may leave a CLI mid-turn; closing under it only adds noise
  await waitFor(
    async () => (await host?.runs())?.every((r) => r.outcome !== "running") ?? true,
    5000,
  ).catch(() => undefined);
  await host?.close(0);
  host = null;
  await bench.dispose();
});

const bob = {
  id: "bob",
  name: "Bob",
  provider: "codex",
  model: "",
  instructions: "",
  isolation: "worktree",
} as const;

const status = async (taskId: string) => (await host!.tasks()).find((t) => t.id === taskId)?.status;
const inReview = (taskId: string) => waitFor(async () => (await status(taskId)) === "review");
/** Where the Host puts a task's worktree; resolved, since git reports real paths (macOS /var → /private/var). */
const worktreeOf = (taskId: string) =>
  realpathSync(join(bench.repo, WORKTREES_DIR, taskId.toLowerCase()));
const worktrees = () =>
  git(bench.repo, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length));

/**
 * Put this in a task title to make the fake codex below ask the person before
 * it writes and write their answer into its output (32 §5.5).
 */
const DECIDE_MARKER = "[decide]";

/** The fixture's `codex exec --json` shape, plus one `task_ask` question. */
const FAKE_CODEX_ASKING = `#!/usr/bin/env node
// ALIGN_FAKE: a fixture the fake Multica daemon may run
"use strict";
const fs = require("node:fs");
const argv = process.argv.slice(2);
if (argv.includes("--version")) { console.log("codex-cli 0.153.4"); process.exit(0); }
const prompt = fs.readFileSync(0, "utf8");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const creds = {};
for (const arg of argv) {
  const m = /^mcp_servers\\.align\\.env=\\{(.*)\\}$/.exec(arg);
  if (!m) continue;
  for (const pair of m[1].split(",")) {
    const [k, v] = pair.split("=");
    creds[k] = JSON.parse(v);
  }
}
const call = async (name, args) => {
  const res = await fetch(creds.ALIGN_BRIDGE_URL + "/command", {
    method: "POST",
    headers: { "content-type": "application/json", "x-align-token": creds.ALIGN_TOKEN },
    body: JSON.stringify({ name, args }),
  });
  return (await res.json()).result;
};
(async () => {
  out({ type: "thread.started", thread_id: "thread-1" });
  let text = "hello from agent\\n";
  if (prompt.includes(${JSON.stringify(DECIDE_MARKER)})) {
    const reply = await call("task_ask", { title: "write .env?", body: "写入 .env" });
    text += "answer: " + reply.answer + "\\n";
  }
  fs.writeFileSync(${JSON.stringify(AGENT_OUTPUT)}, text);
  out({ type: "item.completed", item: { type: "file_change", changes: [{ path: ${JSON.stringify(AGENT_OUTPUT)}, kind: "add" }] } });
  await call("task_done", { summary: "done" });
  out({ type: "item.completed", item: { type: "agent_message", text: "done" } });
  out({ type: "turn.completed" });
})();
`;

describe("golden paths on the real Host", () => {
  it("首次使用：opens a bare repository, the coordinator proposes a tree, accepting it writes .work/", async () => {
    host = new RealHost({
      stateDir: bench.stateDir,
      mcpShimPath: join(bench.dir, "shim.js"),
    });
    expect(existsSync(join(bench.repo, ".work"))).toBe(false);
    const project = await host.openProject(bench.repo);
    expect(project.name).toBe("repo");
    expect(existsSync(join(bench.repo, ".work", "project.yaml"))).toBe(true);
    expect(existsSync(join(bench.repo, ".align"))).toBe(false);
    // a fresh `.work` holds the project node and nothing else
    expect((await host.areas()).map((a) => a.parentId)).toEqual([null]);
    expect(await host.tasks()).toEqual([]);

    await host.saveAgent({
      id: "ada",
      name: "Ada",
      provider: "codex",
      model: "",
      instructions: "",
      isolation: "worktree",
    });
    await host.updateProject({ coordinatorId: "ada" });
    await host.proposeTree("ada", "");
    await waitFor(async () => (await host!.inbox()).length === 1);
    const item = (await host.inbox())[0]!;
    if (item.kind !== "proposal") throw new Error(`expected a proposal, got ${item.kind}`);
    expect(item.proposal.areas.length).toBeGreaterThan(0);
    expect(item.proposal.tasks.length).toBeGreaterThan(0);

    await host.acceptProposal(item.id, item.proposal);
    expect(await host.inbox()).toEqual([]);
    const areas = await host.areas();
    const proposed = item.proposal.areas.map((a) => a.id);
    expect(areas.map((a) => a.id).filter((id) => proposed.includes(id))).toEqual(proposed);
    const nodes = readFileSync(join(bench.repo, ".work", "nodes.yaml"), "utf8");
    for (const a of item.proposal.areas) expect(nodes).toContain(a.title);
    const tasks = await host.tasks();
    expect(tasks.map((t) => t.title)).toEqual(item.proposal.tasks.map((t) => t.title));
    expect(tasks.every((t) => t.status === "todo")).toBe(true);
    for (const t of tasks) expect(nodes).toContain(t.title);

    // a second Host over the same repository reads the tree back from the files
    const again = new RealHost({
      stateDir: join(bench.dir, "state2"),
    });
    await again.openProject(bench.repo);
    expect((await again.areas()).map((a) => a.id)).toEqual(areas.map((a) => a.id));
    expect((await again.tasks()).map((t) => t.id)).toEqual(tasks.map((t) => t.id));
    await again.close(0);
  });

  it("派发与并发：two tasks to two agents run side by side, each in its own worktree", async () => {
    host = await openHost(bench, [
      {
        id: "ada",
        name: "Ada",
        provider: "codex",
        model: "",
        instructions: "",
        isolation: "worktree",
      },
      bob,
    ]);
    const t1 = await host.createTask({ title: "写文件一", areaId: "core" });
    const t2 = await host.createTask({ title: "写文件二", areaId: "core" });
    expect(worktrees()).toHaveLength(1);

    const r1 = await host.dispatch(t1.id, { kind: "agent", id: "ada" });
    const r2 = await host.dispatch(t2.id, { kind: "agent", id: "bob" });
    expect([r1.agentId, r2.agentId]).toEqual(["ada", "bob"]);
    expect(await status(t1.id)).toBe("running");
    expect(await status(t2.id)).toBe("running");

    expect((await host.workspaces()).map((w) => w.taskId).sort()).toEqual([t1.id, t2.id].sort());

    await waitFor(async () => {
      const runs = await host!.runs();
      return [r1.id, r2.id].every((id) => runs.find((r) => r.id === id)?.outcome === "done");
    });
    // Each ran in a worktree of its own and came back as its own branch, checked out for review.
    const cwds = readInvocations(bench.log).map((i) => i.cwd);
    expect(new Set(cwds).size).toBe(2);
    const ws = await host.workspaces();
    expect(new Set(ws.map((w) => w.branch)).size).toBe(2);
    expect(worktrees()).toContain(worktreeOf(t1.id));
    expect(worktrees()).toContain(worktreeOf(t2.id));
    for (const w of ws) expect(existsSync(join(w.path, AGENT_OUTPUT))).toBe(true);
    // both candidates are on their own branch; main has moved for neither
    expect(existsSync(join(bench.repo, AGENT_OUTPUT))).toBe(false);
    expect((await host.reviews()).map((r) => r.taskId).sort()).toEqual([t1.id, t2.id].sort());
    // Two Runs finishing in the same instant both patch tasks.csv; the file
    // mutations queue behind each other (32 §8.3), so neither row is lost.
    await waitFor(
      async () => (await status(t1.id)) === "review" && (await status(t2.id)) === "review",
    );
  });

  it("拍板：the agent asks before writing, the inbox holds it, the answer lets the run reach review", async () => {
    const codex = join(bench.dir, "bin", "codex");
    writeFileSync(codex, FAKE_CODEX_ASKING);
    chmodSync(codex, 0o755);
    host = await openHost(bench);
    const task = await host.createTask({ title: `写文件 ${DECIDE_MARKER}`, areaId: "core" });
    expect(await host.inbox()).toEqual([]);
    const run = await host.dispatch(task.id);

    await waitFor(async () => (await host!.inbox()).length === 1);
    const item = (await host.inbox())[0]!;
    expect(item).toMatchObject({ kind: "question", runId: run.id, taskId: task.id });
    expect((await host.runs()).find((r) => r.id === run.id)?.outcome).toBe("waiting_human");
    // The Task follows its Run's stop point a moment later (the tasks.csv write is queued).
    await waitFor(async () => (await status(task.id)) === "waiting");
    // parked: nothing has been delivered yet
    expect(existsSync(join(bench.repo, WORKTREES_DIR))).toBe(false);

    await host.resolveInbox(item.id, "allow");
    expect(await host.inbox()).toEqual([]);
    await inReview(task.id);
    const events: TimelineEvent[] = [];
    for await (const e of host.runStream(run.id)) events.push(e);
    expect(events.some((e) => e.kind === "inbox" && e.item.kind === "question")).toBe(true);
    expect(events.some((e) => e.kind === "inbox_resolved" && e.itemId === item.id)).toBe(true);
    const review = (await host.reviews()).find((r) => r.runId === run.id)!;
    expect(review.decision).toBe("pending");
    // the CLI got the person's answer verbatim
    expect(review.files[0]?.patch).toContain("answer: allow");
  });

  it("审查：the candidate shows its diff and checks; merging lands it on main and the node says done", async () => {
    host = await openHost(bench);
    await host.updateProject({ checks: [`test -f ${AGENT_OUTPUT}`] });
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    const run = await host.dispatch(task.id);
    await inReview(task.id);

    const review = (await host.reviews()).find((r) => r.runId === run.id)!;
    expect(review.decision).toBe("pending");
    expect(review.files.map((f) => f.path)).toEqual([AGENT_OUTPUT]);
    expect(review.files[0]!.patch).toContain("+hello from agent");
    expect(review.checks).toEqual([
      expect.objectContaining({ command: `test -f ${AGENT_OUTPUT}`, exitCode: 0 }),
    ]);
    const branch = (await host.workspaces()).find((w) => w.taskId === task.id)!.branch!;
    expect(git(bench.repo, "branch", "--list", branch).trim()).not.toBe("");

    await host.merge(run.id);
    expect(await status(task.id)).toBe("done");
    expect((await host.reviews()).find((r) => r.runId === run.id)?.decision).toBe("merged");
    expect(git(bench.repo, "show", `HEAD:${AGENT_OUTPUT}`)).toContain("hello from agent");
    expect(git(bench.repo, "branch", "--list", branch).trim()).toBe("");
    expect(worktrees()).toHaveLength(1);
    expect(await host.workspaces()).toEqual([]);
    // the node's own state in `.work/nodes.yaml` says done as well
    const nodes = readFileSync(join(bench.repo, ".work", "nodes.yaml"), "utf8");
    const at = nodes.indexOf(`id: ${task.id}`);
    expect(at).toBeGreaterThan(-1);
    expect(
      nodes.slice(
        at,
        nodes.indexOf("\n  - id:", at + 1) === -1 ? undefined : nodes.indexOf("\n  - id:", at + 1),
      ),
    ).toContain("state: done");
  });

  it("打回：rejecting with a reason starts a new run whose prompt and the task's conversation carry it", async () => {
    host = await openHost(bench);
    const task = await host.createTask({ title: "写文件", areaId: "core" });
    const first = await host.dispatch(task.id);
    await inReview(task.id);
    expect(readInvocations(bench.log)).toHaveLength(1);

    const reason = "缺少测试";
    const decided = await host.reject(first.id, reason);
    expect(decided).toMatchObject({ decision: "rejected", rejectReason: reason });
    const runs = (await host.runs()).filter((r) => r.taskId === task.id);
    expect(runs).toHaveLength(2);
    const next = runs.find((r) => r.id !== first.id)!;
    expect(next.agentId).toBe(first.agentId);
    expect(next.workspaceId).toBe(first.workspaceId);
    expect(await status(task.id)).toBe("running");

    // the person's words reach both the conversation and the agent's next turn
    const timeline = await host.taskTimeline(task.id);
    expect(timeline.find((e) => e.kind === "review")).toMatchObject({
      decision: "rejected",
      reason,
    });
    await inReview(task.id);
    expect(readInvocations(bench.log)).toHaveLength(2);
    expect(lastInvocation(bench.log, "codex")!.prompt).toContain(reason);
    expect((await host.runs()).find((r) => r.id === next.id)?.outcome).toBe("done");
    expect((await host.reviews()).find((r) => r.runId === next.id)?.decision).toBe("pending");
    expect(worktrees()).toHaveLength(2);
  });
});
