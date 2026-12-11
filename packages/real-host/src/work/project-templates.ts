import { definitionViews, definitionNavigation } from "./template-definition.js";
import { tableViews } from "./workflow-tables.js";
import type { ProjectTemplate, ProjectTemplateOptions } from "@align/contracts";
import { workDefinitionDocument } from "@align/contracts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { object, records, text, validateWorkflow, type WorkflowState } from "./workflow-store.js";

const TEMPLATE_IDS = ["work-default", "research"] as const;

export function assertTemplateSelection(
  actual: { id?: unknown },
  options: ProjectTemplateOptions = {},
) {
  if (options?.templateId === undefined) return;
  if (!(TEMPLATE_IDS as readonly string[]).includes(options.templateId))
    throw new Error("Unknown project template: " + options.templateId);
  if (actual.id !== options.templateId)
    throw new Error(
      "PROJECT_TEMPLATE_MISMATCH: existing project keeps its template; explicit migration is required",
    );
}

export async function templateSeed(options: ProjectTemplateOptions = {}) {
  const id = options.templateId ?? "work-default";
  if (!(TEMPLATE_IDS as readonly string[]).includes(id))
    throw new Error("Unknown project template: " + id);
  const definitionText = await readTemplate(id, "definition.yaml");
  const definition = workDefinitionDocument(definitionText);
  const manifest = object(JSON.parse(await readTemplate(id, "template.json")));
  const version = text(manifest.version);
  if (!version || manifest.id !== id) throw new Error("Invalid template manifest: " + id);
  const collections = records(manifest.collections);
  for (const entry of collections)
    if (entry.kind !== "feedback" || !/^[a-z][a-z0-9-]*$/.test(text(entry.id)))
      throw new Error("Unsupported template collection");
  const state: WorkflowState = {
    config: {},
    definition,
    context: { collections },
    tree: {},
    rootId: "project",
    nodes: [{ id: "project", title: "Project", type: "project", state: "active" }],
    types: [],
    resources: [],
    contextItems: [],
    diagnostics: [],
  };
  validateWorkflow(state);
  definitionNavigation(state, definitionViews(state));
  tableViews(state);
  return { id, version, definitionText, definition, collections };
}

export async function projectTemplates(): Promise<readonly ProjectTemplate[]> {
  return Promise.all(
    TEMPLATE_IDS.map(async (id) => {
      const seed = await templateSeed({ templateId: id });
      return {
        id,
        version: seed.version,
        title: text(seed.definition.name),
        description: text(seed.definition.description),
        types: Object.values(object(seed.definition.types)).map((type) => text(object(type).label)),
        views: Object.values(object(seed.definition.views)).map((view) => text(object(view).label)),
        collections: seed.collections.map((entry) => text(entry.title)),
      };
    }),
  );
}

async function readTemplate(id: string, name: string): Promise<string> {
  const resources = process.env.ALIGN_RESOURCE_DIR?.trim();
  if (resources) {
    try {
      return await readFile(join(resources, "templates", id, name), "utf8");
    } catch {
      throw new Error(`Packaged Align workflow template ${id}/${name} is missing`);
    }
  }
  for (const file of [
    join(import.meta.dirname, "templates", id, name),
    join(import.meta.dirname, "..", "..", "..", "..", "resources", "templates", id, name),
  ]) {
    try {
      return await readFile(file, "utf8");
    } catch {
      /* Try the source resources in development. */
    }
  }
  throw new Error(`Align workflow template ${id}/${name} is missing`);
}
