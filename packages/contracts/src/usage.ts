import type { TimelineEvent } from "./events.js";
import type { Run } from "./objects.js";

/*
 * Usage across Runs (extensions-collaboration.md §13.5). The four runtimes
 * report `usage` in four meanings, so a summary may only add up what a report
 * says it consumed: a `turn` report's own numbers, or the `turn` increment a
 * running-total report carries. Context readings and reports of unknown
 * meaning are counted, never summed, so the page can say how much it left out.
 * Cost is not summed: Claude's and ACP's dollar figures are session totals.
 */

export interface UsageTotals {
  readonly runs: number;
  readonly done: number;
  readonly failed: number;
  readonly stopped: number;
  /** Reviews of this Agent's changes a person sent back. */
  readonly rejected: number;
  readonly merged: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Usage reports that could not be added up (context readings, unknown meaning). */
  readonly unsummed: number;
}

export interface UsageSummary {
  readonly from: string;
  readonly to: string;
  readonly total: UsageTotals;
  readonly byAgent: readonly ({ readonly agentId: string } & UsageTotals)[];
  /** One row per calendar day (UTC) that had a Run, oldest first. */
  readonly byDay: readonly ({ readonly day: string } & UsageTotals)[];
}

export interface UsageRange {
  /** ISO time; Runs started at or after it count. */
  readonly from: string;
  /** ISO time; Runs started before it count. */
  readonly to: string;
}

/** What one report adds to consumption, or `null` when it must not be summed. */
export function consumedTokens(
  event: TimelineEvent,
): { inputTokens: number; outputTokens: number } | null {
  if (event.kind !== "usage") return null;
  if (event.turn) return event.turn;
  if (event.basis === "turn")
    return { inputTokens: event.inputTokens, outputTokens: event.outputTokens };
  return null;
}

const ZERO: UsageTotals = {
  runs: 0,
  done: 0,
  failed: 0,
  stopped: 0,
  rejected: 0,
  merged: 0,
  inputTokens: 0,
  outputTokens: 0,
  unsummed: 0,
};

function add(into: UsageTotals, run: Run, events: readonly TimelineEvent[]): UsageTotals {
  let { inputTokens, outputTokens, unsummed, rejected, merged } = into;
  for (const event of events) {
    if (event.kind === "review") {
      if (event.decision === "rejected") rejected += 1;
      else merged += 1;
      continue;
    }
    if (event.kind !== "usage") continue;
    const consumed = consumedTokens(event);
    if (!consumed) {
      unsummed += 1;
      continue;
    }
    inputTokens += consumed.inputTokens;
    outputTokens += consumed.outputTokens;
  }
  return {
    runs: into.runs + 1,
    done: into.done + (run.outcome === "done" ? 1 : 0),
    failed: into.failed + (run.outcome === "failed" ? 1 : 0),
    stopped: into.stopped + (run.outcome === "stopped" ? 1 : 0),
    rejected,
    merged,
    inputTokens,
    outputTokens,
    unsummed,
  };
}

/** Sums the Runs started in `range`, per Agent and per day, from each Run's full history. */
export function summarizeUsage(
  runs: Iterable<Run>,
  eventsOf: (runId: string) => readonly TimelineEvent[],
  range: UsageRange,
): UsageSummary {
  let total = ZERO;
  const agents = new Map<string, UsageTotals>();
  const days = new Map<string, UsageTotals>();
  for (const run of runs) {
    if (run.startedAt < range.from || run.startedAt >= range.to) continue;
    const events = eventsOf(run.id);
    total = add(total, run, events);
    agents.set(run.agentId, add(agents.get(run.agentId) ?? ZERO, run, events));
    const day = run.startedAt.slice(0, 10);
    days.set(day, add(days.get(day) ?? ZERO, run, events));
  }
  return {
    from: range.from,
    to: range.to,
    total,
    byAgent: [...agents].map(([agentId, t]) => ({ agentId, ...t })),
    byDay: [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, t]) => ({ day, ...t })),
  };
}
