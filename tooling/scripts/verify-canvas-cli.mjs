/** Opt-in native Codex conversation acceptance. All project writes stay in a fresh temporary repository. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { RealHost } from "../../packages/real-host/dist/index.js";

const { values } = parseArgs({
  options: {
    binary: { type: "string" },
    model: { type: "string", default: "" },
    effort: { type: "string", default: "" },
    timeout: { type: "string", default: "120" },
  },
});
assert(values.binary, "Pass the verified installed Codex binary");
const timeout = Number(values.timeout) * 1000;
assert(timeout > 0 && timeout <= 300_000);
const directory = await mkdtemp(join(tmpdir(), "align-canvas-cli-"));
const repo = join(directory, "repo"),
  stateDir = join(directory, "state");
await mkdir(repo);
const git = (...args) =>
  execFileSync(
    "git",
    ["-c", "user.name=Align Acceptance", "-c", "user.email=acceptance@localhost", ...args],
    { cwd: repo, encoding: "utf8" },
  ).trim();
git("init", "-q", "-b", "main");
await writeFile(join(repo, "README.md"), "# Isolated canvas conversation acceptance\n");
git("add", "README.md");
git("commit", "-q", "-m", "fixture");
process.env.ALIGN_SUPERVISE = "0";
let host = new RealHost({ stateDir });
const receipt = {
  directory,
  repo,
  stateDir,
  binary: values.binary,
  model: values.model,
  effort: values.effort,
  startedAt: new Date().toISOString(),
  runs: [],
};
console.log(`Canvas acceptance artifacts: ${directory}`);
const wait = async (condition, label) => {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const value = await condition();
    if (value) return value;
    if ((await host.inbox()).some((item) => item.kind === "permission"))
      throw new Error(`Unexpected permission while ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out: ${label}`);
};
const finish = async (run, marker) => {
  const current = await wait(async () => {
    const hit = (await host.runs()).find((r) => r.id === run.id);
    return hit && !["running", "waiting_human"].includes(hit.outcome) ? hit : null;
  }, `waiting for ${run.id}`);
  receipt.runs.push(current);
  assert.equal(current.outcome, "done", current.summary);
  assert(
    current.summary?.includes(marker),
    "The actual CLI reply did not contain the expected material marker",
  );
  return current;
};
try {
  await host.setRuntimeBinary("codex", values.binary);
  const runtime = (await host.probeRuntimes(["codex"]))[0];
  assert.equal(runtime?.status, "ready", runtime?.message);
  receipt.version = runtime.version;
  if (values.model)
    assert(runtime.models.includes(values.model), "Selected model was not advertised");
  if (values.effort)
    assert(runtime.efforts.includes(values.effort), "Selected effort was not advertised");
  await host.openProject(repo);
  const agent = await host.saveAgent({
    id: "reader",
    name: "Codex 验收",
    provider: "codex",
    runtime: "codex",
    model: values.model,
    effort: values.effort,
    permission: "read-only",
    isolation: "worktree",
    instructions:
      "This is a read-only conversation acceptance. Materials are included in the prompt. Never call any tools, delegate, write files or update work. Answer with exactly the requested marker from the materials or this conversation's prior messages.",
  });
  const alpha = `ALPHA-${randomUUID()}`,
    beta = `BETA-${randomUUID()}`;
  await host.writeProjectContent(".work/notes/alpha.md", alpha, repo, null);
  await host.writeProjectContent(".work/notes/beta.md", beta, repo, null);
  const create = (id, material) =>
    host.saveConversation(
      {
        id,
        title: id,
        draft: "retained draft",
        agentId: agent.id,
        workId: null,
        sources: [{ ref: { kind: "note", id: material } }],
      },
      null,
      repo,
    );
  let a = await create("question-a", "alpha");
  const b = await create("question-b", "beta");
  const cards = [
    {
      id: "note-a",
      type: "note",
      data: { kind: "note", path: ".work/notes/alpha.md" },
      position: { x: 0, y: 0 },
      style: { width: 400, height: 200 },
    },
    {
      id: "note-b",
      type: "note",
      data: { kind: "note", path: ".work/notes/beta.md" },
      position: { x: 0, y: 280 },
      style: { width: 400, height: 200 },
    },
    ...[a, b].map((q, i) => ({
      id: q.conversation.id,
      type: "conversation",
      data: { kind: "conversation", conversationId: q.conversation.id },
      position: { x: 480, y: i * 280 },
      style: { width: 300, height: 200 },
    })),
  ];
  await host.writeProjectContent(
    ".work/space.json",
    JSON.stringify({ version: 2, nodes: cards, edges: [], viewport: { x: 20, y: 20, zoom: 1 } }),
    repo,
    null,
  );
  const input = (q, text) => ({
    id: q.conversation.id,
    expectedRevision: q.revision,
    requestId: randomUUID(),
    text,
  });
  const firstInput = input(
    a,
    "Reply with only the complete ALPHA marker included in the source material.",
  );
  const first = await host.sendConversation(firstInput, repo);
  await finish(first, alpha);
  assert.equal((await host.sendConversation(firstInput, repo)).id, first.id);
  const second = await host.sendConversation(
    input(b, "Reply with only the complete BETA marker included in the source material."),
    repo,
  );
  await finish(second, beta);
  await host.writeProjectContent(
    ".work/notes/alpha.md",
    "The original marker has been replaced.",
    repo,
    alpha,
  );
  assert.equal((await host.conversationTurnInput(first.id, repo)).sources[0].body, alpha);
  assert.equal((await host.conversationTurnInput(second.id, repo)).sources[0].body, beta);
  a = await host.saveConversation({ ...a.conversation, sources: [] }, a.revision, repo);
  assert.deepEqual(await host.tasks(), []);
  assert.deepEqual(await host.workspaces(), []);
  await host.close();
  host = new RealHost({ stateDir });
  await host.openProject(repo);
  const resumed = await host.sendConversation(
    input(
      a,
      "From our previous exchange, repeat the complete marker you answered earlier. No source is attached now. Do not call tools.",
    ),
    repo,
  );
  await finish(resumed, alpha);
  const aEvents = await host.conversationTimeline(a.conversation.id, repo);
  const bEvents = await host.conversationTimeline(b.conversation.id, repo);
  assert(!JSON.stringify(aEvents).includes(beta), "Another conversation leaked into question A");
  assert(!JSON.stringify(bEvents).includes(alpha), "Another conversation leaked into question B");
  const stopping = await host.sendConversation(
    input(b, "Discuss how you would validate the provided material in detail without tools."),
    repo,
  );
  await wait(
    async () =>
      (await host.conversationTimeline(b.conversation.id, repo)).some(
        (e) => e.runId === stopping.id && e.kind === "turn" && e.phase === "started",
      ),
    "native turn start before cancellation",
  );
  await host.stopRun(stopping.id);
  const stopped = (await host.runs()).find((r) => r.id === stopping.id);
  assert.equal(stopped?.outcome, "stopped");
  receipt.runs.push(stopped);
  assert.equal(
    (await host.listConversations(repo)).find((q) => q.conversation.id === b.conversation.id)
      .conversation.draft,
    "retained draft",
  );
  assert.deepEqual(await host.tasks(), []);
  assert.deepEqual(await host.workspaces(), []);
  await writeFile(join(directory, "question-a-events.json"), JSON.stringify(aEvents, null, 2));
  await writeFile(
    join(directory, "question-b-events.json"),
    JSON.stringify(await host.conversationTimeline(b.conversation.id, repo), null, 2),
  );
  receipt.passed = true;
  console.log(
    JSON.stringify({
      passed: true,
      version: runtime.version,
      model: values.model,
      runs: receipt.runs.map((r) => ({ id: r.id, outcome: r.outcome })),
      isolatedQuestions: true,
      immutableInput: true,
      nativeResume: true,
      stopped: true,
      tasks: 0,
      worktrees: 0,
    }),
  );
} catch (error) {
  receipt.passed = false;
  receipt.error = error instanceof Error ? error.message : String(error);
  console.error(receipt.error);
  process.exitCode = 1;
} finally {
  for (const run of host.liveRuns()) await host.stopRun(run.id);
  receipt.endedAt = new Date().toISOString();
  await writeFile(join(directory, "receipt.json"), JSON.stringify(receipt, null, 2));
  await host.close();
}
