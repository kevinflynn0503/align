import { access, readFile } from "node:fs/promises";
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
const exists = (path: string) =>
  access(join(bench.repo, path)).then(
    () => true,
    () => false,
  );
const question = (id: string): ConversationInput => ({
  id,
  title: id,
  draft: "",
  agentId: "ada",
  workId: null,
  sources: [],
});

it("renames a note by its heading and keeps its body", async () => {
  const host = await openHost(bench);
  await host.writeProjectContent(".work/notes/n1.md", "# 旧名\n\n正文一行\n", bench.repo, null);
  const renamed = await host.renameProjectNote!("n1", "新名", bench.repo);
  expect(renamed.title).toBe("新名");
  expect(await host.readProjectContent(".work/notes/n1.md", bench.repo)).toBe(
    "# 新名\n\n正文一行\n",
  );
  await host.writeProjectContent(".work/notes/n2.md", "没有标题的首行", bench.repo, null);
  await host.renameProjectNote!("n2", "补上标题", bench.repo);
  expect(await host.readProjectContent(".work/notes/n2.md", bench.repo)).toBe(
    "# 补上标题\n\n没有标题的首行",
  );
  await expect(host.renameProjectNote!("n1", "  ", bench.repo)).rejects.toThrow();
});

it("deletes a note but keeps its last content as a restorable version", async () => {
  const host = await openHost(bench);
  await host.writeProjectContent(".work/notes/gone.md", "# 要删的\n\n内容", bench.repo, null);
  await host.deleteProjectNote!("gone", bench.repo);
  expect((await host.listProjectNotes(bench.repo)).map((note) => note.id)).not.toContain("gone");
  expect(await exists(".work/notes/gone.md")).toBe(false);
  const versions = await host.listContentVersions({ kind: "note", id: "gone" }, bench.repo);
  expect(versions.map((version) => version.body)).toEqual(["# 要删的\n\n内容"]);
  await expect(host.deleteProjectNote!("gone", bench.repo)).rejects.toThrow();
});

it("renames and deletes a canvas, and unregistering leaves the file on disk", async () => {
  const host = await openHost(bench);
  const kept = await host.createCanvas({ title: "草图甲" });
  const dropped = await host.createCanvas({ title: "草图乙" });
  const renamed = await host.renameCanvas!(kept.id, "总体方案");
  expect(renamed.title).toBe("总体方案");
  expect((await host.contextResources()).find((r) => r.id === kept.id)?.title).toBe("总体方案");

  await host.deleteCanvas!(dropped.id);
  expect((await host.contextResources()).some((r) => r.id === dropped.id)).toBe(false);
  expect(await exists(dropped.path)).toBe(false);

  await host.unregisterContext!(kept.id);
  expect((await host.contextResources()).some((r) => r.id === kept.id)).toBe(false);
  expect(await readFile(join(bench.repo, kept.path), "utf8")).toContain("excalidraw");
  await expect(host.unregisterContext!(kept.id)).rejects.toThrow();
  await expect(host.deleteCanvas!(kept.id)).rejects.toThrow();
});

it("archives a conversation without deleting it, restores it, and refuses while its Run is live", async () => {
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
  const idle = await host.saveConversation(question("idle"), null, bench.repo);
  const archived = await host.archiveConversation!("idle", true, bench.repo);
  expect(archived.conversation.archived).toBe(true);
  expect(
    (await host.listConversations(bench.repo)).find((v) => v.conversation.id === "idle")
      ?.conversation.archived,
  ).toBe(true);
  expect(archived.revision).not.toBe(idle.revision);
  const restored = await host.archiveConversation!("idle", false, bench.repo);
  expect(restored.conversation.archived).toBeFalsy();

  const busy = await host.saveConversation(question("busy"), null, bench.repo);
  const run = await host.sendConversation(
    { id: "busy", requestId: "hold", expectedRevision: busy.revision, text: HANG_MARKER },
    bench.repo,
  );
  await waitFor(async () =>
    (await host.conversationTimeline("busy", bench.repo)).some(
      (e) => e.kind === "turn" && e.phase === "started",
    ),
  );
  await expect(host.archiveConversation!("busy", true, bench.repo)).rejects.toThrow(
    "CONVERSATION_RUN_LIVE",
  );
  await host.stopRun(run.id);
  await waitFor(
    async () => (await host.runs()).find((r) => r.id === run.id)?.outcome === "stopped",
  );
  expect((await host.archiveConversation!("busy", true, bench.repo)).conversation.archived).toBe(
    true,
  );
});
