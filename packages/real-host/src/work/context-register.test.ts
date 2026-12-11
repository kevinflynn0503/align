import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

import { WorkflowFiles } from "./workflow.js";

const roots: string[] = [];
async function project() {
  const root = await mkdtemp(join(tmpdir(), "align-context-"));
  roots.push(root);
  await writeFile(join(root, "plan.md"), "# plan\n");
  return { root, work: await WorkflowFiles.init(root) };
}
afterEach(() => Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true }))));

it("registers a draft, archives it, and keeps the file", async () => {
  const { root, work } = await project();
  const entry = await work.registerContext({ path: "plan.md", title: "计划" });
  expect(entry).toMatchObject({ status: "draft", path: "plan.md" });
  expect((await work.contextResources()).find((r) => r.id === entry.id)?.status).toBe("draft");
  await expect(work.registerContext({ path: "plan.md", title: "again" })).rejects.toThrow();
  await expect(work.registerContext({ path: "nope.md", title: "x" })).rejects.toThrow();
  await expect(
    work.registerContext({ path: "plan.md", title: "x", owner: "ghost" }),
  ).rejects.toThrow();

  await work.archiveContext({ path: "plan.md" });
  expect((await work.contextResources()).find((r) => r.id === entry.id)?.status).toBe("archived");
  expect(await readFile(join(root, "plan.md"), "utf8")).toBe("# plan\n");
});

it("ignores a bad status or date and says so in the health report", async () => {
  const { root, work } = await project();
  const entry = await work.registerContext({ path: "plan.md", title: "计划", status: "adopted" });
  const file = join(root, ".work", "context.yaml");
  const yaml = (await readFile(file, "utf8"))
    .replace(/status: adopted/, "status: final")
    .replace(/verified_at: .*/, "verified_at: yesterday");
  await writeFile(file, yaml);
  const read = (await work.contextResources()).find((r) => r.id === entry.id)!;
  expect(read.status).toBeUndefined();
  expect(read.verifiedAt).toBeUndefined();
  const report = await work.contextHealth();
  expect(report.invalid).toHaveLength(2);
  expect(report.unverified.map((u) => u.id)).toContain(entry.id);
});

it("reports a missing file and shows only open annotations through the owner", async () => {
  const { root, work } = await project();
  const entry = await work.registerContext({ path: "plan.md", title: "计划" });
  await work.saveAnnotation({
    path: "plan.md",
    quote: "plan",
    comment: "展开",
    author: "me",
    taskId: null,
  });
  expect((await work.annotationsOwnedBy(null)).map((a) => a.comment)).toEqual(["展开"]);
  await rm(join(root, "plan.md"));
  expect((await work.contextHealth()).missingFiles).toEqual([{ id: entry.id, path: "plan.md" }]);
});

it("registers a component with a compiled preview and refuses one the preview cannot build", async () => {
  const { root, work } = await project();
  await writeFile(join(root, "Button.tsx"), "export const Button = () => null;\n");
  const entry = await work.registerContext({
    path: "Button.tsx",
    title: "Button",
    kind: "component",
    exportName: "Button",
  });
  expect(entry).toMatchObject({
    kind: "component",
    preview: { kind: "component", exportName: "Button" },
  });
  const read = (await work.contextResources()).find((r) => r.id === entry.id)!;
  expect(read.preview).toEqual({ kind: "component", exportName: "Button" });
  await expect(
    work.registerContext({ path: "plan.md", title: "Plan", kind: "component" }),
  ).rejects.toThrow(/\.tsx?/);
});
