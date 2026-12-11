// Align's single Agent view model. Presence/activity derivations retain their
// pinned Multica source attribution in the adjacent pure modules.

import type {
  AgentActivityDay,
  AgentActivityGroup,
  AgentActivitySnapshot,
  AgentActivitySummary,
  InboxItem,
  Run,
} from "@align/contracts";
import { buildActivityMap, type AgentActivity } from "./activity.js";
import {
  buildPresenceMap,
  deriveWorkloadDetail,
  type AgentIdentity,
  type AgentLoad,
  type AgentPresenceDetail,
  type RuntimeIdentity,
} from "./presence.js";

export * from "./activity.js";
export * from "./presence.js";

export interface AgentWorkGroup extends AgentActivityGroup {
  readonly live: Run | undefined;
  readonly load: AgentLoad;
  readonly pending: readonly InboxItem[];
}
export interface AgentState {
  readonly agentId: string;
  readonly asOf: string;
  readonly totalGroups: number;
  readonly presence: AgentPresenceDetail;
  readonly load: AgentLoad;
  readonly groups: readonly AgentWorkGroup[];
  readonly activeGroups: readonly AgentWorkGroup[];
  readonly recentWork: readonly AgentWorkGroup[];
  readonly internalWork: readonly AgentWorkGroup[];
  readonly currentGroup: AgentWorkGroup | undefined;
  readonly currentTask: AgentActivityGroup["task"];
  readonly lastTerminal: Run | undefined;
  readonly lastTerminalGroup: AgentWorkGroup | undefined;
  readonly lastActivity: string | null;
  readonly lastStartedAt: string | null;
  readonly pending: readonly InboxItem[];
  readonly pendingByRun: ReadonlyMap<string, readonly InboxItem[]>;
  readonly summary: AgentActivitySummary | null;
  readonly days: readonly AgentActivityDay[];
  readonly activity: AgentActivity;
}

/** All three surfaces consume this result; no task-owner or name-based guesses. */
export function buildAgentStateMap(input: {
  readonly agents: readonly AgentIdentity[];
  readonly runtimes: readonly RuntimeIdentity[];
  readonly snapshot: AgentActivitySnapshot;
  readonly inbox?: readonly InboxItem[];
}): Map<string, AgentState> {
  const rows = new Map(input.snapshot.agents.map((row) => [row.agentId, row]));
  const presence = buildPresenceMap({ ...input, snapshot: input.snapshot.agents });
  const activity = buildActivityMap(
    input.agents,
    input.snapshot.agents.flatMap((row) =>
      row.days.map((day) => ({
        agentId: row.agentId,
        day: day.day,
        total: day.userRunStarts,
        completed: day.userCompletedRuns,
        failed: day.userFailedRuns,
        cancelled: day.userCancelledRuns,
        durationMs: day.userDurationMs,
        durationCount: day.userDurationCount,
      })),
    ),
    // The query end is exclusive; asOf is only the later readback clock.
    Date.parse(input.snapshot.to) - 1,
    input.snapshot.timeZone,
  );
  return new Map(
    input.agents
      .filter((agent) => rows.has(agent.id))
      .map((agent) => {
        const row = rows.get(agent.id);
        const ownRuns = (row?.groups ?? [])
          .flatMap((group) => [group.latestRun, ...group.liveRuns])
          .filter((run) => run.agentId === agent.id);
        const runIds = new Set(ownRuns.map((run) => run.id));
        const pending = (input.inbox ?? []).filter(
          (item) =>
            item.agentId === agent.id ||
            (item.agentId === null && item.runId !== null && runIds.has(item.runId)),
        );
        const pendingByRun = new Map<string, InboxItem[]>();
        for (const item of pending) {
          if (!item.runId) continue;
          const bucket = pendingByRun.get(item.runId);
          if (bucket) bucket.push(item);
          else pendingByRun.set(item.runId, [item]);
        }
        const groups: AgentWorkGroup[] = (row?.groups ?? [])
          .map((group) => {
            const liveRuns = agent.archived
              ? []
              : group.liveRuns.filter((run) => run.agentId === agent.id);
            const load = deriveWorkloadDetail(liveRuns).load;
            const ids = new Set([group.latestRun.id, ...liveRuns.map((run) => run.id)]);
            return {
              ...group,
              liveRuns,
              load,
              live: load.kind === "idle" ? undefined : load.run,
              pending: pending.filter((item) => item.runId !== null && ids.has(item.runId)),
            };
          })
          .sort(
            (a, b) =>
              (Date.parse(b.lastStartedAt) || 0) - (Date.parse(a.lastStartedAt) || 0) ||
              a.id.localeCompare(b.id),
          );
        const detail = presence.get(agent.id)!;
        const currentGroup =
          detail.load.kind === "idle"
            ? undefined
            : groups.find((group) =>
                group.liveRuns.some(
                  (run) => detail.load.kind !== "idle" && run.id === detail.load.run.id,
                ),
              );
        const recentWork = groups.filter(
          (group) =>
            group.kind !== "supervision" &&
            group.load.kind === "idle" &&
            !["running", "waiting_human"].includes(group.latestRun.outcome),
        );
        const lastTerminalGroup = recentWork[0];
        return [
          agent.id,
          {
            agentId: agent.id,
            asOf: input.snapshot.asOf,
            totalGroups: row!.totalGroups,
            presence: detail,
            load: detail.load,
            groups,
            activeGroups: groups.filter((group) => group.load.kind !== "idle"),
            recentWork,
            internalWork: groups.filter((group) => group.kind === "supervision"),
            currentGroup,
            currentTask: currentGroup?.task ?? null,
            lastTerminal: lastTerminalGroup?.latestRun,
            lastTerminalGroup,
            lastActivity:
              (detail.load.kind === "idle"
                ? groups[0]?.latestRun.lastActivity
                : detail.load.run.lastActivity) || null,
            lastStartedAt: row?.summary.lastStartedAt ?? null,
            pending,
            pendingByRun,
            summary: row?.summary ?? null,
            days: row?.days ?? [],
            activity: activity.get(agent.id)!,
          },
        ];
      }),
  );
}
