import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ada, git, makeBench, openHost, waitFor, type Bench } from "./host.fixture.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench({ "NOTES.md": "plan\n" });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await bench.dispose();
});

/** A controlled external process: it records the prompt it was given and submits the candidates in order. */
function reply(...candidates: unknown[]) {
  const response = join(bench.dir, "planning-response.json");
  writeFileSync(response, JSON.stringify(candidates));
  writeFileSync(
    join(bench.dir, "bin", "codex"),
    `#!/usr/bin/env node
// ALIGN_FAKE: a fixture the fake Multica daemon may run
const fs = require("node:fs");
if (process.argv.includes("--version")) { console.log("codex-cli 0.153.4"); process.exit(0); }
fs.appendFileSync(${JSON.stringify(join(bench.dir, "prompts.txt"))}, fs.readFileSync(0, "utf8") + "\\n=====\\n");
const send = value => console.log(JSON.stringify(value));
(async () => {
  send({ type: "thread.started", thread_id: "controlled-planning-session" });
  for (const entry of JSON.parse(fs.readFileSync(${JSON.stringify(response)}, "utf8"))) {
    const name = entry.__command ?? "plan.propose";
    const args = entry.__command ? entry.args : entry;
    const res = await fetch(process.env.ALIGN_BRIDGE_URL + "/command", {
      method: "POST",
      headers: { "content-type": "application/json", "x-align-token": process.env.ALIGN_TOKEN },
      body: JSON.stringify({ name, args }),
    });
    const body = await res.json();
    fs.appendFileSync(${JSON.stringify(join(bench.dir, "answers.txt"))}, JSON.stringify(body) + "\\n");
    if (body.result && name === "plan.propose") break;
  }
  send({ type: "item.completed", item: { type: "agent_message", text: "Proposed." } });
  send({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
})();
`,
    { mode: 0o755 },
  );
}

const prompts = () => readFileSync(join(bench.dir, "prompts.txt"), "utf8");
const answers = () => readFileSync(join(bench.dir, "answers.txt"), "utf8");

const task = (id: string, areaId: string, more: Record<string, unknown> = {}) => ({
  id,
  title: `Do ${id}`,
  areaId,
  acceptance: `The command for ${id} exits 0 and its output is recorded`,
  ...more,
});
const area = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  title: id,
  summary: `Covers ${id} only`,
  paths: [`src/${id}`],
  ...more,
});

async function plan(options?: Parameters<Awaited<ReturnType<typeof openHost>>["proposeTree"]>[2]) {
  const host = await openHost(bench, [{ ...ada, role: "coordinator" }]);
  await host.updateProject({ coordinatorId: "ada", language: "en" });
  return { host, start: (brief = "Plan it") => host.proposeTree("ada", brief, options) };
}
const proposalOf = async (host: Awaited<ReturnType<typeof openHost>>) => {
  await waitFor(async () => (await host.inbox()).some((item) => item.kind === "proposal")).catch(
    (error: Error) => {
      throw new Error(`${error.message}: ${readFileSync(join(bench.dir, "answers.txt"), "utf8")}`);
    },
  );
  const item = (await host.inbox()).find((i) => i.kind === "proposal")!;
  if (item.kind !== "proposal") throw new Error("no proposal");
  return item;
};

test("a rich proposal is written whole: owners, isolation, prerequisites, assignee and source", async () => {
  reply({
    areas: [
      area("camera", { owner: "ada", worktreeIsolation: true }),
      area("docs", { paths: ["docs"], worktreeIsolation: false }),
    ],
    tasks: [
      task("preview", "camera", { goal: "Show the live preview", assignee: "ada" }),
      task("capture", "camera", {
        dependsOn: ["preview"],
        source: { kind: "doc", ref: "NOTES.md:1" },
      }),
      task("decide", "docs", { dependsOn: ["existing"] }),
    ],
    summary: "Two channels",
  });
  const { host, start } = await plan();
  const existing = await host.createTask({ title: "Existing", areaId: "core" });
  // The proposal names the existing task by its real id.
  reply(
    ...JSON.parse(readFileSync(join(bench.dir, "planning-response.json"), "utf8")).map(
      (c: { tasks: { dependsOn?: string[] }[] }) => ({
        ...c,
        tasks: c.tasks.map((t) => ({
          ...t,
          ...(t.dependsOn?.[0] === "existing" ? { dependsOn: [existing.id] } : {}),
        })),
      }),
    ),
  );
  await start();
  const item = await proposalOf(host);
  await host.acceptProposal(item.id, item.proposal);

  const areas = await host.areas();
  expect(areas.find((a) => a.id === "camera")).toMatchObject({
    owner: { kind: "agent", id: "ada" },
    summary: "Covers camera only",
    paths: ["src/camera"],
    policy: { worktreeIsolation: true },
  });
  expect(areas.find((a) => a.id === "docs")?.policy?.worktreeIsolation).toBe(false);
  const tasks = await host.tasks();
  const preview = tasks.find((t) => t.title === "Do preview")!;
  const capture = tasks.find((t) => t.title === "Do capture")!;
  const decide = tasks.find((t) => t.title === "Do decide")!;
  expect(preview.assignee).toEqual({ kind: "agent", id: "ada" });
  expect(preview.goal).toContain("Show the live preview");
  expect(capture.dependsOn).toEqual([preview.id]);
  expect(capture.goal).toContain("NOTES.md:1");
  expect(decide.dependsOn).toEqual([existing.id]);
});

test("a proposal that does not hold together is sent back with every problem, and a corrected one is taken", async () => {
  reply(
    {
      areas: [area("a"), area("b", { owner: "ghost" })],
      tasks: [
        task("one", "a", { dependsOn: ["two"] }),
        task("two", "a", { dependsOn: ["one"] }),
        task("three", "nowhere"),
      ],
    },
    { areas: [area("a")], tasks: [task("one", "a")] },
  );
  const { host, start } = await plan();
  await start();
  const item = await proposalOf(host);
  expect(item.proposal.areas.map((a) => a.id)).toEqual(["a"]);
  const refusal = JSON.parse(answers().split("\n")[0]!).error.message as string;
  for (const mention of ["ghost", "cycle", "nowhere"]) expect(refusal).toContain(mention);
});

test("counts, chain depth, overlapping paths and bare acceptance are the agent's call, not the Host's", async () => {
  const tasks = Array.from({ length: 50 }, (_, n) =>
    task(`t${n}`, "a", { acceptance: "done", ...(n ? { dependsOn: [`t${n - 1}`] } : {}) }),
  );
  reply({ areas: [area("a", { paths: ["src"] }), area("b", { paths: ["src/x"] })], tasks });
  const { host, start } = await plan();
  await host.updateProject({ planning: { tasks: { maxTotal: 2 } } });
  await start();
  const item = await proposalOf(host);
  expect(item.proposal.tasks).toHaveLength(50);
  expect(item.proposal.areas.map((a) => a.id)).toEqual(["a", "b"]);
});

test("a worker agent's chat run can create a channel and propose a plan, like any run", async () => {
  reply(
    { __command: "area.create", args: { id: "scratch", title: "Scratch" } },
    { areas: [], tasks: [task("one", "core")], summary: "From a worker" },
  );
  const host = await openHost(bench, [
    { ...ada, role: "coordinator" },
    { ...ada, id: "bob", name: "Bob" },
  ]);
  await host.updateProject({ coordinatorId: "ada", language: "en" });
  await host.say({ agentId: "bob" }, "Set this up");
  const item = await proposalOf(host);
  expect(item.agentId).toBe("bob");
  expect((await host.areas()).some((a) => a.id === "scratch")).toBe(true);
});

test("accepting dispatches only the tasks that can start now when auto-dispatch is on", async () => {
  reply({
    areas: [area("a")],
    tasks: [
      task("first", "a", { assignee: "ada" }),
      task("second", "a", { assignee: "ada", dependsOn: ["first"] }),
    ],
  });
  const { host, start } = await plan();
  await host.updateProject({ planning: { autoDispatch: true } });
  await start();
  const item = await proposalOf(host);
  await host.acceptProposal(item.id, item.proposal);
  const tasks = await host.tasks();
  const started = (await host.runs()).filter((run) => run.taskId).map((run) => run.taskId);
  expect(started).toEqual([tasks.find((t) => t.title === "Do first")!.id]);
});

// ── inheritance ────────────────────────────────────────────────────────────

const SECRET = "sk-live-0123456789abcdefghijkl";
const jsonl = (path: string, lines: unknown[]) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
};
function seedHistory() {
  const home = process.env.HOME!;
  // A developer's own CLI may point elsewhere; the digest must read the fixture, not their history.
  vi.stubEnv("CLAUDE_CONFIG_DIR", join(home, ".claude"));
  writeFileSync(join(bench.repo, "engine.ts"), "// TODO: handle the dropped frame case\n");
  git(bench.repo, "add", ".");
  git(bench.repo, "commit", "-q", "-m", "wip: preview pipeline");
  git(bench.repo, "branch", "feature/preview-buffer", "HEAD");
  git(bench.repo, "checkout", "-q", "feature/preview-buffer");
  writeFileSync(join(bench.repo, "buffer.ts"), "export {};\n");
  git(bench.repo, "add", ".");
  git(bench.repo, "commit", "-q", "-m", "buffer skeleton");
  git(bench.repo, "checkout", "-q", "main");
  const encoded = bench.repo.replace(/[^a-zA-Z0-9]/g, "-");
  jsonl(join(home, ".claude", "projects", encoded, "s1.jsonl"), [
    { type: "custom-title", customTitle: "Migrate the shutter pipeline", sessionId: "s1" },
    {
      type: "user",
      cwd: bench.repo,
      timestamp: "2026-12-01T00:00:00Z",
      message: { role: "user", content: `Migrate the shutter pipeline, key ${SECRET}` },
    },
    {
      type: "user",
      cwd: bench.repo,
      timestamp: "2026-12-02T00:00:00Z",
      message: { role: "user", content: "still failing on iPhone 12, can you retry?" },
    },
  ]);
  const codex = (name: string, cwd: string, ask: string) =>
    jsonl(join(home, ".codex", "sessions", "2026", "12", "03", `rollout-${name}.jsonl`), [
      { type: "session_meta", payload: { id: name, cwd, timestamp: "2026-12-03T00:00:00Z" } },
      {
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: ask }] },
      },
    ]);
  codex("ours", bench.repo, "Add a low-light mode to the camera");
  codex("other", "/somewhere/else", "Unrelated billing refactor");
  return home;
}
const listing = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? listing(join(dir, e.name))
      : [`${join(dir, e.name)}:${statSync(join(dir, e.name)).size}`],
  );

test("a planning turn is given a digest of this repository's history and nothing else, and reads it without writing", async () => {
  const home = seedHistory();
  const before = [...listing(join(home, ".claude")), ...listing(join(home, ".codex"))];
  reply({ areas: [area("a")], tasks: [task("one", "a")] });
  const { host, start } = await plan();
  await start();
  await proposalOf(host);
  const prompt = prompts();
  for (const lead of [
    "Migrate the shutter pipeline",
    "still failing on iPhone 12",
    "low-light mode",
    "handle the dropped frame case",
    "feature/preview-buffer",
    "wip: preview pipeline",
  ])
    expect(prompt, lead).toContain(lead);
  expect(prompt).not.toContain(SECRET);
  expect(prompt).not.toContain("Unrelated billing refactor");
  expect([...listing(join(home, ".claude")), ...listing(join(home, ".codex"))]).toEqual(before);
});

test("only the sources a person ticked are collected", async () => {
  seedHistory();
  reply({ areas: [area("a")], tasks: [task("one", "a")] });
  const { host, start } = await plan({ inherit: ["git"] });
  await start();
  await proposalOf(host);
  expect(prompts()).toContain("feature/preview-buffer");
  expect(prompts()).not.toContain("Migrate the shutter pipeline");
  expect(prompts()).not.toContain("handle the dropped frame case");
});

test("the planning block is kept in project.yaml, merged one change at a time, and refuses what it cannot hold", async () => {
  const { host } = await plan();
  await host.updateProject({ planning: { areas: { max: 4 } } });
  await host.updateProject({ planning: { inherit: { sources: ["git", "docs"] } } });
  await expect(
    host.updateProject({ planning: { inherit: { sources: ["twitter"] } } } as never),
  ).rejects.toThrow();
  expect((await host.project())?.planning).toEqual({
    areas: { max: 4 },
    inherit: { sources: ["git", "docs"] },
  });
  expect(readFileSync(join(bench.repo, ".work", "project.yaml"), "utf8")).toContain("planning:");
});

test("the coordinator can propose structure from its conversation; the person still decides", async () => {
  reply({
    areas: [area("camera"), area("docs", { paths: ["docs"] })],
    tasks: [task("preview", "camera"), task("readme", "docs")],
    summary: "Re-planned around the camera pipeline",
  });
  const { host } = await plan();
  await host.say({ agentId: "ada" }, "Re-plan this project");
  const item = await proposalOf(host);
  expect(item.proposal.tasks.map((t) => t.title)).toEqual(["Do preview", "Do readme"]);
  // Nothing is written until the person accepts it.
  expect((await host.areas()).some((a) => a.id === "camera")).toBe(false);
});
