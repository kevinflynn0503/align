import type { AgentActivityGroup, Run, TurnOptions } from "@align/contracts";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useHost } from "../host/context.js";
import {
  buildAgentStateMap,
  deriveWorkloadDetail,
  summarizeActivityWindow,
  type AgentState,
} from "../host/agent-state/index.js";
import {
  useAgentSnapshotQuery,
  useAgentHistoryQuery,
  useInbox,
  useWorkspaces,
  useUsageSummaryQuery,
} from "../host/queries.js";
import type { Runtime } from "../data/model.js";
import { scopedKey } from "../host/queries.js";
import { rel } from "../host/vm.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "./context.js";

export type { AgentState } from "../host/agent-state/index.js";
export type AgentGroup = AgentActivityGroup;
export const agentRelativeTime = rel;
export const agentActivityWindow = summarizeActivityWindow;
export function agentRuntimeStatus(state: AgentState | undefined, runtime: Runtime | undefined) {
  return state?.presence.availability === "unavailable" && runtime?.status === "ready"
    ? ("error" as const)
    : (runtime?.status ?? "unprobed");
}
export function agentGroupRun(group: AgentActivityGroup) {
  const load = deriveWorkloadDetail(group.liveRuns).load;
  return load.kind === "idle" ? group.latestRun : load.run;
}
export const agentReadError = (error: unknown) => {
  const text = error instanceof Error ? error.message : String(error);
  if (text.includes("Development bridge capability is required"))
    return msg("本地开发桥授权令牌已失效，请使用终端最新链接刷新页面。");
  return text;
};

type AgentStateInput = Parameters<typeof buildAgentStateMap>[0];
const stateProjections = new WeakMap<
  AgentStateInput["snapshot"],
  { input: AgentStateInput; result: ReturnType<typeof buildAgentStateMap> }
>();
function projectAgentStates(input: AgentStateInput) {
  const cached = stateProjections.get(input.snapshot);
  if (
    cached &&
    cached.input.agents === input.agents &&
    cached.input.runtimes === input.runtimes &&
    cached.input.inbox === input.inbox
  )
    return cached.result;
  const result = buildAgentStateMap(input);
  stateProjections.set(input.snapshot, { input, result });
  return result;
}

/** One batch snapshot and one projection; screens never reconstruct Agent facts from Runs. */
export function useAgentStates() {
  const s = useStore();
  const query = useAgentSnapshotQuery();
  const inbox = useInbox();
  const byAgent = useMemo(
    () =>
      query.data
        ? projectAgentStates({
            agents: s.agents,
            runtimes: s.runtimes,
            snapshot: query.data,
            inbox,
          })
        : undefined,
    [s.agents, s.runtimes, query.data, inbox],
  );
  const missing = query.data && s.agents.some((agent) => !byAgent?.has(agent.id));
  const error =
    query.error ??
    (missing && !query.isFetching ? new Error(msg("Agent 状态未返回，请重试。")) : null);
  return {
    ...query,
    byAgent,
    error,
    isPending: query.isPending || Boolean(missing && query.isFetching),
  };
}
export function useAgentState(id: string) {
  const query = useAgentStates();
  const workspaces = useWorkspaces();
  const state = query.byAgent?.get(id);
  const execution = state?.load.kind !== "idle" ? state?.load.run : state.lastTerminal;
  const workspace = workspaces.find((item) => item.id === execution?.workspaceId);
  return { ...query, state, workspace };
}

/** Server groups already own identity, ordering, execution counts and Work Object facts. */
export function useAgentHistory(id: string, purpose: "user" | "supervision" | "all" = "all") {
  const query = useAgentHistoryQuery(id, { limit: 20, purpose });
  const groups = useMemo(
    () =>
      query.data
        ? [
            ...new Map(
              query.data.pages.flatMap((page) =>
                page.groups.map((group) => [group.id, group] as const),
              ),
            ).values(),
          ]
        : undefined,
    [query.data],
  );
  return { ...query, groups };
}
export const useAgentUsageSummary = useUsageSummaryQuery;

export function agentWorkloadLabel(state: AgentState): string {
  if (state.presence.availability === "archived") return msg("已归档");
  const labels = {
    working: msg("运行中"),
    waiting: msg("等你处理"),
    queued: msg("排队中"),
    idle: msg("空闲"),
  };
  return labels[state.presence.workload];
}

/** Cancel the exact execution, then read the batch snapshot back before reporting success. */
export function useAgentRunActions() {
  const host = useHost();
  const s = useStore();
  const snapshot = useAgentSnapshotQuery();
  const client = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<
    | { kind: "cancel"; runId: string }
    | { kind: "say"; runId: string; text: string; options?: TurnOptions }
    | null
  >(null);
  const cancel = async (runId: string) => {
    setBusy(runId);
    setAttempt({ kind: "cancel", runId });
    setError(null);
    try {
      const root = s.project?.repoRoot;
      if (!root || (await host.project())?.repoRoot !== root)
        throw new Error(msg("项目或工作已切换"));
      await host.stopRun(runId);
      const runs = await host.runs();
      if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
      client.setQueryData(scopedKey("runs", root), runs);
      const readback = await snapshot.refetch();
      if (readback.error) throw readback.error;
      if (
        !readback.data ||
        readback.data.repoRoot !== root ||
        readback.data.agents.some((agent) =>
          agent.groups.some((group) => group.liveRuns.some((run) => run.id === runId)),
        )
      )
        throw new Error(msg("未能确认执行已停止，请重试。"));
      return true;
    } catch (cause) {
      setError(agentReadError(cause));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const say = async (runId: string, text: string, options?: TurnOptions): Promise<Run | null> => {
    setBusy(runId);
    setAttempt({ kind: "say", runId, text, ...(options ? { options } : {}) });
    setError(null);
    try {
      const root = s.project?.repoRoot;
      if (!root || (await host.project())?.repoRoot !== root)
        throw new Error(msg("项目或工作已切换"));
      const target = (await host.runs()).find((run) => run.id === runId);
      if (!target || !["running", "waiting_human"].includes(target.outcome))
        throw new Error(msg("这次执行已结束，请重新打开当前会话。"));
      if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
      const receipt = await host.say({ runId }, text, options);
      const runs = await host.runs();
      const actual = runs.find((run) => run.id === receipt.id);
      if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
      if (
        !actual ||
        actual.agentId !== target.agentId ||
        actual.taskId !== target.taskId ||
        actual.workspaceId !== target.workspaceId ||
        actual.conversationId !== target.conversationId ||
        receipt.agentId !== actual.agentId ||
        receipt.taskId !== actual.taskId ||
        receipt.workspaceId !== actual.workspaceId ||
        receipt.conversationId !== actual.conversationId
      )
        throw new Error(msg("未能确认消息已交给这次执行，请重新核对。"));
      client.setQueryData(scopedKey("runs", root), runs);
      const readback = await snapshot.refetch();
      if (readback.error) throw readback.error;
      if (!readback.data || readback.data.repoRoot !== root)
        throw new Error(msg("项目或工作已切换"));
      return actual;
    } catch (cause) {
      setError(agentReadError(cause));
      return null;
    } finally {
      setBusy(null);
    }
  };
  return {
    cancel,
    say,
    busy,
    error,
    retry: () =>
      !attempt
        ? Promise.resolve(false)
        : attempt.kind === "cancel"
          ? cancel(attempt.runId)
          : say(attempt.runId, attempt.text, attempt.options),
  };
}
