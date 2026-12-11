import type {
  IsolationMode,
  Run,
  RuntimeStatus,
  TimelineEvent,
  TreeProposal,
} from "@align/contracts";
import { useMemo } from "react";

import type { Agent, CoordinatorEvent, CoordinatorRun, Event, Task } from "../data/model.js";
import {
  useAreas,
  useFileContentQuery,
  useFileHistoryQuery,
  useInbox,
  useRunStream,
  useRunStreams,
  useRuns,
  useTaskTimeline,
  useWorkspaces,
} from "../host/queries.js";
import { type RunInfo, toEvents } from "../host/vm-events.js";
import { askOf } from "../host/transcript.js";
import { coordinatorEvents } from "../host/vm-coordinator.js";
import { hm, rel } from "../host/vm.js";
import { msg } from "../lib/i18n.js";

import { useStore } from "./context.js";

/* ── per-object hooks (async data the store does not hold) ────────────── */

/**
 * Conversation of one task: finished runs from the timeline, the live run from
 * its stream. Each run gets its own opening divider, numbered in start order;
 * only the latest run names its model and effort (32 §12.4).
 */
export function useTaskEvents(taskId: string, requestedRunId?: string): Event[] {
  const s = useStore();
  const t = s.helpers.taskById(taskId);
  const timeline = useTaskTimeline(taskId);
  const runs = useRuns();
  const selectedRun = requestedRunId
    ? runs.find((run) => run.id === requestedRunId && run.taskId === taskId)
    : undefined;
  const liveId = requestedRunId
    ? selectedRun?.outcome === "running" || selectedRun?.outcome === "waiting_human"
      ? selectedRun.id
      : undefined
    : t?.runLive
      ? t.runId
      : undefined;
  const liveRun = liveId ? runs.find((run) => run.id === liveId) : undefined;
  const live = useRunStream(liveId, liveRun?.outcome);
  const owner = s.helpers.ownerOf(t ?? { node: "", assignee: null }).agent;
  const { helpers } = s;
  const latestId = t?.runId;
  const model = t?.runModel;
  const effort = t?.runEffort;
  return useMemo(() => {
    const ordered = runs
      .filter((r) => r.taskId === taskId)
      .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
    const infoOf = (runId: string, isLive: boolean): RunInfo => {
      const i = ordered.findIndex((r) => r.id === runId);
      const latest = runId === latestId;
      // an older run may have been another agent's; the record knows, the task's owner does not
      const agent = helpers.agentById(ordered[i]?.agentId) ?? owner;
      return {
        runId,
        agentId: agent?.id ?? "",
        agentName: agent?.name ?? "Agent",
        n: i < 0 ? ordered.length + 1 : i + 1,
        model: requestedRunId ? ordered[i]?.model : latest ? model : undefined,
        effort: requestedRunId ? ordered[i]?.effort : latest ? effort : undefined,
        live: isLive,
        outcome: ordered[i]?.outcome,
      };
    };
    const groups = new Map<string, TimelineEvent[]>();
    for (const e of timeline ?? []) {
      if (requestedRunId && e.runId !== requestedRunId) continue;
      if (e.runId === liveId) continue;
      const list = groups.get(e.runId) ?? [];
      list.push(e);
      groups.set(e.runId, list);
    }
    const out: Event[] = [];
    for (const [runId, list] of groups) out.push(...toEvents(list, infoOf(runId, false)));
    if (liveId) out.push(...toEvents(live, infoOf(liveId, true)));
    return out;
  }, [
    timeline,
    live,
    liveId,
    latestId,
    runs,
    taskId,
    helpers,
    owner,
    model,
    effort,
    requestedRunId,
  ]);
}

export function useFileContent(path: string | null): {
  content: string | undefined;
  loading: boolean;
  error: string | null;
} {
  const q = useFileContentQuery(path);
  return {
    content: q.data,
    loading: q.isPending && Boolean(path),
    error: q.error instanceof Error ? q.error.message : null,
  };
}

export function useFileHistory(path: string | null) {
  return useFileHistoryQuery(path).data ?? [];
}

function resolvedCoordinatorId(s: ReturnType<typeof useStore>): string | null {
  const named = s.helpers.agentById(s.project?.coordinatorId);
  return (
    (named?.archived ? undefined : named?.id) ??
    s.agents.find((a) => !a.archived && a.role === "coordinator")?.id ??
    null
  );
}

/** The coordinator's own chat runs, oldest first: one continuous conversation (32 §12.1). */
function useCoordinatorChatRuns(): readonly Run[] {
  const s = useStore();
  const runs = useRuns();
  const cid = resolvedCoordinatorId(s);
  return useMemo(
    () =>
      runs
        // supervision turns are the Host talking to the front desk, not this conversation
        .filter(
          (r) => r.agentId === cid && !r.taskId && !r.conversationId && r.purpose !== "supervision",
        )
        .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1)),
    [runs, cid],
  );
}

/**
 * The 历史 list beside the conversation: every past turn of the coordinator,
 * newest first, named by the first thing the person said in it. It reads the
 * conversation the screen already has, so no run is streamed twice.
 */
export function useCoordinatorRuns(events: readonly CoordinatorEvent[]): CoordinatorRun[] {
  const chatRuns = useCoordinatorChatRuns();
  return useMemo(() => {
    const opening = (runId: string) => {
      for (const e of events) if (e.kind === "me" && e.runId === runId) return e.text;
      return null;
    };
    return [...chatRuns].reverse().map((r) => ({
      id: r.id,
      at: rel(r.startedAt),
      title: opening(r.id) ?? r.summary ?? "",
      live: r.outcome === "running",
      waiting: r.outcome === "waiting_human",
    }));
  }, [chatRuns, events]);
}

/** Coordinator screen: every chat run of the coordinator, inline asks, then pending proposals as plan cards. */
export function useCoordinatorEvents(): CoordinatorEvent[] {
  const s = useStore();
  const inbox = useInbox();
  const areas = useAreas();
  const chatRuns = useCoordinatorChatRuns();
  const streams = useRunStreams(chatRuns.map((r) => r.id));
  const coordinatorId = resolvedCoordinatorId(s);
  return useMemo(() => {
    const out: CoordinatorEvent[] = [];
    const seenAskIds = new Set<string>();
    const chatRunIds = new Set(chatRuns.map((r) => r.id));
    for (const r of chatRuns) {
      const live = r.outcome === "running" || r.outcome === "waiting_human";
      for (const e of coordinatorEvents(streams[r.id] ?? [], { runId: r.id, live })) {
        if (e.kind === "ask") seenAskIds.add(e.id);
        out.push(e);
      }
    }
    // Live inbox fallback: ensure any unresolved coordinator question
    // always renders inline even if the run stream missed or pruned its inbox event.
    // Match strictly by `chatRunIds` whenever `runId` is present so `#channel` or
    // 1-on-1 conversation questions never leak into Coordinator chat.
    for (const i of inbox) {
      if (seenAskIds.has(i.id)) continue;
      const belongsToCoordinator = i.runId
        ? chatRunIds.has(i.runId)
        : !i.taskId && Boolean(coordinatorId) && i.agentId === coordinatorId;
      if (!belongsToCoordinator) continue;
      if (i.kind === "question") {
        seenAskIds.add(i.id);
        out.push({
          kind: "ask",
          key: `ask:${i.id}`,
          at: hm(i.createdAt),
          ...(i.runId ? { runId: i.runId } : {}),
          ...askOf(i),
        });
      }
    }
    const known = new Map(areas.map((a) => [a.id, a.title]));
    for (const i of inbox) {
      if (i.kind !== "proposal") continue;
      const p: TreeProposal = i.proposal;
      const titles = new Map(known);
      for (const a of p.areas) titles.set(a.id, a.title);
      out.push({
        kind: "plan",
        key: `plan:${i.id}`,
        id: i.id,
        at: rel(i.createdAt),
        goal: i.title,
        items: p.tasks.map((t) => ({
          title: t.title,
          node: t.areaId,
          nodeTitle: titles.get(t.areaId) ?? t.areaId,
          assignee: null,
          acceptance: t.acceptance,
        })),
        nodes: p.areas.map((a) => ({
          id: a.id,
          title: a.title,
          parent: a.parentId,
          owner: a.owner,
        })),
        newNodes: p.areas.filter((a) => !known.has(a.id)).map((a) => a.title),
      });
    }
    return out;
  }, [chatRuns, streams, inbox, areas, coordinatorId]);
}

export type LiveRunPhase = "waiting_human" | "running" | "queued";

export interface LiveRunEntry {
  readonly run: Run;
  readonly phase: LiveRunPhase;
  readonly agent: Agent | undefined;
  readonly task: Task | undefined;
  readonly channelId: string | undefined;
  readonly nodeId: string | undefined;
  readonly branch: string | undefined;
  readonly isolation: IsolationMode;
  readonly queuePosition?: number;
  readonly queueReason?: string;
}

export interface AgentDispatchSlot {
  readonly agent: Agent;
  readonly maxConcurrent: number;
  readonly runningCount: number;
  readonly waitingCount: number;
  readonly queuedCount: number;
  readonly activeCount: number;
  readonly liveRuns: readonly LiveRunEntry[];
  readonly runtimeStatus: RuntimeStatus;
  readonly runtimeReady: boolean;
}

export interface LiveExecutionSnapshot {
  readonly liveRuns: readonly LiveRunEntry[];
  readonly agentSlots: readonly AgentDispatchSlot[];
  readonly activeCount: number;
  readonly runningCount: number;
  readonly waitingHumanCount: number;
  readonly queuedCount: number;
  readonly repoLimit: number | undefined;
  readonly totalCapacity: number;
}

const PHASE_RANK: Record<LiveRunPhase, number> = {
  waiting_human: 0,
  running: 1,
  queued: 2,
};

/**
 * Real-time execution truth derived strictly from Host `Run` records (never from
 * static `.work/nodes.yaml` `state: in_progress` fields).
 */
export function useLiveExecution(): LiveExecutionSnapshot {
  const s = useStore();
  const runs = useRuns();
  const workspaces = useWorkspaces();

  return useMemo(() => {
    const nodeById = new Map(s.nodes.map((n) => [n.id, n]));
    const projectRootId = s.nodes.find((n) => n.parent === null)?.id ?? s.project?.id ?? undefined;
    const rootChannelOf = (nodeId: string | undefined): string | undefined => {
      if (!nodeId) return undefined;
      let cur = nodeById.get(nodeId);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        if (!cur.parent || cur.parent === projectRootId) return cur.id;
        cur = nodeById.get(cur.parent);
      }
      return nodeId;
    };

    const wsById = new Map(workspaces.map((w) => [w.id, w]));
    const runtimeById = new Map(s.runtimes.map((r) => [r.id, r]));
    // Only work on a task counts as execution. A lead's conversation reply or a background
    // check (purpose chat / supervision, no task) is not "an Agent running" on the overview.
    const rawLive = runs.filter(
      (r) => Boolean(r.taskId) && (r.outcome === "running" || r.outcome === "waiting_human"),
    );

    const activeByAgent = new Map<string, number>();
    let totalActive = 0;
    for (const r of rawLive) {
      if (!r.queued) {
        totalActive += 1;
        activeByAgent.set(r.agentId, (activeByAgent.get(r.agentId) ?? 0) + 1);
      }
    }

    const queuedRuns = rawLive
      .filter((r) => r.outcome === "running" && Boolean(r.queued))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const queuePosByRun = new Map(queuedRuns.map((r, i) => [r.id, i + 1]));
    const repoLimit = s.project?.maxParallelRuns;

    const liveRuns: LiveRunEntry[] = rawLive
      .map((run): LiveRunEntry => {
        const phase: LiveRunPhase =
          run.outcome === "waiting_human" ? "waiting_human" : run.queued ? "queued" : "running";
        const agent = s.helpers.agentById(run.agentId);
        const task = run.taskId ? s.helpers.taskById(run.taskId) : undefined;
        const ws = wsById.get(run.workspaceId);
        const nodeId = task?.node ?? run.channelId;
        const channelId = run.channelId ?? (task ? rootChannelOf(task.node) : undefined);
        const branch = ws?.branch ?? task?.branch ?? undefined;
        const isolation: IsolationMode = ws?.kind ?? agent?.isolation ?? "worktree";

        let queueReason: string | undefined;
        const queuePosition = queuePosByRun.get(run.id);
        if (phase === "queued") {
          const agentMax = Math.max(1, agent?.maxConcurrent ?? 1);
          const agentActive = activeByAgent.get(run.agentId) ?? 0;
          if (agentActive >= agentMax) {
            queueReason = msg(
              "等待 {0} 并发槽位（{1}/{2}）",
              agent?.name ?? run.agentId,
              agentActive,
              agentMax,
            );
          } else if (repoLimit !== undefined && totalActive >= repoLimit) {
            queueReason = msg("等待项目并行上限（{0}/{1}）", totalActive, repoLimit);
          } else {
            queueReason = msg("排队等待调度槽位");
          }
        }

        return {
          run,
          phase,
          agent,
          task,
          channelId,
          nodeId,
          branch,
          isolation,
          ...(queuePosition !== undefined ? { queuePosition } : {}),
          ...(queueReason !== undefined ? { queueReason } : {}),
        };
      })
      .sort(
        (a, b) =>
          PHASE_RANK[a.phase] - PHASE_RANK[b.phase] ||
          a.run.startedAt.localeCompare(b.run.startedAt),
      );

    const activeAgents = s.agents.filter((a) => !a.archived);
    const agentSlots: AgentDispatchSlot[] = activeAgents.map((agent) => {
      const ownLive = liveRuns.filter((entry) => entry.run.agentId === agent.id);
      const runningCount = ownLive.filter((e) => e.phase === "running").length;
      const waitingCount = ownLive.filter((e) => e.phase === "waiting_human").length;
      const queuedCount = ownLive.filter((e) => e.phase === "queued").length;
      const runtime = runtimeById.get(agent.runtime);
      const runtimeStatus: RuntimeStatus = runtime?.status ?? "unprobed";
      return {
        agent,
        maxConcurrent: Math.max(1, agent.maxConcurrent ?? 1),
        runningCount,
        waitingCount,
        queuedCount,
        activeCount: runningCount + waitingCount,
        liveRuns: ownLive,
        runtimeStatus,
        runtimeReady: runtimeStatus === "ready",
      };
    });

    const runningCount = liveRuns.filter((e) => e.phase === "running").length;
    const waitingHumanCount = liveRuns.filter((e) => e.phase === "waiting_human").length;
    const queuedCount = liveRuns.filter((e) => e.phase === "queued").length;
    const totalCapacity = agentSlots.reduce((sum, slot) => sum + slot.maxConcurrent, 0);

    return {
      liveRuns,
      agentSlots,
      activeCount: runningCount + waitingHumanCount,
      runningCount,
      waitingHumanCount,
      queuedCount,
      repoLimit,
      totalCapacity,
    };
  }, [s.agents, s.helpers, s.nodes, s.project, s.runtimes, runs, workspaces]);
}
