import { afterEach, beforeEach, expect, it } from "vitest";

import { type Bench, makeBench, openHost, waitFor } from "../coordination/engine/host.fixture.js";

/*
 * The front desk (architecture.md §1.2) has its own conversation: a window talks to it with
 * the front desk's root while a project stays open, and the front desk is never listed as a
 * project.
 */

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

it("talks to the front desk from a window that has a project open", async () => {
  const host = await openHost(bench);
  expect(await host.frontDeskConversation()).toBeNull();
  await host.saveFrontDesk({ runtime: "codex", model: "", effort: "", name: "Desk" });

  const desk = (await host.frontDeskConversation())!;
  expect(desk.agent.name).toBe("Desk");
  const opened = await host.saveConversation(
    {
      id: "desk-chat",
      title: "Desk",
      draft: "",
      agentId: desk.agent.id,
      workId: null,
      sources: [],
    },
    null,
    desk.root,
  );
  const run = await host.sendConversation(
    { id: opened.conversation.id, requestId: "r1", expectedRevision: opened.revision, text: "hi" },
    desk.root,
  );

  await waitFor(async () =>
    (await host.conversationTimeline(opened.conversation.id, desk.root)).some(
      (e) => e.runId === run.id && e.kind === "status" && e.outcome === "done",
    ),
  );
  // the window's project is untouched and the desk is no project of the person's
  expect((await host.project())?.repoRoot).toBe(bench.repo);
  expect(await host.listConversations(bench.repo)).toHaveLength(0);
  const listed = (await host.recentProjects()).map((p) => p.repoRoot);
  expect(listed.some((root) => root.includes("desk"))).toBe(false);
  expect(listed).toHaveLength(1);
});
