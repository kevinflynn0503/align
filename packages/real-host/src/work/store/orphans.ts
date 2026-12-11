import type { ProcessRow } from "./persist.js";

/**
 * Agent processes are spawned into their own process group and registered in
 * the `process` table. When a Host dies the group survives it, so the next
 * Host sweeps whatever the previous generation left behind (32 §4.5).
 *
 * The recorded PGID is not by itself a safe signal target: the previous
 * generation's leader may long since have exited and the OS handed its number
 * to an unrelated process group of the user's. So a row only earns a signal
 * when the live group's leader still carries the start time the row recorded;
 * everything else is dropped from the table unsignalled.
 */

/** The slice of the state database a sweep touches. `StateDb` satisfies it. */
export interface ProcessRows {
  processes(): readonly ProcessRow[];
  removeProcess(pgid: number): void;
}

export interface SweepResult {
  /** Process groups that were verified as ours, still alive, and signalled. */
  readonly killed: readonly number[];
  /** Runs those groups belonged to; none of them is still executing. */
  readonly runIds: readonly string[];
  /**
   * Recorded groups whose leader identity did not match the row, or could not
   * be sampled at all. Never signalled; their rows are still removed, because a
   * PGID we cannot prove is ours will not become provable later.
   */
  readonly unverified: readonly number[];
}

/**
 * Samples every live member of a process group, pid -> `ps` lstart. The work
 * context may not reach into runtime, so the Host passes the runtime's one ps
 * parser (`sampleGroupIdentity`) in; a throw means no identity evidence.
 */
export type GroupSampler = (pgid: number) => ReadonlyMap<number, string>;

/**
 * How far a recorded registration time may sit after the leader's own start.
 * The `process` row is written from the Host's clock inside the same
 * registration that follows `spawn`, so the gap is sub-second in practice; ps
 * truncates `lstart` to whole seconds, which can only move the sampled start
 * further back. A tight window means a recycled PGID is refused rather than
 * signalled — leaking an unverifiable group is the cheaper error.
 */
const IDENTITY_WINDOW_MS = 5000;

/**
 * Whether a live group is still the one a previous Host generation recorded,
 * for a PGID with no surviving `ChildProcess` handle to lease. `members` comes
 * from the injected sampler, `startedAt` from the `process` row. A reaped
 * leader is unverifiable: the survivors carry their own start times, and none
 * of them proves the group was not handed to an unrelated process since.
 */
function groupLeaderMatchesRecord(
  members: ReadonlyMap<number, string>,
  pgid: number,
  startedAt: string,
  windowMs = IDENTITY_WINDOW_MS,
): boolean {
  const identity = members.get(pgid);
  if (identity === undefined) return false;
  const leader = Date.parse(identity);
  const recorded = Date.parse(startedAt);
  if (Number.isNaN(leader) || Number.isNaN(recorded)) return false;
  // ps rounds down, so the sampled start may read up to a second early.
  return recorded - leader >= -1000 && recorded - leader <= windowMs;
}

const alive = (pgid: number): boolean => {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

const signal = (pgid: number, sig: NodeJS.Signals): void => {
  try {
    process.kill(-pgid, sig);
  } catch {
    // Already gone, or not ours to kill.
  }
};

/** True only while the live group still answers to the identity `row` recorded. */
function verified(row: ProcessRow, sample: GroupSampler): "ours" | "gone" | "unverifiable" {
  let members: ReadonlyMap<number, string>;
  try {
    members = sample(row.pgid);
  } catch {
    // No identity evidence available, so no proof this PGID is still ours.
    return "unverifiable";
  }
  if (members.size === 0) return "gone";
  return groupLeaderMatchesRecord(members, row.pgid, row.startedAt) ? "ours" : "unverifiable";
}

/**
 * SIGTERM every registered group whose identity still matches its row, SIGKILL
 * what is still there after the grace period. `sample` is the ps identity
 * sampler the Host injects; tests inject their own so the comparison is exercised without ps.
 */
export async function sweepOrphans(
  db: ProcessRows,
  graceMs: number | undefined,
  sample: GroupSampler,
): Promise<SweepResult> {
  const rows = db.processes();
  const runIds = new Set<string>();
  const signalled: number[] = [];
  const unverified: number[] = [];
  for (const row of rows) {
    if (row.runId) runIds.add(row.runId);
    // Never signal the group this Host itself belongs to.
    if (row.pgid === process.pid || !alive(row.pgid)) continue;
    const identity = verified(row, sample);
    if (identity === "gone") continue;
    if (identity === "unverifiable") {
      unverified.push(row.pgid);
      continue;
    }
    signal(row.pgid, "SIGTERM");
    signalled.push(row.pgid);
  }
  const pending = [...signalled];
  const deadline = Date.now() + (graceMs ?? 5000);
  while (pending.length && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
    for (let i = pending.length - 1; i >= 0; i--) if (!alive(pending[i]!)) pending.splice(i, 1);
  }
  // A group that outlived SIGTERM is re-checked: escalating to SIGKILL against
  // a number that changed hands during the grace period is the same mistake.
  for (const pgid of pending) {
    const row = rows.find((candidate) => candidate.pgid === pgid)!;
    if (verified(row, sample) === "ours") signal(pgid, "SIGKILL");
    else process.emitWarning(`Process group ${pgid} changed identity during the sweep; not killed`);
  }
  for (const row of rows) db.removeProcess(row.pgid);
  return { killed: signalled, runIds: [...runIds], unverified };
}
