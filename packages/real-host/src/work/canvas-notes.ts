import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import type { ProjectContentFiles } from "./project-content.js";
import type { WorkflowFiles } from "./workflow.js";

const OWN_CANVAS = /^\.work\/canvas\/[^/]+\.excalidraw\.json$/;

/**
 * Canvases are hand-drawn notes, not project context. A canvas the Host once registered as
 * context (`.work/canvas/*.excalidraw.json`) moves into the notes — same drawing, a stable id
 * from its old path — and its registration is dropped. Each step is safe to repeat, so a run
 * that stopped halfway finishes on the next open. Canvases registered from elsewhere in the
 * repository are the repository's files and stay registered.
 */
export async function migrateContextCanvases(
  work: WorkflowFiles,
  content: ProjectContentFiles,
  root: string,
): Promise<number> {
  let moved = 0;
  for (const resource of await work.contextResources()) {
    if (resource.kind !== "canvas" || !OWN_CANVAS.test(resource.path)) continue;
    let scene: string;
    try {
      scene = await readFile(join(root, resource.path), "utf8");
    } catch {
      continue; // a registration whose file is gone has nothing to move
    }
    const id = `canvas-${createHash("sha256").update(resource.path).digest("hex").slice(0, 12)}`;
    await content.adoptCanvas(id, resource.title, scene);
    await work.unregisterContext(resource.id);
    await rm(join(root, resource.path), { force: true });
    moved += 1;
  }
  return moved;
}
