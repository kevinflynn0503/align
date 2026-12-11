import { afterEach, beforeEach, expect, it } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { RunStore } from "../../work/run-store.js";
import { checkedReviewBinding, expectedReview, readMergedCandidate } from "./checked-candidate.js";
import { type Bench, makeBench, openHost, taskStatus, waitFor, git } from "./host.fixture.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});

it("retains the original patch and checks after rechecking, cleanup and Host restart", async () => {
  const host = await openHost(bench);
  const task = await host.createTask({ title: "保留未选版本的证据", areaId: "core" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  const project = await host.core.open(bench.repo);
  const before = (await host.reviews())[0]!;
  const reference = { runId: run.id, expectedBinding: checkedReviewBinding(before) };
  const evidence = await project.captureCandidateEvidence(reference);
  expect(evidence).toMatchObject({
    files: before.files,
    checks: before.checks,
    version: before.version,
  });
  await host.recheckReview(run.id, bench.repo);
  const after = (await host.reviews())[0]!;
  expect(checkedReviewBinding(after)).not.toBe(reference.expectedBinding);
  await expect(project.inspectCandidate(reference)).rejects.toThrow("CANDIDATE_CHANGED");
  expect(await project.readCandidateEvidence(reference.expectedBinding)).toEqual(evidence);
  await project.mergeCandidate({ runId: run.id, expectedBinding: checkedReviewBinding(after) });
  expect(await host.workspaces()).toHaveLength(0);
  await host.close();
  const reopened = await openHost(bench);
  const fresh = await reopened.core.open(bench.repo);
  expect(await fresh.readCandidateEvidence(reference.expectedBinding)).toEqual(evidence);
  expect(await fresh.readCandidateEvidence("a".repeat(64))).toBeNull();
  const path = join(
    new RunStore(bench.repo, bench.stateDir).dir,
    "candidate-evidence",
    `${reference.expectedBinding}.json`,
  );
  const changed = JSON.parse(await readFile(path, "utf8"));
  changed.files[0].patch = "tampered patch";
  await writeFile(path, JSON.stringify(changed));
  await expect(fresh.readCandidateEvidence(reference.expectedBinding)).rejects.toThrow(
    "INVALID_CANDIDATE_EVIDENCE",
  );
  await writeFile(path, JSON.stringify({ ...evidence, taskId: "another-work" }));
  await expect(fresh.readCandidateEvidence(reference.expectedBinding)).rejects.toThrow(
    "INVALID_CANDIDATE_EVIDENCE",
  );
});
afterEach(() => bench.dispose());

it("checks the selected review and verifies a real merge receipt after checkout cleanup", async () => {
  const host = await openHost(bench);
  const task = await host.createTask({ title: "选中这个候选", areaId: "core" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  const review = (await host.reviews())[0]!;
  const originalTarget = review.version!.targetCommit;
  const input = { runId: run.id, expectedVersion: review.version!, expectedChecks: review.checks };
  const reference = { runId: run.id, expectedBinding: checkedReviewBinding(review) };
  const store = new RunStore(bench.repo, bench.stateDir);
  const project = (await host.project())!;
  const deps = { store, project: () => project };
  const scopedHost = await host.core.open(bench.repo);
  store.reviews.set(run.id, review);
  expect(expectedReview(deps, input).decision).toBe("pending");
  expect(() =>
    expectedReview(deps, {
      ...input,
      expectedChecks: [{ command: "different", exitCode: 0, tail: "" }],
    }),
  ).toThrow("CANDIDATE_CHANGED");
  expect(await readMergedCandidate(deps, input)).toBeNull();
  const taskBefore = (await host.tasks()).find((value) => value.id === task.id)!;
  await scopedHost.inspectCandidate(reference);
  await expect(
    scopedHost.mergeCandidate({ ...reference, expectedBinding: "stale" }),
  ).rejects.toThrow("CANDIDATE_CHANGED");
  await scopedHost.mergeCandidate(reference);
  const merged = (await host.reviews())[0]!;
  store.reviews.set(run.id, merged);
  expect(await host.workspaces()).toHaveLength(0);
  expect((await host.tasks()).find((value) => value.id === task.id)).toEqual(taskBefore);
  expect((await scopedHost.mergeCandidate(input)).mergedCommit).toBe(merged.mergedCommit);
  expect((await readMergedCandidate(deps, input))?.mergedCommit).toBe(merged.mergedCommit);
  git(bench.repo, "update-ref", `refs/heads/${input.expectedVersion.targetBranch}`, originalTarget);
  await expect(readMergedCandidate(deps, input)).rejects.toThrow("MERGE_UNAVAILABLE");
  expect((await host.reviews())[0]?.decision).toBe("merged");
});
