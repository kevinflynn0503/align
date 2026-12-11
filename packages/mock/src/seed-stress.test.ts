import { describe, expect, it } from "vitest";

import { MockHost } from "./mock.js";
import { STRESS, STRESS_LONG_IDS, stressIds } from "./seed-stress.js";

/*
 * `?stress` is the fixture the UI baseline is audited against, so what it
 * promises is worth holding: the sizes below are the ones the screens were
 * measured at. If one of them quietly shrinks, a screenshot pass stops proving
 * anything.
 */

const stressed = () => new MockHost({ tickMs: 0, stress: true });

async function eventCount(host: MockHost, runId: string): Promise<number> {
  let n = 0;
  for await (const _ of host.runStream(runId)) n += 1;
  return n;
}

describe("the stress fixture", () => {
  it("is off unless it is asked for", async () => {
    const plain = new MockHost({ tickMs: 0 });
    const agents = await plain.agents();
    expect(agents.length).toBeLessThan(STRESS.agents);
    expect((await plain.tasks()).some((t) => t.id === stressIds.longTitleTask)).toBe(false);

    const host = stressed();
    expect((await host.agents()).length).toBe(STRESS.agents);
    expect((await host.agents()).filter((a) => a.archived)).toHaveLength(STRESS.archivedAgents);
  });

  it("carries the titles, the acceptance and the ids the layout is measured with", async () => {
    const tasks = await stressed().tasks();
    const long = tasks.find((t) => t.id === stressIds.longTitleTask);
    const short = tasks.find((t) => t.id === stressIds.longAcceptanceTask);
    expect(long?.title).toHaveLength(STRESS.titleLong);
    expect(short?.title).toHaveLength(STRESS.titleShort);
    expect(short?.acceptance).toHaveLength(STRESS.acceptance);
    for (const id of STRESS_LONG_IDS) expect(tasks.some((t) => t.id === id)).toBe(true);
  });

  it("gives one Agent more sessions than a card can hold", async () => {
    const host = stressed();
    const mine = (await host.runs()).filter((r) => r.agentId === stressIds.marathonAgent);
    expect(mine.length).toBeGreaterThanOrEqual(STRESS.sessions);
    expect(new Set(mine.map((r) => r.taskId)).size).toBe(STRESS.sessions);
  });

  it("holds a Run of two thousand events with a 20 KB tool output", async () => {
    const host = stressed();
    expect(await eventCount(host, stressIds.hugeRun)).toBe(STRESS.timelineEvents);
    const outputs: string[] = [];
    for await (const e of host.runStream(stressIds.hugeRun))
      if (e.kind === "tool" && e.status === "ok" && e.output) outputs.push(e.output);
    expect(Math.max(...outputs.map((o) => o.length))).toBeGreaterThanOrEqual(
      STRESS.toolOutputBytes,
    );
  });

  it("grows the file tree six levels deep with 70-character names", async () => {
    const files = await stressed().listFiles();
    const paths: string[] = [];
    const walk = (entries: readonly { path: string; children?: readonly unknown[] }[]) => {
      for (const e of entries) {
        paths.push(e.path);
        if (e.children) walk(e.children as readonly { path: string }[]);
      }
    };
    walk(files as readonly { path: string; children?: readonly unknown[] }[]);
    const depth = Math.max(...paths.map((p) => p.split("/").length));
    expect(depth).toBe(STRESS.treeDepth);
    const stress = paths.filter((p) => p.includes("stress-") && p.endsWith(".ts"));
    expect(stress.length).toBeGreaterThanOrEqual(STRESS.treeFiles);
    const name = stress[0]!.split("/").pop()!;
    expect(name).toHaveLength(STRESS.fileNameLength);
  });

  it("grows 需求 to 40 rows, one of them a 300-character cell", async () => {
    const table = (await stressed().tables()).find((t) => t.id === "requirements")!;
    expect(table.rows).toHaveLength(STRESS.recordRows);
    const longest = Math.max(...table.rows.map((r) => (r.values["desc"] ?? "").length));
    expect(longest).toBe(STRESS.recordCellLength);
  });

  it("fills the inbox and the coordinator's history with oversized text", async () => {
    const host = stressed();
    const items = (await host.inbox()).filter((i) => i.id.startsWith("inbox-stress"));
    expect(items).toHaveLength(2);
    for (const item of items) expect(item.title).toHaveLength(STRESS.inboxTitleLength);

    const chat = (await host.runs()).filter((r) => r.id.startsWith("run-stress-chat"));
    let events = 0;
    for (const run of chat) events += await eventCount(host, run.id);
    expect(events).toBe(STRESS.coordinatorEvents);
  });
});
