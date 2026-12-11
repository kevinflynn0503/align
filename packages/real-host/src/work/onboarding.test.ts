import { build } from "esbuild";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import {
  onboardingExecutionVerified,
  type OnboardingRunEvidence,
  type OnboardingAcceptanceInput,
  type Run,
} from "@align/contracts";
import { OnboardingCore, type OnboardingDeps } from "./onboarding.js";

const NOW = "2026-10-10T12:00:00.000Z";
const directories: string[] = [];
const childPreparations = new Map<string, Promise<void>>();
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "align-onboarding-core-"));
  directories.push(directory);
  const repoRoot = join(directory, "repo"),
    stateDir = join(directory, "state");
  const run = (runId: string): Run => ({
    id: runId,
    agentId: "selected",
    taskId: "",
    workspaceId: "",
    model: "fake",
    effort: "",
    outcome: "running",
    startedAt: NOW,
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: "",
  });
  const readEvidence: OnboardingDeps["readEvidence"] = async (runId) => {
    try {
      return JSON.parse(
        await readFile(join(stateDir, `engine-${runId}.json`), "utf8"),
      ) as OnboardingRunEvidence;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return { source: "native-cli", run: null, native: null, response: null, proposalDraft: null };
    }
  };
  const deps: OnboardingDeps = {
    repoRoot,
    stateDir,
    now: () => NOW,
    readAgent: async (id) => ({
      id,
      role: "coordinator",
      archived: false,
      model: "fake",
    }),
    readEvidence,
    beginRun: async ({ runId }) => {
      const value = run(runId);
      await writeFile(
        join(stateDir, `engine-${runId}.json`),
        JSON.stringify({
          source: "native-cli",
          run: value,
          native: null,
          response: null,
          proposalDraft: null,
        }),
      );
      return value;
    },
  };
  const evidence = async (runId: string, over: Partial<OnboardingRunEvidence>) => {
    const before = await readEvidence(runId);
    await writeFile(join(stateDir, `engine-${runId}.json`), JSON.stringify({ ...before, ...over }));
  };
  return { directory, repoRoot, stateDir, run, deps, evidence, core: new OnboardingCore(deps) };
}
async function child(f: Awaited<ReturnType<typeof fixture>>, mode = "normal") {
  const core = join(f.directory, "child-core.mjs"),
    script = join(f.directory, "child.mjs");
  const prepared =
    childPreparations.get(f.directory) ??
    (async () => {
      await build({
        alias: {
          "@align/contracts": new URL("../../../contracts/dist/onboarding.js", import.meta.url)
            .pathname,
        },
        entryPoints: [new URL("./onboarding.ts", import.meta.url).pathname],
        bundle: true,
        write: true,
        outfile: core,
        platform: "node",
        format: "esm",
      });
      await writeFile(
        script,
        `import {OnboardingCore} from './child-core.mjs';
import {readFile,writeFile,appendFile} from 'node:fs/promises';import {join} from 'node:path';
const [stateDir,repoRoot,mode]=process.argv.slice(2),at=${JSON.stringify(NOW)};
const evidence=async id=>{try{return JSON.parse(await readFile(join(stateDir,'engine-'+id+'.json'),'utf8'))}catch{return {source:'native-cli',run:null,native:null,response:null,proposalDraft:null}}};
const core=new OnboardingCore({repoRoot,stateDir,now:()=>at,readEvidence:evidence,readAgent:async id=>{if(mode==='before-allocation')process.exit(70);return {id,role:'coordinator',archived:false,model:'fake',permission:'read-only'}},beginRun:async ({runId})=>{if(mode==='after-allocation')process.exit(71);const run={id:runId,agentId:'selected',taskId:'',workspaceId:'',model:'fake',effort:'',outcome:'running',startedAt:at,endedAt:null,summary:null,changedFiles:0,lastActivity:''};await appendFile(join(stateDir,'starts'),runId+'\\n');await writeFile(join(stateDir,'engine-'+runId+'.json'),JSON.stringify({source:'native-cli',run,native:null,response:null,proposalDraft:null}));if(mode==='after-engine')process.exit(72);return run;}});
console.log(JSON.stringify(await core.bootstrap({requestId:'same',agentId:'selected',brief:'inspect',expectedRevision:null})));`,
      );
    })();
  childPreparations.set(f.directory, prepared);
  await prepared;
  return new Promise<string>((resolve, reject) =>
    execFile(
      process.execPath,
      [script, f.stateDir, f.repoRoot, mode],
      { timeout: 10_000 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    ),
  );
}

test("drafts survive reopen, stay project scoped and use original-byte CAS without lost edits", async () => {
  const a = await fixture(),
    b = await fixture();
  expect(await a.core.read()).toEqual({ state: null, revision: null });
  await expect(access(a.stateDir)).rejects.toThrow();
  const first = await a.core.save({
    expectedRevision: null,
    draft: { goal: "A", briefText: "draft" },
  });
  await b.core.save({ expectedRevision: null, draft: { goal: "B" } });
  const reopened = new OnboardingCore(a.deps);
  expect(await reopened.read()).toEqual(first);
  const changed = await reopened.save({
    expectedRevision: first.revision,
    draft: { focus: "keep" },
  });
  await expect(
    a.core.save({ expectedRevision: first.revision, draft: { goal: "overwrite" } }),
  ).rejects.toThrow();
  expect((await a.core.read()).state?.draft).toMatchObject({
    goal: "A",
    focus: "keep",
    briefText: "draft",
  });
  expect((await b.core.read()).state?.draft.goal).toBe("B");
  const original = await readFile(join(a.stateDir, "onboarding.json"), "utf8");
  const external = { ...changed.state!, draft: { ...changed.state!.draft, briefText: "external" } };
  const writer = new OnboardingCore({
    ...a.deps,
    selectCoordinator: async () => {
      await writeFile(join(a.stateDir, "onboarding.json"), JSON.stringify(external));
    },
  });
  await expect(
    writer.save({ expectedRevision: changed.revision, draft: { coordinatorAgentId: "selected" } }),
  ).rejects.toThrow();
  expect(await readFile(join(a.stateDir, "onboarding.json"), "utf8")).not.toBe(original);
  expect((await a.core.read()).state?.draft.briefText).toBe("external");
});

test("legacy import is root matched, missing-target only, and never implies execution success", async () => {
  const f = await fixture(),
    legacy = {
      intro: false,
      goal: "goal",
      focus: null,
      template: "research",
      skipped: true,
      briefText: "legacy",
    };
  await expect(f.core.importLegacy({ sourceRepoRoot: "/other", legacy })).rejects.toThrow();
  expect((await f.core.read()).state).toBeNull();
  const imported = await f.core.importLegacy({ sourceRepoRoot: f.repoRoot, legacy });
  expect(imported.imported).toBe(true);
  expect(imported.view.state).toMatchObject({
    draft: { step: "runtime", runtimeSkipped: true, briefText: "legacy" },
    flow: { configurationCompleted: false },
    firstExecution: null,
  });
  const again = await f.core.importLegacy({
    sourceRepoRoot: f.repoRoot,
    legacy: { ...legacy, briefText: "overwrite" },
  });
  expect(again.imported).toBe(false);
  expect(again.view).toEqual(imported.view);
  const done = await f.core.save({
    expectedRevision: again.view.revision,
    flow: { dismissed: true, skipped: true, configurationCompleted: true },
  });
  expect(done.state?.firstExecution).toBeNull();
  expect(done.state?.requests).toEqual([]);
});

test("same request converges across instances and option order, while explicit retry preserves old receipts", async () => {
  const f = await fixture();
  let starts = 0;
  const deps = {
    ...f.deps,
    beginRun: async (input: Parameters<OnboardingDeps["beginRun"]>[0]) => {
      starts++;
      return f.deps.beginRun(input);
    },
  };
  const input = {
    requestId: "same",
    agentId: "selected",
    brief: "inspect",
    expectedRevision: null,
    options: { effort: "high", model: "fake" },
  };
  const [one, two] = await Promise.all([
    new OnboardingCore(deps).bootstrap(input),
    new OnboardingCore(deps).bootstrap({ ...input, options: { model: "fake", effort: "high" } }),
  ]);
  expect(starts).toBe(1);
  expect(one.state?.requests[0]?.runId).toBe(two.state?.requests[0]?.runId);
  const request = two.state!.requests[0]!;
  await f.evidence(request.runId, {
    run: { ...f.run(request.runId), outcome: "stopped", endedAt: NOW },
  });
  const stopped = await f.core.refresh();
  expect(stopped.state?.requests[0]?.execution?.outcome).toBe("stopped");
  await f.evidence(request.runId, {
    run: { ...f.run(request.runId), outcome: "done", endedAt: NOW },
    native: { runId: request.runId, sessionId: "later" },
    response: { runId: request.runId, text: "later continuation", at: NOW },
  });
  expect((await f.core.refresh()).state?.requests[0]?.execution?.outcome).toBe("stopped");
  const retried = await new OnboardingCore(deps).bootstrap({
    ...input,
    requestId: "retry",
    expectedRevision: (await f.core.read()).revision,
  });
  expect(starts).toBe(2);
  expect(retried.state?.requests).toHaveLength(2);
  expect(retried.state?.firstExecution).toBeNull();
  await expect(f.core.bootstrap({ ...input, brief: "another intent" })).rejects.toThrow();
});

test("cross-process duplicate requests allocate and start one execution", async () => {
  const f = await fixture();
  const [one, two] = await Promise.all([child(f), child(f)]);
  expect(JSON.parse(one).state.requests[0].runId).toBe(JSON.parse(two).state.requests[0].runId);
  expect((await readFile(join(f.stateDir, "starts"), "utf8")).trim().split("\n")).toHaveLength(1);
  expect((await f.core.read()).state?.requests).toHaveLength(1);
});

test.each(["before-allocation", "after-allocation", "after-engine"])(
  "crash recovery reuses only the reserved execution: %s",
  async (mode) => {
    const f = await fixture();
    const crash = await child(f, mode).then(
      () => null,
      (error) => error,
    );
    expect(crash).toMatchObject({
      code: mode === "before-allocation" ? 70 : mode === "after-allocation" ? 71 : 72,
    });
    const before = await f.core.read(),
      reserved = before.state?.requests[0]?.runId;
    let starts = 0;
    const core = new OnboardingCore({
      ...f.deps,
      beginRun: async (input) => {
        starts++;
        return f.deps.beginRun(input);
      },
    });
    const recovered = await core.bootstrap({
      requestId: "same",
      agentId: "selected",
      brief: "inspect",
      expectedRevision: null,
    });
    if (mode === "before-allocation") expect(before.state).toBeNull();
    else expect(recovered.state?.requests[0]?.runId).toBe(reserved);
    expect(starts).toBe(mode === "after-engine" ? 0 : 1);
    expect(recovered.state?.requests).toHaveLength(1);
  },
);

test("only exact native terminal proof can establish first execution success", async () => {
  const f = await fixture();
  const view = await f.core.bootstrap({
    requestId: "proof",
    agentId: "selected",
    brief: "inspect",
    expectedRevision: null,
  });
  const runId = view.state!.requests[0]!.runId;
  const live = { ...f.run(runId), outcome: "done" as const, endedAt: NOW };
  await f.evidence(runId, {
    run: live,
    native: { runId: "another", sessionId: "borrowed" },
    response: { runId, text: "response", at: NOW },
  });
  expect((await f.core.read()).state?.firstExecution).toBeNull();
  expect((await f.core.refresh()).state?.firstExecution).toBeNull();
  // A terminal attempt is immutable, including an unverified terminal readback.
  expect((await f.core.read()).state?.requests[0]?.execution?.nativeSessionId).toBeNull();
  const retry = await f.core.bootstrap({
    requestId: "proof-retry",
    agentId: "selected",
    brief: "inspect",
    expectedRevision: (await f.core.read()).revision,
  });
  const next = retry.state!.requests[1]!.runId;
  await f.evidence(next, {
    source: "mock",
    run: { ...f.run(next), outcome: "running" },
    native: { runId: next, sessionId: "mock" },
    response: { runId: next, text: "mock response", at: NOW },
  });
  expect((await f.core.refresh()).state?.firstExecution).toBeNull();
  await f.evidence(next, {
    source: "native-cli",
    run: { ...f.run(next), outcome: "done", endedAt: NOW },
    native: { runId: next, sessionId: "native" },
    response: { runId: next, text: "actual response", at: NOW },
  });
  const proven = await f.core.refresh();
  expect(onboardingExecutionVerified(proven.state?.firstExecution)).toBe(true);
  expect(proven.state?.flow.configurationCompleted).toBe(false);
  expect(proven.state?.firstAcceptedWork).toBeNull();
});

test("proposal drafts and accepted work are independent readback facts, never Task completion", async () => {
  const f = await fixture();
  const view = await f.core.bootstrap({
    requestId: "business",
    agentId: "selected",
    brief: "inspect",
    expectedRevision: null,
  });
  const runId = view.state!.requests[0]!.runId,
    input: OnboardingAcceptanceInput = {
      runId,
      inboxItemId: "inbox",
      areaIds: ["area"],
      taskIds: ["task"],
    };
  await f.evidence(runId, {
    proposalDraft: {
      runId,
      inboxItemId: "inbox",
      createdAt: NOW,
      areaIds: ["area"],
      taskIds: ["task"],
    },
  });
  const core = new OnboardingCore({
    ...f.deps,
    readAcceptedWork: async (value) =>
      value.inboxItemId === "inbox"
        ? {
            runId,
            inboxItemId: "inbox",
            acceptedAt: NOW,
            areas: [{ id: "area", title: "Area" }],
            tasks: [{ id: "task", title: "Task", status: "todo" }],
          }
        : null,
  });
  const accepted = await core.recordAccepted(input);
  expect(accepted.state?.firstProposalDraft?.inboxItemId).toBe("inbox");
  expect(accepted.state?.firstAcceptedWork?.tasks[0]?.status).toBe("todo");
  expect(accepted.state?.firstExecution).toBeNull();
  expect(accepted.state?.flow.configurationCompleted).toBe(false);
  await expect(core.recordAccepted({ ...input, inboxItemId: "invented" })).rejects.toThrow();
  expect(await core.recordAccepted({ ...input, runId: "ordinary-run" })).toEqual(accepted);
});

test("bootstrap intent survives a crash, rejects changed retries, and reads old rows without rewriting CAS bytes", async () => {
  const f = await fixture();
  const captured: string[] = [];
  const core = new OnboardingCore({
    ...f.deps,
    beginRun: async ({ intent, runId }) => {
      captured.push(intent);
      return f.deps.beginRun({
        intent,
        runId,
        requestId: "first",
        agentId: "selected",
        brief: "inspect",
        options: {},
      });
    },
  });
  const input = {
    expectedRevision: null,
    requestId: "first",
    agentId: "selected",
    brief: "inspect",
    intent: "first_work" as const,
  };
  const first = await core.bootstrap(input);
  expect(first.state?.requests[0]?.intent).toBe("first_work");
  expect(captured).toEqual(["first_work"]);
  await expect(core.bootstrap({ ...input, intent: "project_plan" })).rejects.toThrow(
    "ONBOARDING_REQUEST_CONFLICT",
  );
  expect(captured).toEqual(["first_work"]);

  const legacy = {
    ...first.state!,
    requests: first.state!.requests.map(({ intent: _intent, ...request }) => ({
      ...request,
      phase: "allocated",
      startedAt: null,
      execution: null,
    })),
  };
  const file = join(f.stateDir, "onboarding.json");
  const raw = JSON.stringify(legacy, null, 3) + "\n";
  await writeFile(file, raw);
  // This old allocated row predates the intent field; absent means the old board request.
  await rm(join(f.stateDir, `engine-${first.state!.requests[0]!.runId}.json`));
  const reopened = new OnboardingCore({
    ...f.deps,
    beginRun: async (input) => {
      captured.push(input.intent);
      return f.deps.beginRun(input);
    },
  });
  const read = await reopened.read();
  expect(read.state?.requests[0]?.intent).toBe("project_plan");
  expect(read.revision).toBe(createHash("sha256").update(raw).digest("hex"));
  expect(await readFile(file, "utf8")).toBe(raw);
  await expect(reopened.bootstrap(input)).rejects.toThrow("ONBOARDING_REQUEST_CONFLICT");
  const { intent: _intent, ...oldInput } = input;
  const resumed = await reopened.bootstrap(oldInput);
  expect(captured).toEqual(["first_work", "project_plan"]);
  expect(resumed.state?.requests).toHaveLength(1);
  expect(resumed.state?.requests[0]?.runId).toBe(first.state?.requests[0]?.runId);
  await expect(
    reopened.save({ expectedRevision: read.revision, draft: { goal: "stale" } }),
  ).rejects.toThrow("ONBOARDING_CONFLICT");
});
