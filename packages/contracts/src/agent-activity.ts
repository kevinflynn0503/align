import type { Run, Task } from "./objects.js";

export const DEFAULT_AGENT_ACTIVITY_WINDOW_DAYS = 30;
export const MAX_AGENT_ACTIVITY_WINDOW_DAYS = 366;
export const DEFAULT_AGENT_ACTIVITY_HISTORY_LIMIT = 20;
export const MAX_AGENT_ACTIVITY_HISTORY_LIMIT = 100;

/** Read-only activity; consumption remains the separately complete usageSummary. */
export interface AgentActivityQuery {
  /** Omitted selects every Agent; an empty array selects none. */
  readonly agentIds?: readonly string[];
  /** Run starts in [from,to); default is the preceding rolling 30 days. */
  readonly from?: string;
  readonly to?: string;
  /** Calendar buckets only; ISO instants and cursor ordering remain absolute. */
  readonly timeZone?: string;
}

export interface AgentActivityHistoryQuery extends AgentActivityQuery {
  /** History has no default lower bound; explicit from/to still filter Run starts. */
  readonly purpose?: "user" | "supervision" | "all";
  readonly limit?: number;
  /** Bound to project, filters, requested window and the first page's to anchor. */
  readonly cursor?: string;
}

export type AgentActivityGroupKind = "conversation" | "task" | "agent_chat" | "supervision";
export type AgentActivityTask = Pick<Task, "id" | "title" | "status" | "updatedAt">;

export interface AgentActivityGroup {
  readonly id: string;
  readonly kind: AgentActivityGroupKind;
  readonly agentIds: readonly string[];
  readonly conversationId: string | null;
  /** Current Work Object fact, independent of latestRun.outcome. */
  readonly task: AgentActivityTask | null;
  readonly latestRun: Run;
  /** Current, unended running/waiting Runs, including those outside the window. */
  readonly liveRuns: readonly Run[];
  /** Executions in this logical group, not completed Work Objects. */
  readonly runCount: number;
  readonly startedAt: string;
  readonly lastStartedAt: string;
}

/** Execution facts, grouped by Run.startedAt; supervision never enters these user counters. */
export interface AgentActivityExecutionCounts {
  readonly userRunStarts: number;
  readonly internalRunStarts: number;
  readonly userCompletedRuns: number;
  readonly userFailedRuns: number;
  readonly userCancelledRuns: number;
  readonly userInterruptedRuns: number;
  readonly userDurationMs: number;
  readonly userDurationCount: number;
}

export interface AgentActivitySummary extends AgentActivityExecutionCounts {
  readonly userGroups: number;
  /** Distinct current Task.status=done facts linked from user groups in the window. */
  readonly doneTasks: number;
  /** User execution state now; never a claim that a CLI is online. */
  readonly activeRuns: number;
  readonly queuedRuns: number;
  readonly waitingRuns: number;
  readonly interruptedRuns: number;
  readonly internalActiveRuns: number;
  /** Latest recorded Run start, including runs before the activity window. */
  readonly lastStartedAt: string | null;
}

export interface AgentActivityDay extends AgentActivityExecutionCounts {
  /** YYYY-MM-DD in the response's timeZone; consumers must not rebucket it. */
  readonly day: string;
  readonly userGroups: number;
}

export interface AgentActivityAgentSnapshot {
  readonly agentId: string;
  /** All live groups plus the latest ten groups, regardless of age. History is paged separately. */
  readonly groups: readonly AgentActivityGroup[];
  readonly totalGroups: number;
  readonly summary: AgentActivitySummary;
  readonly days: readonly AgentActivityDay[];
}

export interface AgentActivitySnapshot {
  readonly repoRoot: string;
  readonly asOf: string;
  readonly from: string;
  readonly to: string;
  readonly timeZone: string;
  readonly agents: readonly AgentActivityAgentSnapshot[];
  /** Team-wide counts deduplicate Task ids across Agents and conversations. */
  readonly summary: AgentActivitySummary;
  readonly days: readonly AgentActivityDay[];
}

export interface AgentActivityHistoryPage {
  readonly repoRoot: string;
  readonly asOf: string;
  readonly from: string | null;
  readonly to: string;
  readonly timeZone: string;
  readonly groups: readonly AgentActivityGroup[];
  readonly nextCursor: string | null;
}

/** One identity for every consumer; supervision is a separate per-Agent stream. */
export function agentActivityGroupId(
  run: Pick<Run, "agentId" | "purpose" | "conversationId" | "taskId">,
): string {
  if (run.purpose === "supervision") return `supervision:${run.agentId}`;
  if (run.conversationId) return `conversation:${run.conversationId}`;
  if (run.taskId) return `task:${run.taskId}`;
  return `chat:${run.agentId}`;
}

export function isAgentActivityRunLive(run: Pick<Run, "outcome" | "endedAt">): boolean {
  return run.endedAt === null && (run.outcome === "running" || run.outcome === "waiting_human");
}
