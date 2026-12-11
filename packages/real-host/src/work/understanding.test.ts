import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { type Bench, makeBench, openHost } from "../coordination/engine/host.fixture.js";
import { parseUnderstanding, renderUnderstanding, understandingFile } from "./understanding.js";
import { atomicReplace } from "./workflow-store.js";
import { WorkflowFiles } from "./workflow.js";

/*
 * D-2. `.work/understanding/<id|project>.md` holds four sections in one file
 * and has two writers: the person through the coordinator panel
 * (`store/actions/coordinator.ts` → `updateUnderstanding(…, "human")`) and the
 * Agent through `align brief update` (`tools/commands/brief.ts` →
 * `updateUnderstanding(…, "agent")`). Both land on the same read-modify-write,
 * so every test here interleaves two writers — a single writer that reads its
 * own bytes back cannot see a lost update.
 */

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

const file = () => understandingFile(bench.repo, null);
const onDisk = async () => parseUnderstanding(await readFile(file(), "utf8"), null);

it("keeps both sections when the person and the Agent write different ones at once", async () => {
  const host = await openHost(bench);
  await host.updateUnderstanding(null, "goal", "原本的目标", "human");

  // Both writers start from the same bytes. Without a queue each reads all
  // four sections, changes one, and writes the whole file back: the later
  // rename drops the other's paragraph.
  const [human, agent] = await Promise.all([
    host.updateUnderstanding(null, "current", "人写的当前理解", "human"),
    host.updateUnderstanding(null, "open", "Agent 写的未决问题", "agent"),
  ]);

  const disk = await onDisk();
  expect(disk.goal.text).toBe("原本的目标");
  expect(disk.current.text).toBe("人写的当前理解");
  expect(disk.open.text).toBe("Agent 写的未决问题");
  expect(disk.current.source).toBe("human");
  expect(disk.open.source).toBe("agent");
  // Each caller's own receipt has to agree with the file, or the panel shows a
  // section that is not there.
  for (const receipt of [human, agent])
    expect(receipt[receipt === human ? "current" : "open"].text).toBe(
      disk[receipt === human ? "current" : "open"].text,
    );
});

it("does not drop either paragraph when two writers race on the same section", async () => {
  const host = await openHost(bench);
  await host.updateUnderstanding(null, "current", "基线", "human");

  const results = await Promise.all([
    host.updateUnderstanding(null, "current", "人的版本", "human"),
    host.updateUnderstanding(null, "current", "Agent 的版本", "agent"),
  ]);

  const disk = await onDisk();
  // Same section, so one of the two is the survivor — but it must be a whole
  // one of them, and it must be the one the last receipt reports.
  expect(["人的版本", "Agent 的版本"]).toContain(disk.current.text);
  expect(results.map((r) => r.current.text)).toContain(disk.current.text);
  expect(disk.current.updatedAt).not.toBeNull();
});

it("refuses to publish bytes a writer outside this process has already replaced", async () => {
  const files = new WorkflowFiles(bench.repo);
  await files.updateUnderstanding(null, "goal", "目标", "human");

  const path = file();
  const before = await readFile(path, "utf8");

  // What the Agent's own write tool does: replace the file without going
  // through the queue. A Host write that still believes `before` must not
  // publish over it.
  await writeFile(path, `${before}\n<!-- 外部写入方 -->\n`);
  await expect(atomicReplace(path, "整文件覆盖\n", before)).rejects.toThrow(
    "FILE_CONTENT_CONFLICT",
  );
  expect(await readFile(path, "utf8")).toContain("外部写入方");

  // And the section write that follows merges from the newer bytes instead of
  // a copy it read earlier.
  await files.updateUnderstanding(null, "current", "当前理解", "agent");
  const after = await readFile(path, "utf8");
  const parsed = parseUnderstanding(after, null);
  expect(parsed.goal.text).toBe("目标");
  expect(parsed.current.text).toBe("当前理解");
  expect(after.endsWith("\n")).toBe(true);
});

/*
 * The control case, and the reason the tests above interleave two writers: the
 * shape `writeSection` had before this batch — read the whole file, change one
 * section, `writeFile` the whole file — loses a paragraph on exactly the
 * schedule the first test runs. Kept as a live demonstration so a revert to
 * that shape cannot look harmless.
 */
it("shows the unqueued read-modify-write it replaced losing a paragraph", async () => {
  const files = new WorkflowFiles(bench.repo);
  await files.updateUnderstanding(null, "goal", "原本的目标", "human");
  const path = file();

  // The two writers, sequenced explicitly rather than raced: read, read, write,
  // write is the schedule the first test's `Promise.all` produces, and it is the
  // one the old shape could not survive.
  const readA = parseUnderstanding(await readFile(path, "utf8"), null);
  const readB = parseUnderstanding(await readFile(path, "utf8"), null);
  const write = async (
    base: typeof readA,
    section: "current" | "open",
    body: string,
  ): Promise<void> => {
    const next = {
      ...base,
      [section]: { text: body, source: "human" as const, updatedAt: new Date().toISOString() },
    };
    await writeFile(path, renderUnderstanding(next));
  };
  await write(readA, "current", "人写的当前理解");
  await write(readB, "open", "Agent 写的未决问题");

  const disk = await onDisk();
  expect([disk.current.text, disk.open.text].filter(Boolean)).toEqual(["Agent 写的未决问题"]);
});

it("leaves no temporary file behind after concurrent writes", async () => {
  const files = new WorkflowFiles(bench.repo);
  await Promise.all([
    files.updateUnderstanding(null, "goal", "目标", "human"),
    files.updateUnderstanding(null, "boundaries", "边界", "agent"),
    files.updateUnderstanding(null, "current", "当前", "human"),
    files.updateUnderstanding(null, "open", "未决", "agent"),
  ]);
  const entries = await readdir(join(bench.repo, ".work", "understanding"));
  expect(entries).toEqual(["project.md"]);
  const disk = await onDisk();
  expect([disk.goal.text, disk.boundaries.text, disk.current.text, disk.open.text]).toEqual([
    "目标",
    "边界",
    "当前",
    "未决",
  ]);
});
