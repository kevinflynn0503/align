import type { Collection } from "@align/contracts";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { type CoreDeps, now } from "./deps.js";
import { withWorkWrite } from "./files/write-queue.js";
import { atomicReplace } from "./workflow-store.js";
import { safePath } from "./paths.js";

/*
 * A coordinator writes straight into `.work/` (32 §8.2). Every such write
 * leaves two traces: a `system` message on the Run that made it, and a change
 * record next to the project's runtime state — the files it touched, as they
 * were and as they became. `revertChange` plays the "before" side back, which
 * is what the 撤销 button on the message does.
 *
 * The records live under `<projectDir>/changes/<id>.json`, never in the
 * repository: they are runtime state (AGENTS.md), and the repository already
 * has git for the same job.
 */

/** Which coordinator command made the change; the UI only ever displays the note. */
export type AlignChangeKind = "task.create" | "task.update" | "task.dispatch" | "area.create";

export interface AlignChangeFile {
  /** Repo-relative path. */
  readonly path: string;
  /** Contents before the write; `null` when the file did not exist. */
  readonly before: string | null;
  readonly after: string | null;
}

export interface AlignChange {
  readonly id: string;
  readonly at: string;
  readonly runId: string;
  readonly kind: AlignChangeKind;
  readonly files: readonly AlignChangeFile[];
}

export interface ChangeRequest {
  readonly runId: string;
  readonly kind: AlignChangeKind;
  /** Repo-relative files the mutation may rewrite. */
  readonly paths: readonly string[];
}

const dirOf = (deps: CoreDeps) => join(deps.store.dir, "changes");

async function snapshot(deps: CoreDeps, path: string): Promise<string | null> {
  return readFile(safePath(deps, path), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
}

/**
 * Runs one coordinator-level mutation as a recorded change: the files are read
 * before and after, the record is written, and `note(result)` lands on the Run
 * as a `system` message carrying the change id. A failure to record is not a
 * failure to write — the mutation has already happened by then.
 */
export async function recordChange<T>(
  deps: CoreDeps,
  request: ChangeRequest,
  work: () => Promise<T>,
  note: (result: T) => string,
): Promise<T> {
  return withWorkWrite(deps.project().repoRoot, async () => {
    const before = new Map<string, string | null>();
    for (const path of request.paths) before.set(path, await snapshot(deps, path));
    const result = await work();
    const change: AlignChange = {
      id: `chg-${randomUUID().slice(0, 8)}`,
      at: now(),
      runId: request.runId,
      kind: request.kind,
      files: await Promise.all(
        request.paths.map(async (path) => ({
          path,
          before: before.get(path) ?? null,
          after: await snapshot(deps, path),
        })),
      ),
    };
    // No record, no undo: the message says what happened either way, but it only
    // offers to take it back when there is something to take it back from.
    const saved = await write(deps, change).then(
      () => true,
      () => false,
    );
    deps.store.push(request.runId, {
      kind: "message",
      at: now(),
      role: "system",
      text: note(result),
      ...(saved ? { changeId: change.id } : {}),
    });
    return result;
  });
}

async function write(deps: CoreDeps, change: AlignChange): Promise<void> {
  const dir = dirOf(deps);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${change.id}.json`), `${JSON.stringify(change, null, 2)}\n`);
}

export async function readChange(deps: CoreDeps, changeId: string): Promise<AlignChange> {
  const raw = await readFile(join(dirOf(deps), `${changeId}.json`), "utf8").catch(() => null);
  if (!raw) throw new Error(deps.text().errors.unknownChange(changeId));
  return JSON.parse(raw) as AlignChange;
}

/** Which collections the UI must refetch after a `.work/` file went back. */
function collectionsOf(path: string): readonly Collection[] {
  if (path === ".work/nodes.yaml") return ["areas", "tasks", "tables"];
  if (path === ".work/agents.yaml") return ["agents"];
  if (path === ".work/annotations.yaml") return ["annotations"];
  if (path === ".work/definition.yaml") return ["project", "tables"];
  if (path === ".work/context.yaml") return ["files"];
  if (path === ".work/project.yaml") return ["project"];
  return path.startsWith(".work/understanding/") ? ["understanding"] : ["files"];
}

/**
 * Undo one recorded change: every file goes back to its `before`, and a file
 * that did not exist is removed again.
 */
export async function revertChange(deps: CoreDeps, changeId: string): Promise<void> {
  const change = await readChange(deps, changeId);
  const touched = new Set<Collection>();
  await withWorkWrite(deps.project().repoRoot, async () => {
    const files = change.files.filter((file) => file.before !== file.after);
    // Reject the whole undo before changing any file when another edit followed it.
    for (const file of files)
      if ((await snapshot(deps, file.path)) !== file.after)
        throw new Error("CHANGE_CONTENT_CONFLICT");
    for (const file of files) {
      if ((await snapshot(deps, file.path)) !== file.after)
        throw new Error("CHANGE_CONTENT_CONFLICT");
      const full = safePath(deps, file.path);
      if (file.before === null) await rm(full);
      else await atomicReplace(full, file.before);
      if ((await snapshot(deps, file.path)) !== file.before)
        throw new Error("CHANGE_READBACK_CONFLICT");
      for (const collection of collectionsOf(file.path)) touched.add(collection);
    }
  });
  for (const collection of touched) deps.emit({ collection });
  if (deps.store.runs.has(change.runId))
    deps.store.push(change.runId, {
      kind: "message",
      at: now(),
      role: "system",
      text: deps.text().events.changeReverted,
    });
}
