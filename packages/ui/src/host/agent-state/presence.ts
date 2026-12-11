// Derived from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7,
// Sources: packages/core/agents/derive-presence.ts, packages/core/agents/types.ts,
// packages/core/runtimes/derive-health.ts.
// Copyright retained in third_party/multica. Align uses local CLI probe facts,
// not remote runtime reachability; waiting work is separate from queued work.

import type { AgentActivityAgentSnapshot, ProviderId, Run, RuntimeInfo } from "@align/contracts";
import { runtimeIdOf } from "@align/contracts";

export interface AgentIdentity {
  readonly id: string;
  readonly archived?: boolean;
  readonly runtime?: string;
  readonly provider?: ProviderId | "claude";
}
export type RuntimeIdentity = Pick<RuntimeInfo, "id" | "status">;
export type AgentAvailability = "available" | "unavailable" | "unknown" | "archived";
export type Workload = "working" | "waiting" | "queued" | "idle";
export type AgentLoad =
  | { readonly kind: "idle" }
  | {
      readonly kind: "running" | "waiting" | "queued";
      readonly run: Run;
    };
export interface WorkloadDetail {
  readonly workload: Workload;
  readonly runningCount: number;
  readonly waitingCount: number;
  readonly queuedCount: number;
  readonly load: AgentLoad;
}
export interface AgentPresenceDetail extends WorkloadDetail {
  readonly availability: AgentAvailability;
  readonly capacity: null;
}

/** CLI readiness says dispatch is locally available, never that an Agent is online. */
export function deriveRuntimeHealth(
  runtime: Omit<RuntimeIdentity, "id"> | null,
): Exclude<AgentAvailability, "archived"> {
  if (!runtime || runtime.status === "unprobed") return "unknown";
  if (runtime.status !== "ready") return "unavailable";
  return "available";
}
export const deriveAgentAvailability = deriveRuntimeHealth;

export function deriveWorkload(
  counts: Pick<WorkloadDetail, "runningCount" | "waitingCount" | "queuedCount">,
): Workload {
  if (counts.runningCount > 0) return "working";
  if (counts.waitingCount > 0) return "waiting";
  if (counts.queuedCount > 0) return "queued";
  return "idle";
}

export function deriveWorkloadDetail(runs: readonly Run[]): WorkloadDetail {
  const active = [
    ...new Map(
      runs
        .filter(
          (run) =>
            run.endedAt === null && (run.outcome === "running" || run.outcome === "waiting_human"),
        )
        .map((run) => [run.id, run]),
    ).values(),
  ];
  const phase = (run: Run): "running" | "waiting" | "queued" =>
    run.queued ? "queued" : run.outcome === "waiting_human" ? "waiting" : "running";
  const rank = { running: 0, waiting: 1, queued: 2 };
  const at = (run: Run) => Date.parse(run.startedAt) || 0;
  active.sort(
    (a, b) => rank[phase(a)] - rank[phase(b)] || at(b) - at(a) || a.id.localeCompare(b.id),
  );
  const runningCount = active.filter((run) => phase(run) === "running").length;
  const waitingCount = active.filter((run) => phase(run) === "waiting").length;
  const queuedCount = active.filter((run) => phase(run) === "queued").length;
  return {
    workload: deriveWorkload({ runningCount, waitingCount, queuedCount }),
    runningCount,
    waitingCount,
    queuedCount,
    load: active[0] ? { kind: phase(active[0]), run: active[0] } : { kind: "idle" },
  };
}

export function deriveAgentPresenceDetail(input: {
  readonly agent: AgentIdentity;
  readonly runtime: RuntimeIdentity | null;
  readonly runs: readonly Run[];
}): AgentPresenceDetail {
  if (input.agent.archived)
    return {
      availability: "archived",
      workload: "idle",
      capacity: null,
      runningCount: 0,
      waitingCount: 0,
      queuedCount: 0,
      load: { kind: "idle" },
    };
  return {
    availability: deriveAgentAvailability(input.runtime),
    capacity: null,
    ...deriveWorkloadDetail(input.runs.filter((run) => run.agentId === input.agent.id)),
  };
}

export function buildPresenceMap(input: {
  readonly agents: readonly AgentIdentity[];
  readonly runtimes: readonly RuntimeIdentity[];
  readonly snapshot: readonly Pick<AgentActivityAgentSnapshot, "agentId" | "groups">[];
}): Map<string, AgentPresenceDetail> {
  const runtimes = new Map(input.runtimes.map((runtime) => [runtime.id, runtime]));
  const work = new Map(
    input.snapshot.map((agent) => [agent.agentId, agent.groups.flatMap((group) => group.liveRuns)]),
  );
  return new Map(
    input.agents.map((agent) => {
      const runtimeId =
        agent.runtime ||
        (agent.provider
          ? runtimeIdOf({
              provider: agent.provider === "claude" ? "claude-code" : agent.provider,
            })
          : undefined);
      return [
        agent.id,
        deriveAgentPresenceDetail({
          agent,
          runtime: runtimeId ? (runtimes.get(runtimeId) ?? null) : null,
          runs: work.get(agent.id) ?? [],
        }),
      ];
    }),
  );
}
