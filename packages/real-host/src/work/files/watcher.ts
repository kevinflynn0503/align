import { existsSync, type FSWatcher, readdirSync, watch } from "node:fs";
import { join } from "node:path";

/**
 * File watching for the project's `.work/` (docs/product/32 §9): when a
 * person, an Agent or git changes a project file, the Host turns it into a
 * `Change` and the UI refetches. A file event is a wake-up and nothing more
 * (AGENTS.md): `watchTree` names the path, the caller decides which collection
 * it feeds and reads the files again.
 *
 * There is no write fence here. The `.work/` watcher lets the Host's own writes
 * come back as a second, harmless refetch; the fence that suppressed them
 * belonged to the deleted `.align/` writer and had no production caller left.
 */

type PathListener = (absolutePath: string) => void;

/** `fs.watch` recursive where the platform has it; one watcher per directory elsewhere. */
export function watchTree(root: string, onPath: PathListener): () => void {
  try {
    const watcher = watch(root, { recursive: true }, (_event, filename) => {
      if (filename) onPath(join(root, filename.toString()));
    });
    watcher.on("error", () => undefined);
    return () => watcher.close();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM")
      throw error;
  }

  const watchers = new Map<string, FSWatcher>();
  const cover = (dir: string): void => {
    if (watchers.has(dir) || !existsSync(dir)) return;
    let watcher: FSWatcher;
    try {
      watcher = watch(dir, (_event, filename) => {
        if (filename) onPath(join(dir, filename.toString()));
        listSubdirs(dir).forEach(cover);
      });
    } catch {
      return;
    }
    watcher.on("error", () => {
      watcher.close();
      watchers.delete(dir);
    });
    watchers.set(dir, watcher);
    listSubdirs(dir).forEach(cover);
  };
  cover(root);
  return () => {
    for (const watcher of watchers.values()) watcher.close();
    watchers.clear();
  };
}

function listSubdirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(dir, entry.name));
  } catch {
    return [];
  }
}
