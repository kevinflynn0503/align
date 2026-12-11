import { spawn } from "node:child_process";
import { expect, test } from "vitest";

import { sweepOrphans, type ProcessRows } from "./orphans.js";

const alive = (pgid: number): boolean => {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** `ps -o lstart=` prints `Sat Sep 26 08:57:01 2026`, in the machine's own zone. */
const lstart = (at: string, shiftMs: number): string => {
  const d = new Date(Date.parse(at) + shiftMs);
  return `${d.toDateString().slice(0, 10)} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}`;
};

type Sampler = (pgid: number, startedAt: string) => ReadonlyMap<number, string>;

const leader =
  (shiftMs: number): Sampler =>
  (pgid, at) =>
    new Map([[pgid, lstart(at, shiftMs)]]);

test.each<[string, Sampler, boolean]>([
  ["signals a group whose leader still carries the recorded start", leader(-200), true],
  ["leaves a group whose leader started outside the recorded window", leader(-3_600_000), false],
  [
    "leaves a group whose leader was reaped, leaving only unrecorded members",
    (pgid, at) => new Map([[pgid + 1, lstart(at, 0)]]),
    false,
  ],
  [
    "leaves a group whose identity cannot be sampled",
    () => {
      throw new Error("Operation not permitted");
    },
    false,
  ],
])("%s", async (_name, sampler, expectSignal) => {
  const child = spawn("sleep", ["60"], { detached: true, stdio: "ignore" });
  child.unref();
  const pgid = child.pid!;
  const rows = [{ pgid, runId: "run-1", startedAt: new Date().toISOString() }];
  const removed: number[] = [];
  const db: ProcessRows = {
    processes: () => rows,
    removeProcess: (id) => void removed.push(id),
  };
  try {
    const result = await sweepOrphans(db, 500, (id) => sampler(id, rows[0]!.startedAt));
    expect(result.killed).toEqual(expectSignal ? [pgid] : []);
    expect(result.unverified).toEqual(expectSignal ? [] : [pgid]);
    expect(result.runIds).toEqual(["run-1"]);
    // The row goes either way: an unprovable PGID never becomes provable later.
    expect(removed).toEqual([pgid]);
    if (expectSignal) await expect.poll(() => alive(pgid)).toBe(false);
    else expect(alive(pgid)).toBe(true);
  } finally {
    try {
      process.kill(-pgid, "SIGKILL");
    } catch {
      // Already stopped by the sweep.
    }
  }
});
