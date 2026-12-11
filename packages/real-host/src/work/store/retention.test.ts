import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { applyRetention, runsDirUsage } from "./retention.js";

/**
 * Retention is judged by what is left on disk afterwards: the newest Runs,
 * every live Run, and merged Runs without their stdout.
 */

const NOW = new Date("2026-09-05T12:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

let runsDir: string;

/** A Run directory whose age comes from `events.jsonl`, or from mtime when absent. */
function run(id: string, at: Date, opts: { events?: boolean; stdout?: string } = {}): string {
  const dir = join(runsDir, id);
  mkdirSync(join(dir, "config"), { recursive: true });
  writeFileSync(join(dir, "stdout.log"), opts.stdout ?? `${id} output\n`);
  if (opts.events !== false) {
    const lines = [
      { kind: "status", at: daysAgo(400).toISOString(), outcome: "running" },
      { kind: "status", at: at.toISOString(), outcome: "done" },
    ];
    writeFileSync(join(dir, "events.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  }
  utimesSync(dir, at, at);
  return dir;
}

beforeEach(() => {
  runsDir = join(mkdtempSync(join(tmpdir(), "align-retention-")), "runs");
  mkdirSync(runsDir);
});

afterEach(() => {
  rmSync(join(runsDir, ".."), { recursive: true, force: true });
});

describe("applyRetention", () => {
  it("drops the oldest Runs beyond keepRuns and anything past keepDays, never a live Run", async () => {
    run("r-ancient", daysAgo(120));
    run("r-old", daysAgo(10));
    run("r-live", daysAgo(200), { events: false });
    run("r-mid", daysAgo(5));
    run("r-new", daysAgo(1));

    const result = await applyRetention({
      runsDir,
      keepRuns: 3,
      keepDays: 90,
      liveRunIds: ["r-live"],
      now: NOW,
    });

    expect(result.removed).toEqual(["r-ancient", "r-old"]);
    expect(result.trimmed).toEqual([]);
    expect(existsSync(join(runsDir, "r-live"))).toBe(true);
    expect(existsSync(join(runsDir, "r-mid"))).toBe(true);
    expect(existsSync(join(runsDir, "r-new"))).toBe(true);
    expect(existsSync(join(runsDir, "r-old"))).toBe(false);
  });

  it("trims stdout.log from merged Runs it keeps and leaves the events file", async () => {
    run("r-merged", daysAgo(2));
    run("r-kept", daysAgo(1));
    run("r-merged-gone", daysAgo(100));

    const result = await applyRetention({
      runsDir,
      mergedRunIds: ["r-merged", "r-merged-gone", "r-unknown"],
      now: NOW,
    });

    expect(result).toEqual({ removed: ["r-merged-gone"], trimmed: ["r-merged"] });
    expect(existsSync(join(runsDir, "r-merged", "stdout.log"))).toBe(false);
    expect(existsSync(join(runsDir, "r-merged", "events.jsonl"))).toBe(true);
    expect(existsSync(join(runsDir, "r-kept", "stdout.log"))).toBe(true);

    // A second pass has nothing left to trim.
    const again = await applyRetention({ runsDir, mergedRunIds: ["r-merged"], now: NOW });
    expect(again).toEqual({ removed: [], trimmed: [] });
  });

  it("uses the last event's timestamp over a misleading directory mtime", async () => {
    const dir = run("r-touched", daysAgo(1));
    utimesSync(dir, daysAgo(300), daysAgo(300));
    const stale = run("r-stale", daysAgo(1), { events: false });
    utimesSync(stale, daysAgo(300), daysAgo(300));

    const result = await applyRetention({ runsDir, now: NOW });
    expect(result.removed).toEqual(["r-stale"]);
  });

  it("copes with a missing runs directory", async () => {
    const missing = join(runsDir, "nope");
    expect(await applyRetention({ runsDir: missing, now: NOW })).toEqual({
      removed: [],
      trimmed: [],
    });
    expect(await runsDirUsage(missing)).toEqual({ bytes: 0, runs: 0 });
  });
});

describe("runsDirUsage", () => {
  it("counts Run directories and the bytes inside them", async () => {
    run("r-a", daysAgo(1), { stdout: "x".repeat(1000), events: false });
    run("r-b", daysAgo(1), { stdout: "y".repeat(500), events: false });
    writeFileSync(join(runsDir, "stray.txt"), "not a run");

    const usage = await runsDirUsage(runsDir);
    expect(usage.runs).toBe(2);
    expect(usage.bytes).toBe(1500);
  });
});
