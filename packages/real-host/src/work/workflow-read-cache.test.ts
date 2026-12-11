import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

import { WorkflowFiles } from "./workflow.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function project() {
  const path = await mkdtemp(join(tmpdir(), "align-read-cache-"));
  roots.push(path);
  return { path, files: await WorkflowFiles.init(path, { templateId: "research" }) };
}

it("reads what another writer put in the files, and not what an earlier read saw", async () => {
  const { path, files } = await project();
  const before = await files.readAreas();
  const root = before[0]!;
  const file = join(path, ".work/nodes.yaml");
  const text = await readFile(file, "utf8");
  await writeFile(file, text.replace(`title: ${root.title}`, "title: Renamed outside the Host"));
  expect((await files.readAreas()).find((area) => area.id === root.id)?.title).toBe(
    "Renamed outside the Host",
  );
});

it("reports a prerequisite and how it changed without reading the other work", async () => {
  const { files } = await project();
  const area = (await files.readAreas())[0]!;
  const first = await files.createTask({ areaId: area.id, title: "First", assignee: null });
  const second = await files.createTask({
    areaId: area.id,
    title: "Second",
    assignee: null,
    dependsOn: [first.id],
  });
  const read = (await files.readTasks()).find((task) => task.id === second.id)!;
  expect(read.dependencies?.map((d) => d.id)).toEqual([first.id]);
  const revision = read.dependencies![0]!.revision;
  await files.updateTask(first.id, { title: "First, revised" });
  const again = (await files.readTasks()).find((task) => task.id === second.id)!;
  expect(again.dependencies![0]!.title).toBe("First, revised");
  expect(again.dependencies![0]!.revision).not.toBe(revision);
});
