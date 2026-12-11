/** Opt-in real CLI delivery in a disposable repository. Never operates on the user's checkout. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { RealHost } from "../../packages/real-host/dist/index.js";

const { values } = parseArgs({
  options: {
    binary: { type: "string" },
    model: { type: "string", default: "" },
    effort: { type: "string", default: "" },
  },
});
assert(values.binary, "Pass the verified installed Codex binary");
const directory = await mkdtemp(join(tmpdir(), "align-git-delivery-")),
  repo = join(directory, "repo"),
  stateDir = join(directory, "state");
await mkdir(repo);
const git = (...args) =>
  execFileSync(
    "git",
    ["-c", "user.name=Align Acceptance", "-c", "user.email=acceptance@localhost", ...args],
    { cwd: repo, encoding: "utf8" },
  ).trim();
git("init", "-qb", "main");
const original = "# Delivery acceptance\n",
  marker = `DELIVERED-${randomUUID()}`;
await writeFile(join(repo, "README.md"), original);
await writeFile(
  join(repo, "check.mjs"),
  `import assert from 'node:assert/strict';\nimport {readFileSync} from 'node:fs';\nconst text=readFileSync('README.md','utf8');\nassert(text.startsWith(${JSON.stringify(original)}));\nassert(text.includes(${JSON.stringify(marker)}));\nconsole.log('actual file content verified');\n`,
);
git("add", ".");
git("commit", "-qm", "fixture");
process.env.ALIGN_SUPERVISE = "0";
const host = new RealHost({ stateDir });
const receipt = {
  directory,
  repo,
  stateDir,
  binary: values.binary,
  model: values.model,
  effort: values.effort,
  startedAt: new Date().toISOString(),
};
let run;
console.log(`Git delivery artifacts: ${directory}`);
try {
  await host.setRuntimeBinary("codex", values.binary);
  const runtime = (await host.probeRuntimes(["codex"]))[0];
  assert.equal(runtime.status, "ready");
  receipt.version = runtime.version;
  const project = await host.openProject(repo);
  await host.updateProject({
    checks: ["node check.mjs"],
    baseBranch: "main",
    mergeStrategy: "merge",
  });
  const agent = await host.saveAgent({
    id: "delivery-worker",
    name: "Codex delivery acceptance",
    runtime: "codex",
    provider: "codex",
    model: values.model,
    effort: values.effort,
    permission: "workspace-write",
    isolation: "worktree",
    instructions:
      "Only edit README.md in the execution worktree. Preserve its original contents and append the requested marker. Do not edit check.mjs, project records, or any other file. Do not delegate or use network access. Use your native file editing tools; the Host will perform the final checks and commit.",
  });
  const task = await host.createTask({
    title: "Append delivery marker",
    areaId: project.id,
    assignee: { kind: "agent", id: agent.id },
    goal: `Append a new line containing exactly ${marker} to README.md. Preserve all existing content. Only README.md may change.`,
    acceptance:
      "The Host's node check.mjs command passes and only README.md is in the candidate diff.",
  });
  git("add", ".work");
  git("commit", "-qm", "work records");
  receipt.beforeCommit = git("rev-parse", "HEAD");
  const workBefore = await readFile(join(repo, ".work/nodes.yaml"), "utf8");
  run = await host.dispatch(task.id, { kind: "agent", id: agent.id });
  receipt.runId = run.id;
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const current = (await host.runs()).find((r) => r.id === run.id);
    if (current && !["running", "waiting_human"].includes(current.outcome)) break;
    const permission = (await host.inbox()).find(
      (item) => item.runId === run.id && item.kind === "permission",
    );
    if (permission) {
      let request;
      try {
        request = JSON.parse(permission.body);
      } catch {
        /* Other approvals are not pre-authorized by this fixture. */
      }
      const input = request?._meta?.tool_params;
      const isRead =
        request?.serverName === "align" &&
        request?._meta?.codex_approval_kind === "mcp_tool_call" &&
        request.message?.includes('tool "file_read"') &&
        ["README.md", "check.mjs"].includes(input?.path) &&
        Object.keys(input).length === 1;
      if (!isRead) throw new Error(`Unapproved operation: ${permission.title}\n${permission.body}`);
      await host.resolveInbox(permission.id, "allow");
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  receipt.run = (await host.runs()).find((r) => r.id === run.id);
  assert.equal(receipt.run.outcome, "done", receipt.run.summary);
  const review = (await host.reviews()).find((r) => r.runId === run.id);
  assert(review?.version, "No verified candidate version");
  assert(review.checks.length && review.checks.every((check) => check.exitCode === 0));
  assert.deepEqual(
    review.files.map((file) => file.path),
    ["README.md"],
  );
  assert.equal(await readFile(join(repo, "README.md"), "utf8"), original);
  const beforeAccept = await readFile(join(repo, ".work/nodes.yaml"), "utf8");
  assert.notEqual(beforeAccept, workBefore, "Run status did not reach the canonical work record");
  receipt.review = review;
  const merged = await host.merge(run.id, repo);
  receipt.merged = merged;
  assert.equal(merged.mergedCommit, git("rev-parse", "HEAD"));
  assert.equal(git("rev-parse", "HEAD^{tree}"), review.version.candidateTree);
  assert((await readFile(join(repo, "README.md"), "utf8")).includes(marker));
  assert.equal((await host.tasks()).find((t) => t.id === task.id).status, "done");
  assert.equal(
    git("show", "HEAD:.work/nodes.yaml"),
    git("show", `${receipt.beforeCommit}:.work/nodes.yaml`),
    "Candidate merged an old work-state copy",
  );
  assert.deepEqual(await host.workspaces(), []);
  receipt.passed = true;
  console.log(JSON.stringify({ passed: true, receipt: join(directory, "receipt.json") }));
} catch (error) {
  receipt.passed = false;
  receipt.error = error instanceof Error ? error.message : String(error);
  console.error(receipt.error);
  process.exitCode = 1;
} finally {
  for (const live of host.liveRuns()) await host.stopRun(live.id);
  receipt.endedAt = new Date().toISOString();
  await writeFile(join(directory, "receipt.json"), JSON.stringify(receipt, null, 2));
  if (run)
    await writeFile(
      join(directory, "events.json"),
      JSON.stringify(await host.taskTimeline(run.taskId), null, 2),
    );
  await host.close();
}
