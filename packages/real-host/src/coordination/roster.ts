import {
  runtimeIdOf,
  type Agent,
  type Area,
  type Run,
  type RuntimeInfo,
  type RuntimeStatus,
} from "@align/contracts";

/*
 * The team is the project's roster (extensions-collaboration.md §6.2): every
 * Agent in `.work/agents.yaml` that is not archived, led by the front desk
 * (`project.coordinatorId`). This module derives the one live picture of it
 * that both the lead's system prompt and `align agent list` show, so the two
 * never disagree about who is free.
 */

/**
 * What an Agent is doing right now, from its live Runs. Agents with
 * `maxConcurrent > 1` may still have free concurrency slots (`availableSlots > 0`)
 * while one or more Runs are active.
 */
export type AgentLoad = "idle" | "running" | "waiting_human" | "queued";

export interface RosterMember {
  readonly id: string;
  readonly name: string;
  /** Display name of the CLI behind it, or its runtime id before any probe listed it. */
  readonly cli: string;
  /** The latest probe of that CLI on this machine; never probed here = `unprobed`. */
  readonly availability: RuntimeStatus;
  readonly load: AgentLoad;
  /** Number of currently live Runs for this Agent. */
  readonly activeRuns: number;
  /** Configured per-profile concurrency cap (`Math.max(1, agent.maxConcurrent ?? 1)`). */
  readonly maxConcurrent: number;
  /** Remaining free concurrency slots (`Math.max(0, maxConcurrent - activeRuns)`). */
  readonly availableSlots: number;
  /** The live Run behind `load`, when there is one. */
  readonly runId: string | null;
  readonly taskId: string | null;
  /** Titles of the nodes it owns. */
  readonly owns: readonly string[];
  /** First sentence of its instructions: what it is for, in its author's words. */
  readonly brief: string;
  readonly lead: boolean;
}

export interface RosterInput {
  readonly agents: readonly Agent[];
  readonly areas: readonly Area[];
  readonly runs: Iterable<Run>;
  readonly runtimes: readonly RuntimeInfo[];
  readonly leadId: string | null;
}

const BRIEF_MAX = 80;

function briefOf(instructions: string): string {
  const first = instructions
    .split(/(?<=[。！？!?])|(?<=\.)\s|\n/)
    .map((part) => part.trim())
    .find(Boolean);
  if (!first) return "";
  return first.length > BRIEF_MAX ? `${first.slice(0, BRIEF_MAX - 1)}…` : first;
}

function loadOf(run: Run | undefined): AgentLoad {
  if (!run) return "idle";
  if (run.queued) return "queued";
  return run.outcome === "waiting_human" ? "waiting_human" : "running";
}

/** The lead first, then the roster in file order; archived Agents are not on the team. */
export function teamRoster(input: RosterInput): RosterMember[] {
  const live = new Map<string, Run>();
  const activeCount = new Map<string, number>();
  for (const run of input.runs) {
    if (run.outcome !== "running" && run.outcome !== "waiting_human") continue;
    activeCount.set(run.agentId, (activeCount.get(run.agentId) ?? 0) + 1);
    const prev = live.get(run.agentId);
    if (!prev || (prev.queued && !run.queued)) live.set(run.agentId, run);
  }
  const members = input.agents
    .filter((agent) => !agent.archived)
    .map((agent): RosterMember => {
      const runtimeId = runtimeIdOf(agent);
      const runtime = input.runtimes.find((r) => r.id === runtimeId);
      const run = live.get(agent.id);
      const activeRuns = activeCount.get(agent.id) ?? 0;
      const maxConcurrent = Math.max(1, agent.maxConcurrent ?? 1);
      const availableSlots = Math.max(0, maxConcurrent - activeRuns);
      return {
        id: agent.id,
        name: agent.name,
        cli: runtime?.name ?? runtimeId,
        availability: runtime?.status ?? "unprobed",
        load: loadOf(run),
        activeRuns,
        maxConcurrent,
        availableSlots,
        runId: run?.id ?? null,
        taskId: run?.taskId || null,
        owns: input.areas
          .filter((area) => area.owner?.kind === "agent" && area.owner.id === agent.id)
          .map((area) => area.title),
        brief: briefOf(agent.instructions),
        lead: agent.id === input.leadId,
      };
    });
  return [...members.filter((m) => m.lead), ...members.filter((m) => !m.lead)];
}
