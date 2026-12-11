import type { AgentInput, TimelineEvent } from "@align/contracts";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import {
  type Bench,
  makeBench,
  openHost,
  runDirFor,
  waitFor,
} from "../coordination/engine/host.fixture.js";
import type { RealHost } from "../platform/real-host.js";
import { ATTACH_MARKER, readDaemonTasks, UPLOAD_MARKER } from "./fake-daemon.fixture.js";
import { DaemonHub } from "./hub.js";

const cc: AgentInput = {
  id: "cc",
  name: "CC",
  provider: "claude-code",
  model: "",
  instructions: "",
  isolation: "shared",
};

// A 1×1 PNG.
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let bench: Bench;

beforeEach(() => {
  bench = makeBench();
  process.env.ALIGN_FAKE_DAEMON_CANNED = "claude";
});

afterEach(async () => {
  delete process.env.ALIGN_FAKE_DAEMON_CANNED;
  await bench.dispose();
});

/** Every event of the Run's current turn, once the turn has closed it. */
async function turnEvents(host: RealHost, runId: string): Promise<TimelineEvent[]> {
  const events: TimelineEvent[] = [];
  for await (const event of host.runStream(runId)) events.push(event);
  return events;
}

it("hands attached files to the agent and keeps the files it uploads with the Run", async () => {
  const host = await openHost(bench, [cc]);
  const run = await host.say({ agentId: "cc" }, `look ${ATTACH_MARKER}`, {
    attachments: [{ name: "pic.png", dataUrl: `data:image/png;base64,${PNG}` }],
  });
  const first = await turnEvents(host, run.id);
  const attached = first.find((e) => e.kind === "file");
  expect(attached).toMatchObject({ role: "human", name: "pic.png", contentType: "image/png" });
  expect(attached && "path" in attached && attached.path.startsWith(runDirFor(bench, run.id))).toBe(
    true,
  );
  // The agent fetched the bytes itself, as `attachment download <id>` does.
  const size = Buffer.from(PNG, "base64").length;
  expect(
    first.some((e) => e.kind === "message" && e.text === `attachments: pic.png image/png ${size}`),
  ).toBe(true);
  expect(readDaemonTasks(bench.daemonLog)[0]).toMatchObject({
    chat_message_attachments: [{ filename: "pic.png", content_type: "image/png" }],
  });

  await host.say({ runId: run.id }, `make a report ${UPLOAD_MARKER}`);
  const second = await turnEvents(host, run.id);
  const uploaded = second.find((e) => e.kind === "file" && e.role === "agent");
  expect(uploaded).toMatchObject({ name: "report.txt", contentType: "text/plain", size: 18 });
  const path = (uploaded as { path: string }).path;
  expect(path.startsWith(join(runDirFor(bench, run.id), "files"))).toBe(true);
  expect(readFileSync(path, "utf8")).toBe("made by the agent\n");
  expect(await host.readRunFile(run.id, path)).toBe(
    `data:text/plain;base64,${Buffer.from("made by the agent\n").toString("base64")}`,
  );
  await expect(host.readRunFile(run.id, join(bench.repo, "README.md"))).rejects.toThrow();
  await host.close();
});

it("hands a channel or question message's attachments to the daemon task and shows them on its timeline", async () => {
  const host = await openHost(bench, [cc]);
  const saved = await host.saveConversation(
    { id: "q1", title: "q1", draft: "", agentId: "cc", workId: null, sources: [] },
    null,
    bench.repo,
  );
  const run = await host.sendConversation(
    {
      id: "q1",
      requestId: "r1",
      expectedRevision: saved.revision,
      text: `look ${ATTACH_MARKER}`,
      options: { attachments: [{ name: "red.png", dataUrl: `data:image/png;base64,${PNG}` }] },
    },
    bench.repo,
  );
  await waitFor(async () => (await host.runs()).find((r) => r.id === run.id)?.outcome === "done");
  // The task the daemon claimed carries the file, and the agent fetched its bytes.
  expect(readDaemonTasks(bench.daemonLog)[0]).toMatchObject({
    chat_message_attachments: [{ filename: "red.png", content_type: "image/png" }],
  });
  const timeline = await host.conversationTimeline("q1", bench.repo);
  const size = Buffer.from(PNG, "base64").length;
  expect(timeline.find((e) => e.kind === "file")).toMatchObject({
    role: "human",
    name: "red.png",
    runId: run.id,
  });
  expect(
    timeline.some(
      (e) => e.kind === "message" && e.text === `attachments: red.png image/png ${size}`,
    ),
  ).toBe(true);
  await host.close();
});

it("serves attachments only to a running task's own token", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "align-hub-"));
  const hub = new DaemonHub({ stateDir });
  try {
    await hub.start();
    for (const [path, init] of [
      ["/api/attachments/x", {}],
      ["/api/attachments/x/content", { headers: { authorization: "Bearer mat_wrong" } }],
      ["/api/upload-file", { method: "POST", body: new FormData() }],
    ] as const) {
      const res = await fetch(hub.url + path, init);
      expect(res.status).toBe(401);
    }
  } finally {
    await hub.close();
    rmSync(stateDir, { recursive: true, force: true });
  }
});
