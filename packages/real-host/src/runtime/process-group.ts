import { execFileSync, type ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { RotatingLog } from "./rotating-log.js";
import type { ProcessRegistry } from "./types.js";

interface GroupLease {
  readonly pid: number;
  grouped: boolean;
  members: Map<number, string>;
  retired: boolean;
  closed: boolean;
  failure?: Error;
  ending?: Promise<void>;
  release?: () => void;
}

const groups = new WeakMap<ChildProcess, GroupLease>();
type Registration = {
  readonly processes?: ProcessRegistry;
  readonly runId?: string | undefined;
};

/** Register immediately after spawn, before the leader can be reaped. */
export function registerSessionProcess(child: ChildProcess, options: Registration = {}): void {
  const pid = child.pid;
  if (!pid) return;
  const existing = groups.get(child);
  if (existing) {
    recordProcess(existing, options);
    if (existing.failure) throw existing.failure;
    return;
  }
  if (child.exitCode !== null || child.signalCode !== null)
    throw new Error(`Cannot establish ownership of exited process group ${pid}`);
  const lease: GroupLease = {
    pid,
    grouped: process.platform !== "win32",
    members: new Map(),
    retired: false,
    closed: false,
  };
  groups.set(child, lease);
  child.once("exit", () => {
    if (!lease.grouped || lease.retired || lease.failure) return;
    try {
      // The leader was owned until this exit. Carry surviving member identities
      // across reaping; a newly reused leader must never establish a new lease.
      const remaining = sampleGroupIdentity(pid);
      if (remaining.has(pid) && remaining.get(pid) !== lease.members.get(pid))
        throw new Error(`Process group ${pid} changed identity at leader exit`);
      lease.members = remaining;
      lease.retired = remaining.size === 0;
    } catch (error) {
      lease.failure = error instanceof Error ? error : new Error(String(error));
    }
  });
  child.once("close", () => {
    lease.closed = true;
    // Transport close alone does not prove a detached descendant has stopped.
    void endGroup(child).catch((error: unknown) => {
      process.emitWarning(`Process group ${pid} cleanup failed: ${String(error)}`);
    });
  });
  // Initial sampling can fail before the adapter attaches its own error handler.
  child.once("error", (error) => {
    lease.failure ??= error;
  });
  try {
    recordProcess(lease, options);
    if (lease.grouped) {
      lease.members = sampleGroupIdentity(pid);
      lease.grouped = lease.members.size > 0;
    }
  } catch (cause) {
    lease.failure = new Error(`Cannot establish process group identity for ${pid}`, { cause });
    // This live ChildProcess handle is ours; an unverified PGID is not a safe
    // signal target. Keep its registry record for diagnosis of possible children.
    try {
      child.kill("SIGKILL");
    } catch (error) {
      lease.failure = new AggregateError([lease.failure, error], `Cannot stop process ${pid}`);
    }
    throw lease.failure;
  }
}

function recordProcess(lease: GroupLease, options: Registration): void {
  if (options.processes && options.runId && !lease.release && !lease.closed) {
    options.processes.registerProcess(lease.pid, options.runId);
    lease.release = () => options.processes!.releaseProcess(lease.pid);
  }
}

/**
 * The one ps parser: every live, non-zombie member of `pgid` mapped to its
 * `lstart`. POSIX ps identities are second-resolution on macOS, not unforgeable
 * handles. Exported so the cross-restart orphan sweep verifies identity through
 * this sampler instead of growing a second one.
 */
export function sampleGroupIdentity(pgid: number): Map<number, string> {
  const output = execFileSync("/bin/ps", ["-axo", "pid=,pgid=,stat=,lstart="], {
    encoding: "utf8",
    timeout: 2000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const members = new Map<number, string>();
  for (const line of output.split("\n")) {
    const fields = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(line);
    if (fields && Number(fields[2]) === pgid && !fields[3]!.includes("Z"))
      members.set(Number(fields[1]), fields[4]!);
  }
  return members;
}

function leaseFor(child: ChildProcess): GroupLease | undefined {
  if (!child.pid) return undefined;
  if (!groups.has(child)) registerSessionProcess(child);
  return groups.get(child);
}

function verifyGroup(lease: GroupLease): boolean {
  if (lease.failure) throw lease.failure;
  if (lease.retired) return false;
  const current = sampleGroupIdentity(lease.pid);
  if (current.size === 0) {
    lease.retired = true;
    return false;
  }
  if (![...current].some(([pid, identity]) => lease.members.get(pid) === identity))
    throw new Error(`Cannot verify ownership of process group ${lease.pid}; refusing to signal`);
  lease.members = current;
  return true;
}

/**
 * The process plumbing every runtime that spawns a CLI shares: each child is
 * its own process group (so one signal reaches the shell commands it started),
 * the group is written down while it lives (32 §4.5 orphan sweep) and its raw
 * stdout/stderr are teed into the Run directory (§10.3).
 */

export interface ChildLogs {
  readonly stdout: RotatingLog;
  readonly stderr: RotatingLog;
}

/** `runs/<id>/{stdout,stderr}.log`, or `null` when the directory is unusable. */
export function openLogs(dir: string | undefined): ChildLogs | null {
  if (!dir) return null;
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    return null;
  }
  return {
    stdout: new RotatingLog(join(dir, "stdout.log")),
    stderr: new RotatingLog(join(dir, "stderr.log")),
  };
}

/**
 * Signals only a currently witnessed group, even after its leader exits.
 * A non-detached child / Windows child uses its live process handle instead.
 */
export function signalGroup(child: ChildProcess, signal: NodeJS.Signals): boolean {
  const lease = leaseFor(child);
  if (!lease || lease.retired) return false;
  if (!lease.grouped) {
    if (child.exitCode !== null || child.signalCode !== null) return false;
    return child.kill(signal);
  }
  return signalLeasedGroup(lease, signal);
}

function signalLeasedGroup(lease: GroupLease, signal: NodeJS.Signals): boolean {
  if (!verifyGroup(lease)) return false;
  try {
    process.kill(-lease.pid, signal);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH" && verifyGroup(lease)) throw error;
    lease.retired = true;
    return false;
  }
}

/** Ends a child: SIGTERM, then SIGKILL if it is still there after `graceMs`. */
export async function endGroup(child: ChildProcess, graceMs = 5000): Promise<void> {
  const lease = leaseFor(child);
  if (!lease) return;
  lease.ending ??= (async () => {
    signalGroup(child, "SIGTERM");
    if (!(await waitForGroup(child, lease, graceMs))) {
      signalGroup(child, "SIGKILL");
      if (!(await waitForGroup(child, lease, 1000)))
        throw new Error(`Process group ${lease.pid} did not stop after SIGKILL`);
    }
    if (!lease.closed) {
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          child.off("close", finish);
          resolve();
        };
        const timer = setTimeout(finish, 1000);
        child.once("close", finish);
      });
    }
    if (!lease.closed) throw new Error(`Process ${lease.pid} transport did not close`);
    lease.release?.();
    delete lease.release;
  })();
  return lease.ending;
}

async function waitForGroup(
  child: ChildProcess | undefined,
  lease: GroupLease,
  ms: number,
): Promise<boolean> {
  const deadline = Date.now() + ms;
  do {
    if (lease.failure) throw lease.failure;
    if (lease.retired) return true;
    if (!lease.grouped) {
      if (child && (child.exitCode !== null || child.signalCode !== null)) return true;
    } else {
      try {
        process.kill(-lease.pid, 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH" && verifyGroup(lease)) throw error;
        lease.retired = true;
        return true;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  // Zombies hold a PGID on some systems but cannot run. Inspect at the deadline
  // instead of executing ps for every poll or treating zombies as live work.
  return lease.grouped ? !verifyGroup(lease) : lease.closed;
}

/** Ownership reported by the trusted Go component; lifecycle signals still require a snapshot. */
export function registerNativeProcessGroup(
  pid: number,
  options: Registration,
  expectedLeaderIdentity?: string,
): { stop(): Promise<void> } {
  const members = sampleGroupIdentity(pid);
  if (expectedLeaderIdentity !== undefined && members.get(pid) !== expectedLeaderIdentity)
    throw new Error(`Process group ${pid} changed identity before registration`);
  const lease: GroupLease = {
    pid,
    grouped: true,
    members,
    retired: false,
    closed: false,
  };
  lease.retired = lease.members.size === 0;
  if (!lease.retired) recordProcess(lease, options);
  lease.closed = true;
  return {
    stop() {
      lease.ending ??= (async () => {
        signalLeasedGroup(lease, "SIGTERM");
        if (!(await waitForGroup(undefined, lease, 500))) {
          signalLeasedGroup(lease, "SIGKILL");
          if (!(await waitForGroup(undefined, lease, 1000)))
            throw new Error(`Native process group ${pid} did not stop`);
        }
        lease.release?.();
        delete lease.release;
      })();
      return lease.ending;
    },
  };
}
