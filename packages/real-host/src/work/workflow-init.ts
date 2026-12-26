import { mkdtemp, readFile, writeFile, rename, rm, mkdir, lstat } from "node:fs/promises";
import { basename, join } from "node:path";
import { parse, stringify } from "yaml";
import type { ProjectTemplateOptions } from "@align/contracts";
import { assertTemplateSelection, templateSeed } from "./project-templates.js";
import { object, text } from "./workflow-store.js";

const ID_START = /^[\p{L}\p{N}]/u;
const ID_REST = /[^\p{L}\p{N}_.:-]+/gu;

/** A node id the workflow validator accepts, derived from a directory name. */
export function workflowIdFor(name: string): string {
  let id = name.trim().replace(ID_REST, "-");
  while (id && !ID_START.test(id)) id = id.slice(1);
  return id || "project";
}

export async function initWorkflow(
  root: string,
  options: ProjectTemplateOptions = {},
): Promise<void> {
  const dir = join(root, ".work");
  const existing = await readFile(join(dir, "project.yaml"), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    },
  );
  if (existing !== null) {
    assertTemplateSelection(object(object(parse(existing)).template), options);
    return;
  }
  // Read every packaged resource before writing. Publish the complete directory in one rename.
  const seed = await templateSeed(options);
  if (
    await lstat(dir).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return false;
        throw error;
      },
    )
  )
    throw new Error("Incomplete workflow directory; preserve existing files before initializing");
  const temporary = await mkdtemp(join(root, ".work-init-"));
  const title = basename(root);
  const id = workflowIdFor(title);
  const at = new Date().toISOString();
  try {
    const files: [string, string][] = [
      ["definition.yaml", seed.definitionText],
      [
        "nodes.yaml",
        stringify({
          nodes: [{ id, type: "project", title, state: "active", created_at: at, updated_at: at }],
        }),
      ],
      [
        "context.yaml",
        stringify({
          items: [],
          collections: seed.collections.map((entry) => ({
            ...entry,
            owner: id,
            path: `.work/${text(entry.id)}/index.json`,
          })),
        }),
      ],
      [
        "project.yaml",
        stringify({
          format: "align-workflow/v1",
          id,
          title,
          mode: "files",
          template: { id: seed.id, version: seed.version },
          root_node: id,
          definition: "definition.yaml",
          nodes: "nodes.yaml",
          context: "context.yaml",
          ...(options.language ? { language: options.language } : {}),
        }),
      ],
    ];
    for (const collection of seed.collections) {
      await mkdir(join(temporary, text(collection.id), "assets"), { recursive: true });
      files.push([
        `${text(collection.id)}/index.json`,
        `${JSON.stringify({ schema: "align-feedback/v1", sources: [], assets: [], items: [] }, null, 2)}\n`,
      ]);
    }
    for (const [path, contents] of files)
      await writeFile(join(temporary, path), contents, { flag: "wx" });
    try {
      await rename(temporary, dir);
    } catch (error) {
      // Another Host may have published first; only the same requested template can join it.
      const actual = await readFile(join(dir, "project.yaml"), "utf8").catch(() => null);
      if (actual === null) throw error;
      assertTemplateSelection(object(object(parse(actual)).template), options);
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
