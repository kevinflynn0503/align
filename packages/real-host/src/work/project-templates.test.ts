import { mkdtemp, readFile, writeFile, rm, readdir, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { parse, stringify } from "yaml";
import { WorkflowFiles } from "./workflow.js";
import { projectTemplates } from "./project-templates.js";

const roots: string[] = [];
async function root() {
  const path = await mkdtemp(join(tmpdir(), "align-template-"));
  roots.push(path);
  return path;
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

it("previews both templates without initializing a project and rejects unknown templates before writing", async () => {
  expect(
    (await projectTemplates()).map((template) => [template.id, template.collections.length]),
  ).toEqual([
    ["work-default", 1],
    ["research", 0],
  ]);
  const path = await root();
  await expect(WorkflowFiles.init(path, { templateId: "unknown" })).rejects.toThrow(
    "Unknown project template",
  );
  expect(await readdir(path)).toEqual([]);
});

it.each(["work-default", "research"])(
  "initializes %s, edits native states, reopens and never replaces its definition",
  async (templateId) => {
    const path = await root();
    const files = await WorkflowFiles.init(path, { templateId });
    const tables = await files.readTables();
    expect(tables.map((table) => table.id)).toEqual(
      templateId === "research" ? ["investigations", "experiments"] : ["requirements", "bugs"],
    );
    expect((await files.contextResources()).some((entry) => entry.kind === "feedback")).toBe(
      templateId !== "research",
    );
    expect((await readdir(join(path, ".work"))).includes("feedback")).toBe(
      templateId !== "research",
    );
    const table = tables[0]!;
    const state = table.columns.find((column) => column.key === "status")!.options![1]!;
    const row = await files.saveRow(table.id, {
      values: { title: "Evidence question", desc: "Original body" },
    });
    await files.saveRow(table.id, {
      id: row.id,
      values: { status: state, title: "Revised question" },
    });
    const before = await readFile(join(path, ".work/definition.yaml"), "utf8");
    await expect(
      WorkflowFiles.init(path, {
        templateId: templateId === "research" ? "work-default" : "research",
      }),
    ).rejects.toThrow("PROJECT_TEMPLATE_MISMATCH");
    const reopened = await WorkflowFiles.init(path, { templateId });
    expect(await readFile(join(path, ".work/definition.yaml"), "utf8")).toBe(before);
    expect((await reopened.readTables())[0]!.rows[0]).toMatchObject({
      id: row.id,
      values: { status: state, desc: "Original body", title: "Revised question" },
    });
    const config = await reopened.projectConfiguration();
    expect(config.definition.views.find((view) => view.id === "work")?.workModes).toEqual(
      templateId === "research" ? ["tree"] : ["tree", "board", "list", "table"],
    );
    expect(await readFile(join(path, ".work/definition.yaml"), "utf8")).toBe(before);
    const saved = await reopened.saveProjectNavigation({
      expectedRevision: config.navigation.revision,
      items: [...config.navigation.items].reverse(),
    });
    expect((await new WorkflowFiles(path).projectConfiguration()).navigation).toEqual(
      saved.navigation,
    );
    await expect(
      files.saveProjectNavigation({
        expectedRevision: config.navigation.revision,
        items: config.navigation.items,
      }),
    ).rejects.toThrow("PROJECT_NAVIGATION_CONFLICT");
  },
);

it("projects a third declared table and rejects invalid view bindings without losing records", async () => {
  const path = await root();
  const files = await WorkflowFiles.init(path, { templateId: "research" });
  const definitionPath = join(path, ".work/definition.yaml");
  const definition = parse(await readFile(definitionPath, "utf8"));
  definition.types.observation = {
    label: "Observation",
    role: "work",
    states: ["collected", "reviewed"],
    state_labels: { reviewed: "Verified evidence" },
    children: [],
  };
  definition.types.project.children.push("observation");
  definition.tables.observations = {
    title: "Evidence",
    node_type: "observation",
    columns: [{ key: "confidence", label: "Confidence", type: "text" }],
  };
  definition.views.observations = {
    source: "nodes",
    renderer: "table",
    table_id: "observations",
    types: ["observation"],
  };
  definition.navigation.push("view:observations");
  await writeFile(definitionPath, stringify(definition));
  const row = await files.saveRow("observations", {
    values: { title: "Observed", status: "reviewed", confidence: "high" },
  });
  await files.saveRow("investigations", { values: { title: "Another type" } });
  const table = (await files.readTables()).find((entry) => entry.id === "observations")!;
  expect(table.rows.map((entry) => entry.id)).toEqual([row.id]);
  expect(table.columns.find((entry) => entry.key === "status")?.optionLabels?.reviewed).toBe(
    "Verified evidence",
  );
  expect((await files.projectConfiguration()).navigation.items.at(-1)?.id).toBe(
    "view:observations",
  );
  const original = await readFile(join(path, ".work/nodes.yaml"), "utf8");
  await expect(
    files.saveRow("observations", { id: row.id, values: { status: "todo" } }),
  ).rejects.toThrow();
  expect(await readFile(join(path, ".work/nodes.yaml"), "utf8")).toBe(original);
  definition.views.observations.types = ["research"];
  await writeFile(definitionPath, stringify(definition));
  await expect(files.projectConfiguration()).rejects.toThrow("declared work type");
});

it("uses only the packaged resource directory for preview and initialization", async () => {
  const packaged = await root();
  await cp(
    new URL("../../../../resources/templates", import.meta.url),
    join(packaged, "templates"),
    { recursive: true },
  );
  vi.stubEnv("ALIGN_RESOURCE_DIR", packaged);
  try {
    expect((await projectTemplates()).map((entry) => entry.id)).toEqual([
      "work-default",
      "research",
    ]);
    const path = await root();
    expect(
      (await (await WorkflowFiles.init(path, { templateId: "research" })).readTables()).length,
    ).toBe(2);
    await rm(join(packaged, "templates/research/definition.yaml"));
    await expect(projectTemplates()).rejects.toThrow("Packaged Align workflow template");
    const empty = await root();
    await expect(WorkflowFiles.init(empty, { templateId: "research" })).rejects.toThrow(
      "Packaged Align workflow template",
    );
    expect(await readdir(empty)).toEqual([]);
  } finally {
    vi.unstubAllEnvs();
  }
});

it.each(["work-default", "research"])(
  "reads legacy member navigation in %s without rewriting it and saves only project items",
  async (templateId) => {
    const path = await root();
    const files = await WorkflowFiles.init(path, { templateId });
    const projectPath = join(path, ".work/project.yaml");
    const definitionPath = join(path, ".work/definition.yaml");
    const definition = parse(await readFile(definitionPath, "utf8"));
    expect(definition.navigation).not.toContain("agents");
    const initial = await files.projectConfiguration();
    const ordered = [...initial.navigation.items].reverse().map((item) => ({
      id: item.id,
      visible: item.id !== "notes",
    }));
    const config = parse(await readFile(projectPath, "utf8"));
    config.navigation = [{ id: "agents", visible: false }, ...ordered];
    const oldConfig = stringify(config);
    definition.navigation = ["agents", ...definition.navigation, "agents"];
    const oldDefinition = stringify(definition);
    await writeFile(projectPath, oldConfig);
    await writeFile(definitionPath, oldDefinition);
    const current = await new WorkflowFiles(path).projectConfiguration();
    expect(current.navigation.items.map(({ id, visible }) => ({ id, visible }))).toEqual(ordered);
    expect(await readFile(projectPath, "utf8")).toBe(oldConfig);
    expect(await readFile(definitionPath, "utf8")).toBe(oldDefinition);
    const saved = await files.saveProjectNavigation({
      expectedRevision: current.navigation.revision,
      items: ordered,
    });
    expect(parse(await readFile(projectPath, "utf8")).navigation).toEqual(ordered);
    expect(await readFile(definitionPath, "utf8")).toBe(oldDefinition);
    expect((await new WorkflowFiles(path).projectConfiguration()).navigation).toEqual(
      saved.navigation,
    );
    definition.navigation.push("unknown-page");
    await writeFile(definitionPath, stringify(definition));
    await expect(files.projectConfiguration()).rejects.toThrow("Unknown navigation target");
  },
);
