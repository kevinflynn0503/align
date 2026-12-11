import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * One directory per Run (docs/product/32 §10.3):
 * `runs/<run-id>/{stdout.log, stderr.log, events.jsonl, config/}`.
 * `events.jsonl` is the untrimmed original; the `event` table is its index.
 */

export function runDir(storeDir: string, runId: string): string {
  return join(storeDir, "runs", runId);
}

export function ensureRunDir(storeDir: string, runId: string): string {
  const dir = runDir(storeDir, runId);
  mkdirSync(join(dir, "config"), { recursive: true });
  return dir;
}

export function appendEventLine(storeDir: string, runId: string, line: string): void {
  try {
    appendFileSync(join(ensureRunDir(storeDir, runId), "events.jsonl"), `${line}\n`);
  } catch {
    // A Run without its log directory still runs; the database keeps the event.
  }
}

/**
 * An append-only log file that starts over when it gets too big. Truncating
 * keeps the newest output, which is the part anyone reads.
 */
