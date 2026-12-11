import { type Dirent } from "node:fs";
import { open, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

/**
 * Run-directory retention (docs/product/32 §10.3): a project keeps its most
 * recent 200 Runs or 90 days, whichever prunes less; a Run whose changes have
 * been merged loses its `stdout.log` first, since the events file already
 * holds the story. Live Runs are never touched — their directories are being
 * written to.
 */

export interface RetentionOptions {
  readonly runsDir: string;
  readonly keepRuns?: number;
  readonly keepDays?: number;
  readonly liveRunIds?: Iterable<string>;
  readonly mergedRunIds?: Iterable<string>;
  readonly now?: Date;
}

export interface RetentionResult {
  /** Run ids whose directories were deleted, oldest first. */
  readonly removed: string[];
  /** Run ids that kept their directory but lost `stdout.log`. */
  readonly trimmed: string[];
}

export interface RunsDirUsage {
  readonly bytes: number;
  readonly runs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** How much of the tail of `events.jsonl` is read to find the last timestamp. */
const TAIL_BYTES = 8192;

interface RunEntry {
  readonly id: string;
  readonly dir: string;
  readonly lastAt: number;
}

async function runDirs(runsDir: string): Promise<Dirent[]> {
  try {
    return (await readdir(runsDir, { withFileTypes: true })).filter((e) => e.isDirectory());
  } catch {
    return [];
  }
}

/** The `at` of the last event line, when there is one that parses. */
async function lastEventAt(file: string): Promise<number | null> {
  let handle;
  try {
    handle = await open(file, "r");
    const size = (await handle.stat()).size;
    const length = Math.min(size, TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    const lines = buffer
      .toString("utf8")
      .split("\n")
      .filter((line) => line.trim());
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const at = Date.parse((JSON.parse(lines[i]!) as { at?: string }).at ?? "");
        if (Number.isFinite(at)) return at;
      } catch {
        // A partial first line of the tail window is expected; keep looking.
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

async function describe(runsDir: string, id: string): Promise<RunEntry> {
  const dir = join(runsDir, id);
  const fromEvents = await lastEventAt(join(dir, "events.jsonl"));
  const lastAt =
    fromEvents ??
    (await stat(dir).then(
      (s) => s.mtimeMs,
      () => 0,
    ));
  return { id, dir, lastAt };
}

export async function applyRetention(options: RetentionOptions): Promise<RetentionResult> {
  const keepRuns = options.keepRuns ?? 200;
  const keepDays = options.keepDays ?? 90;
  const now = (options.now ?? new Date()).getTime();
  const live = new Set(options.liveRunIds ?? []);
  const merged = new Set(options.mergedRunIds ?? []);

  const entries = await Promise.all(
    (await runDirs(options.runsDir)).map((e) => describe(options.runsDir, e.name)),
  );
  entries.sort((a, b) => a.lastAt - b.lastAt);

  const candidates = entries.filter((e) => !live.has(e.id));
  const excess = Math.max(0, entries.length - keepRuns);
  const cutoff = now - keepDays * DAY_MS;
  const doomed = new Set<string>();
  candidates.slice(0, excess).forEach((e) => doomed.add(e.id));
  for (const e of candidates) if (e.lastAt < cutoff) doomed.add(e.id);

  const removed: string[] = [];
  const trimmed: string[] = [];
  for (const entry of candidates) {
    if (doomed.has(entry.id)) {
      await rm(entry.dir, { recursive: true, force: true });
      removed.push(entry.id);
    } else if (merged.has(entry.id)) {
      const log = join(entry.dir, "stdout.log");
      const existed = await stat(log).then(
        () => true,
        () => false,
      );
      if (existed) {
        await rm(log, { force: true });
        trimmed.push(entry.id);
      }
    }
  }
  return { removed, trimmed };
}

async function sizeOfTree(path: string): Promise<number> {
  const info = await stat(path).catch(() => null);
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  const children = await readdir(path).catch(() => [] as string[]);
  const sizes = await Promise.all(children.map((name) => sizeOfTree(join(path, name))));
  return sizes.reduce((sum, n) => sum + n, 0);
}

/** What the settings page shows next to "clean up": bytes on disk and Run count. */
export async function runsDirUsage(runsDir: string): Promise<RunsDirUsage> {
  const dirs = await runDirs(runsDir);
  const sizes = await Promise.all(dirs.map((e) => sizeOfTree(join(runsDir, e.name))));
  return { bytes: sizes.reduce((sum, n) => sum + n, 0), runs: dirs.length };
}
