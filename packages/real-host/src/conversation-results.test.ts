import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Bench, makeBench, openHost, waitFor } from "./coordination/engine/host.fixture.js";
import { ImmutableFiles } from "./work/immutable-files.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await bench.dispose();
});
async function completed() {
  const host = await openHost(bench);
  await host.writeProjectContent(
    ".work/notes/source.md",
    "An input whose original version matters",
    bench.repo,
    null,
  );
  const question = await host.saveConversation(
    {
      id: "result-question",
      title: "Result",
      draft: "kept draft",
      agentId: "ada",
      workId: null,
      sources: [{ ref: { kind: "note", id: "source" } }],
    },
    null,
    bench.repo,
  );
  const run = await host.sendConversation(
    {
      id: question.conversation.id,
      requestId: "result-turn",
      expectedRevision: question.revision,
      text: "Summarize the supplied material",
    },
    bench.repo,
  );
  await waitFor(async () => (await host.runs()).find((r) => r.id === run.id)?.outcome === "done");
  return { host, input: { conversationId: question.conversation.id, runId: run.id } };
}

it("publishes once, pins the actual input and lets a work adopt the generated version without losing later edits", async () => {
  const { host, input } = await completed();
  const [first, duplicate] = await Promise.all([
    host.publishConversationResult(input, bench.repo),
    host.publishConversationResult(input, bench.repo),
  ]);
  expect(first.result.id).toBe(duplicate.result.id);
  expect(first.result.inputSnapshotId).toBe("result-turn");
  expect(first.result.sources[0]?.revision).toBe(
    (await host.conversationTurnInput(input.runId, bench.repo)).sources[0]?.revision,
  );
  expect(first.generated.body).toBe((await host.runs()).find((r) => r.id === input.runId)?.summary);
  expect(await host.listProjectNotes(bench.repo)).toHaveLength(2);
  const path = first.current!.path!;
  await host.writeProjectContent(path, "A later human edit", bench.repo, first.current!.body);
  const repeated = await host.publishConversationResult(input, bench.repo);
  expect(repeated.current?.body).toBe("A later human edit");
  expect(repeated.generated).toEqual(first.generated);
  const task = await host.createTask({ title: "Use this result", areaId: "core" });
  const work = await host.workMaterials(task.id, bench.repo);
  await host.adoptContentVersion(
    {
      workId: task.id,
      requestId: "adopt-result",
      ref: first.result.ref,
      revision: first.generated.revision,
      expectedWorkRevision: work.revision,
    },
    bench.repo,
  );
  expect((await host.workMaterials(task.id, bench.repo)).adoptions[0]?.revision).toBe(
    first.generated.revision,
  );
  expect((await host.tasks()).find((t) => t.id === task.id)?.status).toBe(task.status);
  await rm(join(bench.repo, path));
  expect((await host.publishConversationResult(input, bench.repo)).current).toBeNull();
  await host.close();
  const reopened = await openHost(bench);
  const historical = (await reopened.listConversationResults(input.conversationId, bench.repo))[0]!;
  expect(historical.current).toBeNull();
  expect(historical.generated).toEqual(first.generated);
});

it("recovers publication after a metadata failure without replacing the intervening human edit", async () => {
  const { host, input } = await completed();
  const create = ImmutableFiles.prototype.create;
  let fail = true;
  vi.spyOn(ImmutableFiles.prototype, "create").mockImplementation(function (
    this: ImmutableFiles,
    path,
    content,
  ) {
    if (fail && path.startsWith(".work/results/")) {
      fail = false;
      return Promise.reject(new Error("disk unavailable"));
    }
    return create.call(this, path, content);
  });
  await expect(host.publishConversationResult(input, bench.repo)).rejects.toThrow(
    "disk unavailable",
  );
  const result = (await host.listProjectNotes(bench.repo)).find((n) => n.id.startsWith("result-"))!;
  expect(await host.listConversationResults(null, bench.repo)).toEqual([]);
  const before = (await host.readProjectContent(result.path, bench.repo))!;
  await host.writeProjectContent(
    result.path,
    "Human work must survive a retry",
    bench.repo,
    before,
  );
  const recovered = await host.publishConversationResult(input, bench.repo);
  expect(recovered.current?.body).toBe("Human work must survive a retry");
  expect(recovered.generated.body).toBe(before);
  expect(await host.listProjectNotes(bench.repo)).toHaveLength(2);
  await expect(
    host.publishConversationResult({ ...input, conversationId: "wrong-question" }, bench.repo),
  ).rejects.toThrow();
  expect(() => host.publishConversationResult(input, join(bench.repo, "other"))).toThrow();
});
