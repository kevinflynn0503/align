import { execFileSync } from "node:child_process";
import { registerNativeProcessGroup } from "../../runtime/process-group.js";
import type { RunStore } from "../../work/run-store.js";

interface Process {
  readonly pid: number;
  readonly ppid: number;
  readonly pgid: number;
  readonly identity: string;
}
function processes(): Map<number, Process> {
  const output = execFileSync("/bin/ps", ["-axo", "pid=,ppid=,pgid=,stat=,lstart="], {
    encoding: "utf8",
    timeout: 2000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const entries = new Map<number, Process>();
  for (const line of output.split("\n")) {
    const fields = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/u.exec(line);
    if (fields && !fields[4]!.includes("Z"))
      entries.set(Number(fields[1]), {
        pid: Number(fields[1]),
        ppid: Number(fields[2]),
        pgid: Number(fields[3]),
        identity: fields[5]!,
      });
  }
  return entries;
}

/** Host-owned leases survive death of the untrusted provider and outer MCP launcher. */
export class McpProcessLeases {
  private readonly leases = new Map<
    string,
    Map<number, { identity: string; stop(): Promise<void> }>
  >();
  private readonly closed = new Set<string>();
  constructor(private readonly store: RunStore) {}
  open(runId: string): void {
    this.closed.delete(runId);
  }
  register(runId: string, pid: number): void {
    if (
      process.platform === "win32" ||
      !Number.isSafeInteger(pid) ||
      pid <= 1 ||
      this.closed.has(runId)
    )
      throw new Error("MCP process lease is unavailable");
    const run = this.store.findPersistedRun(runId) ?? this.store.runs.get(runId);
    if (!run || !["running", "waiting_human"].includes(run.outcome))
      throw new Error("MCP execution has ended");
    const snapshot = processes(),
      worker = snapshot.get(pid);
    if (!worker || worker.pgid !== pid) throw new Error("MCP worker is not its own process group");
    const leased = new Set([...this.leases.values()].flatMap((groups) => [...groups.keys()]));
    const roots = this.store.liveProcessGroupsFor(runId).filter((row) => !leased.has(row.pgid));
    let ancestor = snapshot.get(worker.ppid),
      owned = false;
    const seen = new Set<number>([pid]);
    while (ancestor && !seen.has(ancestor.pid)) {
      seen.add(ancestor.pid);
      const row = roots.find((row) => row.pgid === ancestor!.pgid);
      const leader = row ? snapshot.get(row.pgid) : undefined;
      const gap = row && leader ? Date.parse(row.startedAt) - Date.parse(leader.identity) : NaN;
      if (leader && gap >= -1000 && gap <= 5000) {
        owned = true;
        break;
      }
      ancestor = snapshot.get(ancestor.ppid);
    }
    if (!owned) throw new Error("MCP worker is not descended from this execution");
    const groups =
      this.leases.get(runId) ?? new Map<number, { identity: string; stop(): Promise<void> }>();
    const existing = groups.get(pid);
    if (existing && existing.identity !== worker.identity)
      throw new Error("MCP process identity was reused");
    if (!existing)
      groups.set(pid, {
        identity: worker.identity,
        ...registerNativeProcessGroup(pid, { processes: this.store, runId }, worker.identity),
      });
    this.leases.set(runId, groups);
  }
  async release(runId: string): Promise<void> {
    this.closed.add(runId);
    const groups = this.leases.get(runId);
    if (!groups) return;
    const results = await Promise.allSettled(
      [...groups].map(async ([pid, lease]) => {
        await lease.stop();
        groups.delete(pid);
      }),
    );
    if (!groups.size) this.leases.delete(runId);
    const errors = results
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) => result.reason);
    if (errors.length)
      throw new AggregateError(errors, "MCP process cleanup could not be confirmed");
  }
  async releaseAll(): Promise<void> {
    const results = await Promise.allSettled(
      [...this.leases.keys()].map((runId) => this.release(runId)),
    );
    const errors = results
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) => result.reason);
    if (errors.length)
      throw new AggregateError(errors, "MCP process cleanup could not be confirmed");
  }
}
