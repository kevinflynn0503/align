import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parse, stringify } from "yaml";

import { RealHost } from "./platform/real-host.js";
import { MAX_CONTEXT_IMAGE_BYTES } from "./work/context-assets.js";
import type { AreaInput, TableColumn } from "@align/contracts";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ioAAAAASUVORK5CYII=",
  "base64",
);
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const imagePath = ".work/feedback/image.png";
const docPath = ".work/project/design.md";
const indexPath = ".work/feedback/index.json";
let directory: string;
let repo: string;
let host: RealHost;

type WorkNode = Record<string, unknown> & { id: string };
const treeFile = () => join(repo, ".work", "nodes.yaml");
const readNodes = async () =>
  (parse(await readFile(treeFile(), "utf8")) as { nodes: WorkNode[] }).nodes;
const areaInput = (id: string, parentId = "core"): AreaInput => ({
  id,
  parentId,
  title: id,
  owner: null,
  paths: [],
  summary: "",
  docs: [],
  workType: "module",
  workState: "active",
});

const nodes = [
  { id: "sample", type: "project", title: "Sample", state: "active" },
  { id: "core", type: "module", title: "Core", parent: "sample", state: "active" },
  { id: "design", type: "design", title: "Design", parent: "core", state: "review" },
  {
    id: "task-exact-id",
    type: "task",
    title: "Implement",
    parent: "design",
    state: "done",
    acceptance: ["A real result"],
  },
  {
    id: "req-exact-id",
    type: "feature",
    title: "New behavior",
    parent: "core",
    state: "draft",
    inputs: ["feedback-example"],
  },
  {
    id: "bug-exact-id",
    type: "issue",
    title: "Broken behavior",
    parent: "core",
    state: "blocked",
    inputs: ["feedback-example"],
  },
];

const workStates = ["draft", "ready", "in_progress", "blocked", "review", "done", "canceled"];
const definition = {
  types: {
    project: {
      label: "项目",
      role: "project",
      states: ["active"],
      children: ["module", "design", "feature", "issue", "task"],
    },
    module: {
      label: "模块",
      role: "scope",
      states: ["active"],
      children: ["module", "design", "feature", "issue", "task"],
    },
    design: { label: "设计", role: "work", states: workStates, children: ["design", "task"] },
    feature: { label: "需求", role: "work", states: workStates, children: ["task", "issue"] },
    issue: { label: "缺陷", role: "work", states: workStates, children: ["task"] },
    task: { label: "任务", role: "task", states: workStates, children: ["task"] },
  },
  state_labels: { draft: "待明确", blocked: "有阻塞" },
};

const context = {
  items: [
    {
      id: "design-document",
      title: "Design",
      owner: "core",
      kind: "document",
      state: "draft",
      path: docPath,
    },
  ],
  collections: [
    { id: "feedback", title: "Feedback", owner: "sample", kind: "feedback", path: indexPath },
  ],
};

async function registerImage(overrides: Record<string, unknown> = {}): Promise<void> {
  await writeFile(
    join(repo, indexPath),
    JSON.stringify({
      assets: [
        {
          id: "image-one",
          path: imagePath,
          mime_type: "image/png",
          sha256: digest(png),
          ...overrides,
        },
      ],
      items: [{ id: "feedback-example", owner: "sample" }],
    }),
  );
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "align-workflow-"));
  repo = join(directory, "repo");
  await mkdir(join(repo, ".work", "project"), { recursive: true });
  await mkdir(join(repo, ".work", "feedback"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
  await writeFile(
    join(repo, ".work", "project.yaml"),
    stringify({
      format: "align-workflow/v1",
      id: "sample",
      title: "Sample",
      mode: "files",
      root_node: "sample",
    }),
  );
  await writeFile(join(repo, ".work", "definition.yaml"), stringify(definition));
  await writeFile(join(repo, ".work", "nodes.yaml"), stringify({ nodes }));
  await writeFile(join(repo, ".work", "context.yaml"), stringify(context));
  await writeFile(join(repo, docPath), "# Design\n");
  await writeFile(join(repo, imagePath), png);
  await writeFile(join(repo, "unregistered.md"), "Outside the context navigation");
  await registerImage();
  host = new RealHost({ stateDir: join(directory, "state") });
});

afterEach(async () => {
  await host?.close();
  await rm(directory, { recursive: true, force: true });
});

it("opens registered workflow data without initializing legacy files or manufacturing executions", async () => {
  const changes: string[] = [];
  host.subscribe((change) => changes.push(change.collection));
  expect((await host.openProject(repo)).dataMode).toBe("workflow");
  expect(changes).toContain("files");
  expect((await host.areas()).map((area) => [area.id, area.parentId])).toEqual([
    ["sample", null],
    ["core", "sample"],
    ["design", "core"],
    ["req-exact-id", "core"],
    ["bug-exact-id", "core"],
  ]);
  expect(await host.tasks()).toMatchObject([
    { id: "task-exact-id", areaId: "design", parentId: null, status: "done" },
  ]);
  expect((await host.contextResources()).map((resource) => resource.path)).toEqual([
    docPath,
    indexPath,
  ]);
  const tables = await host.tables();
  expect(tables[0]?.rows).toMatchObject([
    { id: "req-exact-id", values: { source: "feedback-example", status: "draft" } },
  ]);
  expect(tables[1]?.rows).toMatchObject([{ id: "bug-exact-id", values: { status: "blocked" } }]);
  expect(await host.agents()).toEqual([]);
  expect(await host.runs()).toEqual([]);
  const before = await readFile(join(repo, ".work", "nodes.yaml"), "utf8");
  for (const operation of [
    () => host.dispatch("task-exact-id"),
    () => host.writeFile(".align/tasks.csv", "unsupported"),
  ])
    await expect(operation()).rejects.toThrow();
  expect(await readFile(join(repo, ".work", "nodes.yaml"), "utf8")).toBe(before);
  await host.writeFile(docPath, "# Updated design\n");
  expect(await host.readFile(docPath)).toBe("# Updated design\n");
  expect(existsSync(join(repo, ".align"))).toBe(false);
});

it("reads an explicit dev-server registration without executing its package script", async () => {
  const manifest = "package.json";
  await writeFile(join(repo, manifest), JSON.stringify({ scripts: { dev: "vite" } }));
  await writeFile(
    join(repo, ".work", "context.yaml"),
    stringify({
      items: [
        {
          id: "site-dev",
          title: "Site dev server",
          owner: "core",
          kind: "component",
          state: "reference",
          path: manifest,
          preview: {
            kind: "dev-server",
            cwd: ".",
            script: "dev",
            runner: "pnpm",
            ready: "/health",
            timeout_ms: 12000,
            host_arg: "--host",
            port_arg: "--port",
          },
        },
      ],
      collections: context.collections,
    }),
  );
  await host.openProject(repo);
  expect((await host.contextResources())[0]?.preview).toEqual({
    kind: "dev-server",
    cwd: ".",
    script: "dev",
    runner: "pnpm",
    readyPath: "/health",
    timeoutMs: 12000,
    hostArg: "--host",
    portArg: "--port",
  });
  expect(await host.runs()).toEqual([]);
});

it("serves only registered images with matching integrity, MIME, size and contained real paths", async () => {
  await host.openProject(repo);
  expect(await host.readContextAsset(imagePath)).toBe(
    "data:image/png;base64," + png.toString("base64"),
  );
  await expect(host.readContextAsset("unregistered.md")).rejects.toThrow();
  await expect(host.readContextAsset("../outside.png")).rejects.toThrow();
  await registerImage({ sha256: "0".repeat(64) });
  await expect(host.readContextAsset(imagePath)).rejects.toThrow();
  await registerImage({ mime_type: "image/jpeg" });
  await expect(host.readContextAsset(imagePath)).rejects.toThrow();
  await registerImage({ size: png.length + 1 });
  await expect(host.readContextAsset(imagePath)).rejects.toThrow();
  const outside = join(directory, "outside.png");
  await writeFile(outside, png);
  await rm(join(repo, imagePath));
  await symlink(outside, join(repo, imagePath));
  await registerImage();
  await expect(host.readContextAsset(imagePath)).rejects.toThrow();
  await rm(join(repo, imagePath));
  await writeFile(join(repo, imagePath), Buffer.alloc(MAX_CONTEXT_IMAGE_BYTES + 1));
  await expect(host.readContextAsset(imagePath)).rejects.toThrow();
});

it("reads a registered document's relative image without exposing unreferenced or escaping files", async () => {
  await host.openProject(repo);
  const path = ".work/project/diagram image.png";
  await writeFile(join(repo, path), png);
  await expect(host.readContextAsset(path)).rejects.toThrow();
  await host.writeFile(docPath, "# Diagram\n\n![Diagram](diagram%20image.png)\n");
  expect(await host.readContextAsset(path)).toBe("data:image/png;base64," + png.toString("base64"));
  await host.writeFile(docPath, "# Diagram\n");
  await expect(host.readContextAsset(path)).rejects.toThrow();
  await host.writeFile(docPath, "![Diagram](<diagram image.png>)\n");
  const outside = join(directory, "private.png");
  await writeFile(outside, png);
  await rm(join(repo, path));
  await symlink(outside, join(repo, path));
  await expect(host.readContextAsset(path)).rejects.toThrow();
});

it("announces workflow file changes and reads the updated registration and nodes back", async () => {
  await host.openProject(repo);
  const changed: string[] = [];
  const off = host.subscribe((change) => changed.push(change.collection));
  await writeFile(
    join(repo, ".work", "context.yaml"),
    stringify({ ...context, items: [{ ...context.items[0], title: "Revised context" }] }),
  );
  await writeFile(
    join(repo, ".work", "nodes.yaml"),
    stringify({
      nodes: nodes.map((node) =>
        node.id === "core" ? { ...node, title: "Revised module" } : node,
      ),
    }),
  );
  await expect.poll(() => changed).toContain("files");
  expect(changed).toContain("areas");
  expect((await host.contextResources())[0]?.title).toBe("Revised context");
  expect((await host.areas())[1]?.title).toBe("Revised module");
  off();
});

it("refuses invalid workflow files instead of falling back to legacy initialization", async () => {
  await writeFile(join(repo, ".work", "project.yaml"), "format: unknown\n");
  await expect(host.openProject(repo)).rejects.toThrow();
  expect(existsSync(join(repo, ".align"))).toBe(false);
});

it("round-trips node edits, native states, owners and project names while preserving unrelated metadata", async () => {
  const original = await readNodes();
  const req = original.find((node) => node.id === "req-exact-id")!;
  req.outputs = ["design-document"];
  req.result = { revision: "kept" };
  req.metadata = { audit: { choice: "keep" }, fields: { opaque: "preserve" } };
  await writeFile(
    treeFile(),
    stringify({ nodes: original, unknown_tree_field: { preserved: true } }),
  );
  await host.openProject(repo);
  const project = await host.project();
  expect(project?.workTypes?.find((type) => type.id === "design")).toMatchObject({
    role: "work",
    label: "设计",
  });
  const area = await host.saveArea({
    ...areaInput("new-feature"),
    workType: "feature",
    workState: "ready",
    ownerLabel: "Owner One",
  });
  expect(area).toMatchObject({
    parentId: "core",
    workType: "feature",
    workState: "ready",
    ownerLabel: "Owner One",
  });
  const task = await host.createTask({
    title: "A concrete result",
    areaId: area.id,
    acceptance: "Check result",
    ownerLabel: "Owner Two",
  });
  expect(task).toMatchObject({
    areaId: area.id,
    parentId: null,
    workState: "draft",
    ownerLabel: "Owner Two",
  });
  await host.updateTask(task.id, {
    workState: "blocked",
    ownerLabel: "New owner",
    acceptance: "Revised result",
  });
  await Promise.all([
    host.saveRow("requirements", { id: req.id, values: { title: "Edited in table" } }),
    host.saveRow("requirements", {
      id: req.id,
      values: { assignee: "A human owner", status: "ready" },
    }),
  ]);
  const saved = (await readNodes()).find((node) => node.id === req.id)!;
  expect(saved).toMatchObject({
    title: "Edited in table",
    owner: "A human owner",
    state: "ready",
    inputs: ["feedback-example"],
    outputs: ["design-document"],
    result: { revision: "kept" },
    metadata: { audit: { choice: "keep" }, fields: { opaque: "preserve" } },
  });
  expect(
    (parse(await readFile(treeFile(), "utf8")) as Record<string, unknown>).unknown_tree_field,
  ).toEqual({ preserved: true });
  const root = (await host.areas()).find((item) => item.id === "sample")!;
  await host.saveArea({ ...root, title: "Renamed root" });
  expect((await host.project())?.name).toBe("Renamed root");
  await host.updateProject({ name: "Renamed project", checks: ["pnpm test"] });
  expect((await host.areas()).find((item) => item.id === "sample")?.title).toBe("Renamed project");
  expect(parse(await readFile(join(repo, ".work", "project.yaml"), "utf8"))).toMatchObject({
    title: "Renamed project",
    mode: "files",
    checks: ["pnpm test"],
  });
  await host.close();
  host = new RealHost({ stateDir: join(directory, "second-state") });
  await host.openProject(repo);
  expect((await host.tasks()).find((item) => item.id === task.id)).toMatchObject({
    workState: "blocked",
    ownerLabel: "New owner",
    acceptance: "Revised result",
  });
  await host.deleteTask(task.id);
  await host.deleteArea(area.id);
  expect((await readNodes()).some((node) => [task.id, area.id].includes(node.id))).toBe(false);
  expect(existsSync(join(repo, ".align"))).toBe(false);
});

it("rejects invalid types, states and cyclic parents without changing the files", async () => {
  await host.openProject(repo);
  const child = await host.saveArea(areaInput("nested-module"));
  const core = (await host.areas()).find((area) => area.id === "core")!;
  const before = await readFile(treeFile(), "utf8");
  await expect(host.saveArea({ ...core, parentId: child.id })).rejects.toThrow();
  await expect(
    host.saveArea({ ...areaInput("wrong-type"), workType: "unknown" }),
  ).rejects.toThrow();
  await expect(host.updateTask("task-exact-id", { workState: "invented" })).rejects.toThrow();
  await expect(host.updateTask("task-exact-id", { parentId: "task-exact-id" })).rejects.toThrow();
  await expect(
    host.saveArea({ ...areaInput("bad-child"), parentId: "task-exact-id" }),
  ).rejects.toThrow();
  await expect(host.deleteArea("sample")).rejects.toThrow();
  expect(await readFile(treeFile(), "utf8")).toBe(before);
});

it("refuses deletion while a node has dependents or owns registered context", async () => {
  await host.openProject(repo);
  const leaf = await host.saveArea(areaInput("referenced-module"));
  const stored = await readNodes();
  stored.find((node) => node.id === "req-exact-id")!.affects = [leaf.id];
  stored.find((node) => node.id === "task-exact-id")!.depends_on = [leaf.id];
  await writeFile(treeFile(), stringify({ nodes: stored }));
  await expect(host.deleteArea(leaf.id)).rejects.toThrow();
  delete stored.find((node) => node.id === "req-exact-id")!.affects;
  delete stored.find((node) => node.id === "task-exact-id")!.depends_on;
  await writeFile(treeFile(), stringify({ nodes: stored }));
  await writeFile(
    join(repo, ".work", "context.yaml"),
    stringify({
      ...context,
      items: [
        ...context.items,
        { id: "owned-document", owner: leaf.id, title: "Owned", kind: "document", path: docPath },
      ],
    }),
  );
  await expect(host.deleteArea(leaf.id)).rejects.toThrow();
  expect((await readNodes()).some((node) => node.id === leaf.id)).toBe(true);
  expect(await readFile(join(repo, docPath), "utf8")).toBe("# Design\n");
});

it("deletes a channel with its subtree, strips references to it and keeps its files", async () => {
  const stored = await readNodes();
  stored.push(
    { id: "doomed", type: "module", title: "Doomed", parent: "core", state: "active" },
    { id: "doomed-task", type: "task", title: "Inner", parent: "doomed", state: "draft" },
  );
  stored.find((node) => node.id === "task-exact-id")!.depends_on = ["doomed-task"];
  stored.find((node) => node.id === "req-exact-id")!.affects = ["doomed"];
  stored.find((node) => node.id === "bug-exact-id")!.inputs = ["feedback-example", "doomed-doc"];
  await writeFile(treeFile(), stringify({ nodes: stored }));
  await writeFile(
    join(repo, ".work", "context.yaml"),
    stringify({
      ...context,
      items: [
        ...context.items,
        { id: "doomed-doc", owner: "doomed", title: "D", kind: "document", path: docPath },
      ],
    }),
  );
  await host.openProject(repo);
  await expect(host.deleteArea("doomed")).rejects.toThrow();
  await host.deleteArea("doomed", { withContents: true });
  const left = await readNodes();
  expect(left.map((node) => node.id)).not.toContain("doomed");
  expect(left.map((node) => node.id)).not.toContain("doomed-task");
  expect(left.find((node) => node.id === "task-exact-id")!.depends_on ?? []).toEqual([]);
  expect(left.find((node) => node.id === "req-exact-id")!.affects ?? []).toEqual([]);
  expect(left.find((node) => node.id === "bug-exact-id")!.inputs).toEqual(["feedback-example"]);
  expect(await readFile(join(repo, ".work", "context.yaml"), "utf8")).not.toContain("doomed-doc");
  expect(await readFile(join(repo, docPath), "utf8")).toBe("# Design\n");
  await expect(host.deleteArea("sample", { withContents: true })).rejects.toThrow();
});

it("writes native table dimensions and renames or removes only the affected custom values", async () => {
  const stored = await readNodes();
  stored.find((node) => node.id === "req-exact-id")!.metadata = {
    audit: { keep: true },
    fields: { opaque: "keep", priority: "高" },
  };
  await writeFile(treeFile(), stringify({ nodes: stored }));
  await host.openProject(repo);
  let table = (await host.tables()).find((item) => item.id === "requirements")!;
  expect(table.columns.find((entry) => entry.key === "status")).toMatchObject({
    type: "select",
    options: workStates,
    optionLabels: { draft: "待明确" },
  });
  expect(table.columns.some((entry) => entry.key === "state_label")).toBe(false);
  const custom: TableColumn = {
    key: "effort",
    label: "工作量",
    type: "select",
    options: ["small", "large"],
    optionLabels: { small: "少", large: "多" },
  };
  table = await host.saveTable({
    id: table.id,
    title: "需求工作表",
    columns: [...table.columns, custom],
  });
  await host.saveRow(table.id, {
    id: "req-exact-id",
    values: { effort: "small", assignee: "Visible owner", status: "ready" },
  });
  await expect(
    host.saveRow(table.id, { id: "req-exact-id", values: { source: "changed" } }),
  ).rejects.toThrow();
  await expect(
    host.saveRow(table.id, { id: "req-exact-id", values: { effort: "invalid" } }),
  ).rejects.toThrow();
  table = await host.saveTable({
    id: table.id,
    title: table.title,
    renames: { effort: "estimate" },
    columns: table.columns.map((entry) =>
      entry.key === "effort" ? { ...entry, key: "estimate", label: "估算" } : entry,
    ),
  });
  const renamed = table.rows.find((row) => row.id === "req-exact-id")!;
  expect(renamed.values).toMatchObject({
    estimate: "small",
    assignee: "Visible owner",
    status: "ready",
    source: "feedback-example",
  });
  const metadata = (await readNodes()).find((node) => node.id === "req-exact-id")!.metadata;
  expect(metadata).toEqual({
    audit: { keep: true },
    fields: { opaque: "keep", priority: "高", estimate: "small" },
  });
  expect(parse(await readFile(join(repo, ".work", "definition.yaml"), "utf8"))).toMatchObject({
    types: definition.types,
    tables: {
      requirements: {
        title: "需求工作表",
        columns: expect.arrayContaining([{ ...custom, key: "estimate", label: "估算" }]),
      },
    },
  });
  await host.saveTable({ id: table.id, title: table.title, columns: [] });
  table = (await host.tables()).find((item) => item.id === table.id)!;
  expect(table.columns.map((entry) => entry.key)).toEqual([
    "title",
    "status",
    "area",
    "assignee",
    "desc",
    "source",
    "task",
  ]);
  expect((await readNodes()).find((node) => node.id === "req-exact-id")!.metadata).toEqual({
    audit: { keep: true },
    fields: { opaque: "keep" },
  });
  await expect(
    host.saveTable({
      id: table.id,
      title: table.title,
      renames: { title: "renamed_title" },
      columns: table.columns.map((entry) =>
        entry.key === "title" ? { ...entry, key: "renamed_title" } : entry,
      ),
    }),
  ).rejects.toThrow();
});

it("creates table rows and explicitly converts a row to one reusable child task", async () => {
  await host.openProject(repo);
  const initialTasks = await host.tasks();
  const row = await host.saveRow("requirements", {
    values: { title: "Added in the grid", area: "core" },
  });
  expect(row.values.status).toBe("draft");
  await host.tables();
  expect(await host.tasks()).toEqual(initialTasks);
  const task = await host.rowToTask("requirements", row.id);
  expect(task).toMatchObject({ areaId: row.id, parentId: null, workType: "task" });
  expect((await host.rowToTask("requirements", row.id)).id).toBe(task.id);
  const child = await host.createTask({ title: "A subtask", areaId: row.id, parentId: task.id });
  expect(child).toMatchObject({ areaId: row.id, parentId: task.id });
  expect(
    (await host.tables())
      .find((table) => table.id === "requirements")
      ?.rows.find((item) => item.id === row.id)?.values.task,
  ).toBe(task.id);
  await expect(host.deleteRow("requirements", row.id)).rejects.toThrow();
  await host.deleteTask(child.id);
  await host.deleteTask(task.id);
  await host.deleteRow("requirements", row.id);
  expect((await readNodes()).some((node) => [row.id, task.id, child.id].includes(node.id))).toBe(
    false,
  );
});

it("rejects stale file requests after switching to a project with the same document path", async () => {
  await host.openProject(repo);
  const original = (await host.project())!.repoRoot;
  const other = join(directory, "other");
  await cp(repo, other, { recursive: true });
  await writeFile(join(other, docPath), "# Other project\n");
  await host.openProject(other);
  await expect(host.writeFile(docPath, "stale draft", original)).rejects.toThrow();
  await expect(host.readFile(docPath, original)).rejects.toThrow();
  await expect(host.saveArea(areaInput("late-node"), original)).rejects.toThrow();
  expect((await host.areas()).some((area) => area.id === "late-node")).toBe(false);
  expect(await readFile(join(repo, docPath), "utf8")).toBe("# Design\n");
  expect(await readFile(join(other, docPath), "utf8")).toBe("# Other project\n");
  const current = (await host.project())!.repoRoot;
  await host.writeFile(docPath, "# Current draft\n", current);
  expect(await host.readFile(docPath, current)).toBe("# Current draft\n");
  await host.openProject(repo);
  await host.writeFile(docPath, "# Preserved draft\n", original);
  expect(await host.readFile(docPath, original)).toBe("# Preserved draft\n");
  expect(await readFile(join(other, docPath), "utf8")).toBe("# Current draft\n");
});
