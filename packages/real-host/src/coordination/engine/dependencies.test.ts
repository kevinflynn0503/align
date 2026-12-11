import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type Bench, makeBench, openHost, core, git, taskStatus, waitFor } from "./host.fixture.js";

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

it("gates every task execution entry on fresh design and transitive prerequisite readbacks", async () => {
  const host = await openHost(bench);
  await host.saveArea(
    core({
      id: "design",
      parentId: "core",
      title: "确认设计",
      workType: "design",
      workState: "review",
    }),
  );
  const precursor = await host.createTask({
    title: "前置实现",
    areaId: "core",
    dependsOn: ["design"],
    workState: "done",
  });
  const task = await host.createTask({
    title: "后续实现",
    areaId: "core",
    dependsOn: [precursor.id],
  });
  expect((await host.tasks()).find((t) => t.id === task.id)?.dependencies).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: "design", fulfilled: false })]),
  );
  await expect(host.dispatch(task.id)).rejects.toThrow(/确认设计/);
  await expect(host.say({ agentId: "ada", taskId: task.id }, "开始")).rejects.toThrow(/确认设计/);
  expect(await host.runs()).toHaveLength(0);
  expect(await host.workspaces()).toHaveLength(0);
  await host.saveArea(
    core({
      id: "design",
      parentId: "core",
      title: "确认设计",
      workType: "design",
      workState: "done",
    }),
  );
  await host.updateTask(precursor.id, { workState: "canceled" });
  await expect(host.dispatch(task.id)).rejects.toThrow(/前置实现/);
  await host.updateTask(precursor.id, { workState: "done" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  // A files-mode edit after execution is authoritative even if the old DTO said executable.
  const path = join(bench.repo, ".work/nodes.yaml");
  const nodes = parse(await readFile(path, "utf8"));
  nodes.nodes.find((n: { id: string }) => n.id === "design").state = "review";
  nodes.nodes.find((n: { id: string }) => n.id === precursor.id).result = {
    summary: "实际检查记录",
    checks: [{ name: "验收", status: "passed" }],
  };
  await writeFile(path, stringify(nodes));
  expect((await host.tasks()).find((t) => t.id === precursor.id)?.result?.checks).toEqual([
    { name: "验收", status: "passed" },
  ]);
  await expect(host.merge(run.id)).rejects.toThrow(/确认设计/);
  await expect(host.say({ runId: run.id }, "继续")).rejects.toThrow(/确认设计/);
  expect((await host.reviews()).find((r) => r.runId === run.id)?.decision).toBe("pending");
});

it("preserves the review but refuses old checks after a prerequisite result or check command changes", async () => {
  const host = await openHost(bench);
  const prerequisite = await host.createTask({
    title: "已确认输入",
    goal: "",
    areaId: "core",
    workState: "done",
  });
  const task = await host.createTask({
    title: "生成候选",
    areaId: "core",
    dependsOn: [prerequisite.id],
  });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  const base = git(bench.repo, "rev-parse", "HEAD");
  await host.updateTask(prerequisite.id, { goal: "新的输入版本" });
  await expect(host.merge(run.id)).rejects.toThrow(/重新执行/);
  await host.updateTask(prerequisite.id, { goal: "" });
  await host.updateProject({ checks: ["node --version"] });
  await expect(host.merge(run.id)).rejects.toThrow(/重新执行/);
  expect(git(bench.repo, "rev-parse", "HEAD")).toBe(base);
  expect((await host.reviews())[0]?.decision).toBe("pending");
  expect(await host.workspaces()).toHaveLength(1);
});

it("rejects a failed check through the Host merge API", async () => {
  const host = await openHost(bench);
  await host.updateProject({ checks: ['node -e "process.exit(1)"'] });
  const task = await host.createTask({ title: "检查失败的候选", areaId: "core" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await taskStatus(host, task.id)) === "review");
  await expect(host.merge(run.id)).rejects.toThrow(/检查未通过/);
  expect((await host.reviews())[0]?.decision).toBe("pending");
});
