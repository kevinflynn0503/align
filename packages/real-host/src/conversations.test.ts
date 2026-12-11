import { readFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { ConversationInput } from "@align/contracts";
import { type Bench, makeBench, openHost, waitFor } from "./coordination/engine/host.fixture.js";
import { HANG_MARKER } from "./daemon/fake-daemon.fixture.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(async () => {
  delete process.env.ALIGN_FAKE_DAEMON_CANNED;
  await bench.dispose();
});
const question = (id: string, over: Partial<ConversationInput> = {}): ConversationInput => ({
  id,
  title: id,
  draft: "draft",
  agentId: "ada",
  workId: null,
  sources: [],
  ...over,
});

it("keeps independent question sessions, immutable inputs and repeatable receipts across a Host restart", async () => {
  const host = await openHost(bench);
  const source = { ref: { kind: "note" as const, id: "material" } };
  await host.writeProjectContent(".work/notes/material.md", "source-v1", bench.repo, null);
  const a = await host.saveConversation(
    question("question-a", { sources: [source] }),
    null,
    bench.repo,
  );
  const b = await host.saveConversation(
    question("question-b", { sources: [source] }),
    null,
    bench.repo,
  );
  const firstInput = {
    id: a.conversation.id,
    requestId: "request-a",
    expectedRevision: a.revision,
    text: "question-A-only",
  };
  const first = await host.sendConversation(firstInput, bench.repo);
  await waitFor(async () => (await host.runs()).find((r) => r.id === first.id)?.outcome === "done");
  expect((await host.sendConversation(firstInput, bench.repo)).id).toBe(first.id);
  await host.writeProjectContent(".work/notes/material.md", "source-v2", bench.repo, "source-v1");
  const second = await host.sendConversation(
    {
      id: b.conversation.id,
      requestId: "request-b",
      expectedRevision: b.revision,
      text: "question-B-only",
    },
    bench.repo,
  );
  await waitFor(
    async () => (await host.runs()).find((r) => r.id === second.id)?.outcome === "done",
  );
  expect((await host.conversationTurnInput(first.id, bench.repo)).sources[0]?.body).toBe(
    "source-v1",
  );
  expect((await host.conversationTurnInput(second.id, bench.repo)).sources[0]?.body).toBe(
    "source-v2",
  );
  expect(await host.workspaces()).toEqual([]);
  expect(await host.tasks()).toEqual([]);
  await host.close();
  const reopened = await openHost(bench);
  expect((await reopened.runs()).find((r) => r.id === first.id)).toMatchObject({
    conversationId: "question-a",
    contextSnapshotId: "request-a",
    purpose: "chat",
  });
  const again = await reopened.sendConversation(
    { ...firstInput, requestId: "request-a-followup", text: "follow-A-only" },
    bench.repo,
  );
  await waitFor(
    async () => (await reopened.runs()).find((r) => r.id === again.id)?.outcome === "done",
  );
  const human = (events: Awaited<ReturnType<typeof host.conversationTimeline>>) =>
    events
      .filter((e) => e.kind === "message" && e.role === "human")
      .map((e) => (e.kind === "message" ? e.text : ""));
  expect(human(await reopened.conversationTimeline("question-a", bench.repo))).toEqual([
    "question-A-only",
    "follow-A-only",
  ]);
  expect(human(await reopened.conversationTimeline("question-b", bench.repo))).toEqual([
    "question-B-only",
  ]);
  const launches = (await readFile(bench.log, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(launches.map((launch) => launch.argv.includes("resume"))).toEqual([false, false, true]);
  expect(launches[0].prompt).toContain("source-v1");
  expect(launches[1].prompt).not.toContain("source-v1");
});

it("preserves drafts on a conflict and refuses a delayed write into another project", async () => {
  const host = await openHost(bench);
  const initial = await host.saveConversation(question("draft-one"), null, bench.repo);
  const saved = await host.saveConversation(
    question("draft-one", { draft: "newer text" }),
    initial.revision,
    bench.repo,
  );
  await expect(
    host.saveConversation(question("draft-one", { draft: "stale" }), initial.revision, bench.repo),
  ).rejects.toThrow("CONVERSATION_CONFLICT");
  expect((await host.listConversations(bench.repo))[0]?.conversation.draft).toBe("newer text");
  const other = join(bench.dir, "other");
  await mkdir(other);
  execFileSync("git", ["init", "-q"], { cwd: other });
  await host.openProject(other);
  await expect(
    host.saveConversation(question("draft-one"), saved.revision, bench.repo),
  ).rejects.toThrow();
  expect(await host.listConversations(other)).toEqual([]);
});

it("never steers a different question into a busy Agent and stops its native turn", async () => {
  process.env.ALIGN_FAKE_DAEMON_CANNED = "opencode";
  const host = await openHost(bench, [
    {
      id: "ada",
      name: "Ada",
      provider: "opencode",
      runtime: "acp:opencode",
      model: "",
      instructions: "",
      isolation: "worktree",
    },
  ]);
  const first = await host.saveConversation(question("active"), null, bench.repo);
  const second = await host.saveConversation(question("other"), null, bench.repo);
  const run = await host.sendConversation(
    { id: "active", requestId: "hold-turn", expectedRevision: first.revision, text: HANG_MARKER },
    bench.repo,
  );
  await waitFor(async () =>
    (await host.conversationTimeline("active", bench.repo)).some(
      (e) => e.kind === "turn" && e.phase === "started",
    ),
  );
  await expect(host.say({ agentId: "ada" }, "wrong-front-desk")).rejects.toThrow();
  await expect(
    host.sendConversation(
      {
        id: "other",
        requestId: "other-turn",
        expectedRevision: second.revision,
        text: "another question",
      },
      bench.repo,
    ),
  ).rejects.toThrow();
  await host.stopRun(run.id);
  expect((await host.runs()).find((r) => r.id === run.id)?.outcome).toBe("stopped");
  expect(
    (await host.conversationTimeline("active", bench.repo)).filter(
      (e) => e.kind === "message" && e.role === "human",
    ),
  ).toHaveLength(1);
});
