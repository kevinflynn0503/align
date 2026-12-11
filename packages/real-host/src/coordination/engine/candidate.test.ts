import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type Bench, makeBench, openHost, waitFor } from "./host.fixture.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

it("rejects changed candidates and targets, then verifies their combined tree before merging", async () => {
  const host = await openHost(bench);
  await host.updateProject({ checks: [] });
  const task = await host.createTask({
    title: "Bind the candidate",
    areaId: "core",
    assignee: { kind: "agent", id: "ada" },
  });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await host.runs()).find((r) => r.id === run.id)?.outcome === "done");
  const workspace = (await host.workspaces()).find((ws) => ws.id === run.workspaceId)!;
  const first = (await host.reviews()).find((r) => r.runId === run.id)!;
  expect(first.version?.candidateCommit).toBe(git(workspace.path, "rev-parse", "HEAD"));
  await writeFile(join(workspace.path, "human-fix.txt"), "amended candidate");
  await expect(host.merge(run.id)).rejects.toThrow("重新检查");
  const amended = await host.recheckReview(run.id, bench.repo);
  expect(amended.version?.candidateCommit).not.toBe(first.version?.candidateCommit);
  await writeFile(join(bench.repo, "upstream.txt"), "target update");
  git(bench.repo, "add", "upstream.txt");
  git(bench.repo, "commit", "-qm", "target update");
  await expect(host.merge(run.id)).rejects.toThrow("重新检查");
  const checked = await host.recheckReview(run.id, bench.repo);
  expect(checked.version?.targetCommit).toBe(git(bench.repo, "rev-parse", "HEAD"));
  expect(await readFile(join(workspace.path, "upstream.txt"), "utf8")).toBe("target update");
  expect(checked.files.some((f) => f.path === "human-fix.txt")).toBe(true);
  expect(checked.files.some((f) => f.path === "upstream.txt")).toBe(false);
  await host.close();
  const reopened = await openHost(bench);
  expect((await reopened.reviews()).find((r) => r.runId === run.id)?.version).toEqual(
    checked.version,
  );
  const merged = await reopened.merge(run.id, bench.repo);
  expect(merged.mergedCommit).toBe(git(bench.repo, "rev-parse", "HEAD"));
  expect(git(bench.repo, "rev-parse", "HEAD^{tree}")).toBe(checked.version?.candidateTree);
  expect(await readFile(join(bench.repo, "human-fix.txt"), "utf8")).toBe("amended candidate");
});

it("starts from the user's checkout, records its local edits and catches checks that change their input", async () => {
  const host = await openHost(bench);
  git(bench.repo, "checkout", "-qb", "feature");
  await writeFile(join(bench.repo, "feature-only.txt"), "committed on feature");
  git(bench.repo, "add", "feature-only.txt");
  git(bench.repo, "commit", "-qm", "feature");
  const feature = git(bench.repo, "rev-parse", "HEAD");
  await writeFile(join(bench.repo, "local-only.txt"), "uncommitted local work");
  await host.updateProject({
    baseBranch: "main",
    checks: ["node -e \"require('node:fs').writeFileSync('derived.txt', 'generated')\""],
  });
  const task = await host.createTask({
    title: "Check source identity",
    areaId: "core",
    assignee: { kind: "agent", id: "ada" },
  });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await host.runs()).find((r) => r.id === run.id)?.outcome === "done");
  const workspace = (await host.workspaces()).find((ws) => ws.id === run.workspaceId)!;
  // Multica's daemon forks the work from what the user has checked out.
  expect(workspace.baseCommit).toBe(feature);
  expect(workspace.origin).toMatchObject({
    ref: "feature",
    included: true,
    uncommittedPaths: ["local-only.txt"],
  });
  expect(await readFile(join(workspace.path, "feature-only.txt"), "utf8")).toBe(
    "committed on feature",
  );
  const review = (await host.reviews()).find((r) => r.runId === run.id)!;
  expect(review.version).toBeUndefined();
  expect(review.checks.some((check) => check.exitCode !== 0)).toBe(true);
  await expect(host.merge(run.id)).rejects.toThrow();
  const checked = await host.recheckReview(run.id, bench.repo);
  expect(checked.checks.every((check) => check.exitCode === 0)).toBe(true);
  await expect(host.merge(run.id)).rejects.toThrow("目标分支 main");
  expect(git(bench.repo, "branch", "--show-current")).toBe("feature");
  expect(await readFile(join(bench.repo, "local-only.txt"), "utf8")).toBe("uncommitted local work");
});

it("reserves the worktree during rechecks and cancels the check process when the Host closes", async () => {
  const host = await openHost(bench);
  const hold = join(bench.dir, "hold-check"),
    pulse = join(bench.dir, "check-started");
  const command = `node -e "const fs=require('node:fs'); if(fs.existsSync('${hold}')){fs.writeFileSync('${pulse}',String(process.pid));setInterval(()=>{},1000)}"`;
  await host.updateProject({ checks: [command] });
  const task = await host.createTask({
    title: "Check lease",
    areaId: "core",
    assignee: { kind: "agent", id: "ada" },
  });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await host.runs()).find((r) => r.id === run.id)?.outcome === "done");
  const original = (await host.reviews()).find((r) => r.runId === run.id)!;
  await writeFile(hold, "hold");
  const checking = host.recheckReview(run.id, bench.repo);
  const rejected = expect(checking).rejects.toThrow("检查已停止");
  await waitFor(async () => Boolean(await readFile(pulse, "utf8").catch(() => "")));
  const pid = Number(await readFile(pulse, "utf8"));
  await expect(host.merge(run.id)).rejects.toThrow("工作区");
  await expect(host.dispatch(task.id)).rejects.toThrow("工作区");
  await host.close();
  await rejected;
  expect(() => process.kill(pid, 0)).toThrow();
  const reopened = await openHost(bench);
  expect((await reopened.reviews()).find((r) => r.runId === run.id)?.version).toEqual(
    original.version,
  );
});

it("never merges a worktree's own copy of a person's canvas back over the project", async () => {
  // `.work/canvas` is written only by a person through the Host. A Run that
  // edits its checkout's copy must not carry it into the candidate: either the
  // gate refuses it or the file is left out, and the project's canvas is kept.
  const host = await openHost(bench);
  await host.updateProject({ checks: [] });
  const task = await host.createTask({
    title: "Leave the canvas",
    areaId: "core",
    assignee: { kind: "agent", id: "ada" },
  });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await host.runs()).find((r) => r.id === run.id)?.outcome === "done");
  const workspace = (await host.workspaces()).find((ws) => ws.id === run.workspaceId)!;
  const { mkdir } = await import("node:fs/promises");
  await mkdir(join(workspace.path, ".work", "canvas"), { recursive: true });
  await writeFile(
    join(workspace.path, ".work", "canvas", "sketch.excalidraw.json"),
    '{"agent":1}\n',
  );
  await writeFile(join(workspace.path, "real-change.txt"), "the Run's actual work");
  const checked = await host.recheckReview(run.id, bench.repo).catch((error: Error) => error);
  if (!(checked instanceof Error)) {
    expect(checked.files.some((f) => f.path.startsWith(".work/canvas/"))).toBe(false);
    await host.merge(run.id, bench.repo);
    expect(await readFile(join(bench.repo, "real-change.txt"), "utf8")).toBe(
      "the Run's actual work",
    );
  }
  await expect(
    readFile(join(bench.repo, ".work", "canvas", "sketch.excalidraw.json"), "utf8"),
  ).rejects.toThrow();
  await host.close();
});
