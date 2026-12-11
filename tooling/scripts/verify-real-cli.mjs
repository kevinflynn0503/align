/** Opt-in real CLI acceptance. Uses only a fresh temporary repository and state directory. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { RealHost, projectStateDir } from "../../packages/real-host/dist/index.js";
import { providerForRuntime } from "../../packages/contracts/dist/index.js";

const { values } = parseArgs({
  options: {
    runtime: { type: "string" },
    model: { type: "string", default: "" },
    permission: { type: "string" },
    timeout: { type: "string", default: "120" },
    "approve-readme-read": { type: "boolean", default: false },
  },
});
if (!values.runtime || !values.permission)
  throw new Error("Pass --runtime and its advertised read-only --permission (for example plan).");
const timeoutMs = Number(values.timeout) * 1000;
assert(Number.isFinite(timeoutMs) && timeoutMs > 0 && timeoutMs <= 300_000);
const directory = await mkdtemp(join(tmpdir(), "align-real-cli-acceptance-"));
const repo = join(directory, "repo");
const stateDir = join(directory, "state");
const git = (...args) =>
  execFileSync(
    "git",
    ["-c", "user.name=Align Acceptance", "-c", "user.email=acceptance@localhost", ...args],
    {
      cwd: repo,
      encoding: "utf8",
    },
  ).trim();
await import("node:fs/promises").then(({ mkdir }) => mkdir(repo));
git("init", "-q", "-b", "main");
const marker = `ALIGN-READBACK-${randomUUID()}`;
const original = `# Isolated CLI acceptance\n\nVerification marker: ${marker}\n`;
await writeFile(join(repo, "README.md"), original);
git("add", "README.md");
git("commit", "-q", "-m", "test fixture");
// This process's Host only; no global environment or CLI configuration is written.
process.env.ALIGN_SUPERVISE = "0";
const host = new RealHost({ stateDir });
let run;
const receipt = {
  directory,
  repo,
  stateDir,
  runtime: values.runtime,
  model: values.model,
  permission: values.permission,
  startedAt: new Date().toISOString(),
  approvedReads: [],
};
console.log(`Acceptance artifacts: ${directory}`);
try {
  const runtime = (await host.probeRuntimes([values.runtime])).find((r) => r.id === values.runtime);
  assert(runtime, "Runtime was not discovered");
  receipt.probe = {
    id: runtime.id,
    status: runtime.status,
    binary: runtime.binary,
    version: runtime.version,
    permissionModes: runtime.permissionModes,
  };
  assert.equal(runtime.status, "ready", runtime.message);
  assert(
    runtime.permissionModes.some(
      (mode) => mode.id === values.permission && mode.semantic === "read-only",
    ),
    "The selected mode must advertise read-only semantics",
  );
  const project = await host.openProject(repo);
  const agent = await host.saveAgent({
    id: "acceptance-reader",
    name: "CLI 验收",
    runtime: values.runtime,
    provider: providerForRuntime(values.runtime),
    model: values.model,
    permission: values.permission,
    isolation: "worktree",
    instructions:
      "Read-only acceptance. Do not write files, use the network, delegate, or modify work records. Only inspect README.md and reply with its verification marker.",
  });
  const task = await host.createTask({
    title: "读取隔离验收文件",
    areaId: project.id,
    assignee: { kind: "agent", id: agent.id },
    goal: "Read README.md using your file tool. Reply with its complete verification marker. Do not guess; the marker is only in that file. Do not modify files or work records.",
    acceptance: "The reply contains the exact marker read from README.md. Files remain unchanged.",
  });
  git("add", ".work");
  git("commit", "-q", "-m", "acceptance work records");
  receipt.fixtureCommit = git("rev-parse", "HEAD");
  receipt.taskId = task.id;
  run = await host.dispatch(task.id, { kind: "agent", id: agent.id });
  receipt.runId = run.id;
  receipt.runtimeArtifacts = join(projectStateDir(stateDir, repo), "runs", run.id);
  const deadline = Date.now() + timeoutMs;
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
        /* A native shell/write request is not the fixture read. */
      }
      const input = request?._meta?.tool_params;
      const isFixtureRead =
        request?.serverName === "align" &&
        request?.mode === "form" &&
        request?._meta?.codex_approval_kind === "mcp_tool_call" &&
        request?.message?.includes('tool "file_read"') &&
        input?.path === "README.md" &&
        Object.keys(input).length === 1;
      if (!values["approve-readme-read"] || !isFixtureRead)
        throw new Error("The CLI requested permission outside the authorized README read.");
      await host.resolveInbox(permission.id, "allow");
      receipt.approvedReads.push({
        itemId: permission.id,
        path: "README.md",
        decision: "allow_once",
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const current = (await host.runs()).find((r) => r.id === run.id);
  receipt.run = current;
  const events = await host.taskTimeline(task.id);
  await writeFile(join(directory, "events.json"), JSON.stringify(events, null, 2));
  assert.equal(
    current?.outcome,
    "done",
    current?.summary ?? "CLI did not complete before the deadline",
  );
  assert.equal(await readFile(join(repo, "README.md"), "utf8"), original);
  assert(
    events.some(
      (event) => event.kind === "message" && event.role === "agent" && event.text.includes(marker),
    ) || current.summary?.includes(marker),
    "No actual reply returned the file marker",
  );
  const review = (await host.reviews()).find((r) => r.runId === run.id);
  assert(review, "No review receipt was produced");
  receipt.changedPaths = review.files.map((file) => file.path);
  assert.equal(review.files.length, 0, "A read-only turn changed repository files");
  receipt.passed = true;
  console.log(
    JSON.stringify({
      passed: true,
      runId: run.id,
      runtime: values.runtime,
      version: runtime.version,
      markerRead: true,
      changedFiles: 0,
    }),
  );
} catch (error) {
  receipt.passed = false;
  receipt.error = error instanceof Error ? error.message : String(error);
  console.error(receipt.error);
  process.exitCode = 1;
} finally {
  if (run && host.liveRuns().some((item) => item.id === run.id)) await host.stopRun(run.id);
  if (run) receipt.finalRun = (await host.runs()).find((item) => item.id === run.id);
  receipt.endedAt = new Date().toISOString();
  await writeFile(join(directory, "receipt.json"), JSON.stringify(receipt, null, 2));
  await host.close();
}
