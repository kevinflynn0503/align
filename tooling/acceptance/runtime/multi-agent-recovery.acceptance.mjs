import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { RealHost } from "../../../packages/real-host/dist/index.js";

export async function verifyRecoveryReceipt(path) {
  assert(path, "Pass --receipt with the retained real acceptance receipt");
  const receipt = JSON.parse(await readFile(path, "utf8"));
  assert.equal(receipt.passed, true);
  assert.equal(receipt.schema, "align/multi-agent-recovery-acceptance/v1");
  assert.equal(receipt.source.baseline, "17a861a647f0e03ea37a668b9b4ee128ed443f5c");
  assert.deepEqual(
    [receipt.runtime.status, receipt.runtime.version, receipt.model, receipt.effort],
    ["ready", "0.153.4", "gpt-5.6-sol", "high"],
  );
  const checkpoint = (name) => receipt.checkpoints.find((entry) => entry.name === name);
  const overlap = checkpoint("two native turns overlap");
  assert.equal(overlap.runs.length, 2);
  assert(overlap.runs.every((run) => run.outcome === "running"));
  assert.equal(new Set(overlap.runs.map((run) => run.id)).size, 2);
  assert.equal(new Set(overlap.runs.map((run) => run.agentId)).size, 2);
  assert.equal(new Set(overlap.runs.map((run) => run.workspaceId)).size, 2);
  const cancellation = checkpoint("cancel and queued follow-up are isolated");
  assert.deepEqual([cancellation.alpha.outcome, cancellation.beta.outcome], ["stopped", "done"]);
  assert.deepEqual(
    [cancellation.queuedHumanCount, cancellation.queuedAgentCount, cancellation.betaTurnCount],
    [1, 1, 2],
  );
  assert.equal(cancellation.workspaces.length, 2);
  assert.equal(new Set(cancellation.workspaces.map((workspace) => workspace.id)).size, 2);
  assert.equal(new Set(cancellation.workspaces.map((workspace) => workspace.path)).size, 2);
  assert.equal(new Set(cancellation.workspaces.map((workspace) => workspace.branch)).size, 2);
  assert(cancellation.workspaces.every((workspace) => workspace.dirty === false));
  assert.notEqual(cancellation.providerThreads.alpha, cancellation.providerThreads.beta);
  const restart = checkpoint("Host and CLI restart preserve isolated native threads");
  assert.deepEqual(restart.providerThreads, cancellation.providerThreads);
  assert.deepEqual([restart.alpha.outcome, restart.beta.outcome], ["done", "done"]);
  const relay = checkpoint("explicit result relay completed");
  assert.equal(relay.run.outcome, "done");
  assert.equal(receipt.providerCoverage.codex, "real");
  assert.match(receipt.providerCoverage.claude, /not run/);
  assert.match(receipt.providerCoverage.acp, /not run/);
  return { passed: true, receipt: path };
}

const git = (cwd, ...args) =>
  execFileSync(
    "git",
    ["-c", "user.name=Align Acceptance", "-c", "user.email=acceptance@localhost", ...args],
    { cwd, encoding: "utf8" },
  ).trim();

export async function verifyParallelConversations(config) {
  assert(config.binary, "Pass the verified installed Codex binary");
  assert(config.timeoutMs > 0 && config.timeoutMs <= 600_000);
  const directory = await mkdtemp(join(tmpdir(), "align-parallel-conversations-"));
  const repo = join(directory, "repo");
  const stateDir = join(directory, "state");
  await mkdir(repo);
  git(repo, "init", "-q", "-b", "main");
  await writeFile(join(repo, "README.md"), "# Parallel conversation acceptance\n");
  git(repo, "add", "README.md");
  git(repo, "commit", "-q", "-m", "fixture");
  process.env.ALIGN_SUPERVISE = "0";
  const host = new RealHost({ stateDir });
  const alpha = `CONVERSATION-ALPHA-${randomUUID()}`;
  const beta = `CONVERSATION-BETA-${randomUUID()}`;
  const receipt = {
    schema: "align/parallel-conversations-acceptance/v2",
    directory,
    source: { commit: git(process.cwd(), "rev-parse", "HEAD") },
    model: config.model,
    effort: config.effort,
    markers: { alpha, beta },
    checkpoints: [],
  };
  console.log(`Acceptance artifacts: ${directory}`);

  const wait = async (condition, label) => {
    const deadline = Date.now() + config.timeoutMs;
    while (Date.now() < deadline) {
      const value = await condition();
      if (value) return value;
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    }
    throw new Error(`Timed out: ${label}`);
  };
  const timeline = (id) => host.conversationTimeline(id, repo);
  const waitEvent = (conversationId, runId, predicate) =>
    wait(
      async () =>
        (await timeline(conversationId)).some((event) => event.runId === runId && predicate(event)),
      conversationId,
    );
  const waitRun = (id) =>
    wait(async () => {
      const run = (await host.runs()).find((candidate) => candidate.id === id);
      return run && !["running", "waiting_human"].includes(run.outcome) ? run : null;
    }, id);
  const runRoot = join(
    stateDir,
    "projects",
    createHash("sha1").update(resolve(repo)).digest("hex").slice(0, 12),
    "runs",
  );
  const thread = async (runId) => {
    const path = join(runRoot, runId, "stdout.log");
    const ids = new Set();
    for (const line of (await readFile(path, "utf8")).split("\n")) {
      try {
        const message = JSON.parse(line);
        const value = message?.params?.event?.nativeSessionId;
        if (typeof value === "string") ids.add(value);
      } catch {}
    }
    assert.equal(ids.size, 1);
    return [...ids][0];
  };
  const checkpoint = (name, value) => {
    receipt.checkpoints.push({ name, ...value });
  };

  try {
    await host.setRuntimeBinary("codex", config.binary);
    const runtime = (await host.probeRuntimes(["codex"]))[0];
    assert.equal(runtime.status, "ready");
    assert.equal(runtime.kind, "sidecar");
    assert.equal(runtime.component?.status, "ready");
    assert(runtime.models.includes(config.model));
    assert(runtime.efforts.includes(config.effort));
    receipt.runtime = runtime;
    await host.openProject(repo);
    await host.updateProject({ maxParallelRuns: 2, checks: [] });
    const saveAgent = (id, instructions) =>
      host.saveAgent({
        id,
        name: id,
        provider: "codex",
        runtime: "codex",
        model: config.model,
        effort: config.effort,
        permission: "read-only",
        isolation: "worktree",
        instructions,
      });
    const instructions =
      "Run /bin/sleep 120 only when asked. Otherwise do not call tools. Never write or delegate; answer exactly.";
    const aAgent = await saveAgent("alpha-conversation-agent", instructions);
    const bAgent = await saveAgent("beta-conversation-agent", instructions);
    const saveConversation = async (id, agentId, marker) => {
      await host.writeProjectContent(`.work/notes/${id}.md`, marker, repo, null);
      return host.saveConversation(
        {
          id,
          title: id,
          draft: "",
          agentId,
          workId: null,
          sources: [{ ref: { kind: "note", id } }],
        },
        null,
        repo,
      );
    };
    const aQuestion = await saveConversation("parallel-alpha", aAgent.id, alpha);
    const bQuestion = await saveConversation("parallel-beta", bAgent.id, beta);
    const send = (view, text) =>
      host.sendConversation(
        {
          id: view.conversation.id,
          expectedRevision: view.revision,
          requestId: randomUUID(),
          text,
        },
        repo,
      );
    const a = await send(aQuestion, `Run /bin/sleep 120, then reply exactly ${alpha}.`);
    await waitEvent(
      aQuestion.conversation.id,
      a.id,
      (event) => event.kind === "tool" && event.status === "running",
    );
    const b = await send(bQuestion, `Reply exactly ${beta}.`);
    await waitEvent(
      bQuestion.conversation.id,
      b.id,
      (event) => event.kind === "turn" && event.phase === "started",
    );
    const running = (await host.runs()).filter((run) => run.id === a.id || run.id === b.id);
    assert.equal(running.length, 2);
    assert(running.every((run) => run.outcome === "running"));
    checkpoint("both-native-turns", { runs: running });
    await host.stopRun(a.id);
    const [aStopped, bDone, aInput, bInput, aEvents, bEvents] = await Promise.all([
      waitRun(a.id),
      waitRun(b.id),
      host.conversationTurnInput(a.id, repo),
      host.conversationTurnInput(b.id, repo),
      timeline(aQuestion.conversation.id),
      timeline(bQuestion.conversation.id),
    ]);
    assert.deepEqual(
      [aStopped.outcome, bDone.outcome, aInput.sources[0]?.body, bInput.sources[0]?.body],
      ["stopped", "done", alpha, beta],
    );
    assert(bDone.summary?.includes(beta));
    assert(!JSON.stringify([aInput, aEvents]).includes(beta));
    assert(!JSON.stringify([bInput, bEvents]).includes(alpha));
    const [aThread, bThread] = await Promise.all([thread(a.id), thread(b.id)]);
    assert.notEqual(aThread, bThread);
    assert.deepEqual([a.workspaceId, b.workspaceId, await host.workspaces()], ["", "", []]);
    await writeFile(join(directory, "alpha-timeline.json"), JSON.stringify(aEvents, null, 2));
    await writeFile(join(directory, "beta-timeline.json"), JSON.stringify(bEvents, null, 2));
    checkpoint("cancel-complete-isolated", {
      runs: { alpha: aStopped, beta: bDone },
      inputs: { alpha: aInput, beta: bInput },
      providerThreads: { alpha: aThread, beta: bThread },
      workspaces: [],
    });
    receipt.passed = true;
  } catch (error) {
    receipt.passed = false;
    receipt.error = error instanceof Error ? error.stack : String(error);
    process.exitCode = 1;
  } finally {
    const live = host.liveRuns().map((run) => run.id);
    for (const id of live) await host.stopRun(id).catch(() => undefined);
    await host.close().catch(() => {
      receipt.passed = false;
    });
    const notifierLines = () =>
      execFileSync("/bin/ps", ["-Ao", "pid=,command="], { encoding: "utf8" })
        .split("\n")
        .filter(
          (line) => line.includes(directory) && line.includes("SkyComputerUseClient turn-ended"),
        );
    const pids = notifierLines().map((line) => Number(/^\s*(\d+)/.exec(line)?.[1]));
    for (const pid of pids) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // It exited after the process snapshot.
      }
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    const remaining = notifierLines().length;
    receipt.cleanup = { stoppedLiveRuns: live, stoppedNotifierProcesses: pids, remaining };
    receipt.passed = receipt.passed && remaining === 0;
    if (!receipt.passed) process.exitCode = 1;
    await writeFile(join(directory, "receipt.json"), JSON.stringify(receipt, null, 2));
  }
  return receipt;
}
