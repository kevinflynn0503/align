// Composition reference: Multica 00e24a8 agent-overview-summary.tsx and tabs/activity-tab.tsx.
import { IconMessage } from "@tabler/icons-react";
import { NodeMark, Row, StatusText } from "../../components/primitives.js";
import { type Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import {
  agentActivityWindow,
  useAgentUsageSummary,
  useStore,
  type AgentState,
} from "../../store.js";
import { AgentGroupRow } from "./group-row.js";
import { AgentReadState } from "./data-state.js";
import { AgentHistoryList } from "./sessions.js";

export function AgentOverview({ agent, state }: { agent: Agent; state: AgentState }) {
  const s = useStore(),
    usage = useAgentUsageSummary(30);
  const activity = agentActivityWindow(state.activity, 30);
  const consumption = usage.data?.byAgent.find((row) => row.agentId === agent.id);
  const owns = s.nodes.filter((node) => node.owner?.kind === "agent" && node.owner.id === agent.id);
  const runtime = s.runtimes.find((item) => item.id === agent.runtime);
  return (
    <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_304px]">
      <div className="min-w-0 space-y-7">
        <section aria-label={msg("正在做")}>
          <h2 className="mb-4 min-w-0 truncate text-[16px] font-semibold">{msg("当前工作")}</h2>
          {state.activeGroups.length ? (
            state.activeGroups.map((group) => (
              <AgentGroupRow key={group.id} group={group} controls />
            ))
          ) : (
            <p className="py-3 text-[13px] leading-relaxed text-text-3">
              {msg("这个智能体目前没有进行中的工作。")}
            </p>
          )}
        </section>
        {state.pending.length > 0 && (
          <section aria-label={msg("待你处理")} className="border-t border-line-1 pt-6">
            <h2 className="mb-3 min-w-0 truncate text-[16px] font-semibold">{msg("待你处理")}</h2>
            {state.pending.map((item) => (
              <Row
                key={item.id}
                icon={<IconMessage />}
                onClick={() =>
                  item.taskId
                    ? s.open({
                        kind: "task",
                        id: item.taskId,
                        tab: "chat",
                        ...(item.runId ? { runId: item.runId } : {}),
                      })
                    : s.go("chat")
                }
              >
                {item.title}
              </Row>
            ))}
          </section>
        )}
        <section aria-label={msg("最近工作")} className="border-t border-line-1 pt-6">
          <h2 className="mb-4 min-w-0 truncate text-[16px] font-semibold">{msg("最近工作")}</h2>
          {state.recentWork.length ? (
            state.recentWork
              .slice(0, 10)
              .map((group) => <AgentGroupRow key={group.id} group={group} controls />)
          ) : (
            <p className="py-3 text-[13px] leading-relaxed text-text-3">{msg("还没有运行记录")}</p>
          )}
        </section>
        {owns.length > 0 && (
          <section aria-label={msg("负责")} className="border-t border-line-1 pt-6">
            <h2 className="mb-3 min-w-0 truncate text-[16px] font-semibold">{msg("负责范围")}</h2>
            <div className="flex min-w-0 flex-wrap gap-2">
              {owns.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => s.open({ kind: "node", id: node.id })}
                  className="inline-flex h-(--row) min-w-0 shrink-0 items-center gap-2 whitespace-nowrap rounded-md bg-block px-3 text-[12px] text-text-2 hover:bg-hover"
                >
                  <NodeMark title={node.title} size={14} />
                  <span className="max-w-[200px] min-w-0 truncate">{node.title}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
      <aside
        aria-label={msg("智能体资料")}
        className="min-w-0 self-start rounded-xl border border-line-1 bg-panel p-5"
      >
        <h2 className="mb-5 min-w-0 truncate text-[16px] font-semibold">{msg("智能体")}</h2>
        <dl className="grid min-w-0 grid-cols-[72px_minmax(0,1fr)] gap-x-3 gap-y-4 text-[12px]">
          <dt className="min-w-0 truncate text-text-3">{msg("项目")}</dt>
          <dd className="min-w-0 truncate" title={s.project?.repoRoot}>
            {s.project?.name ?? "—"}
          </dd>
          <dt className="min-w-0 truncate text-text-3">{msg("项目角色")}</dt>
          <dd className="min-w-0 truncate">
            {agent.id === s.project?.coordinatorId ? msg("总负责") : msg("成员")}
          </dd>
          <dt className="min-w-0 truncate text-text-3">{msg("运行时")}</dt>
          <dd className="min-w-0 truncate" title={runtime?.name ?? agent.providerName}>
            {runtime?.name ?? agent.providerName}
          </dd>
          <dt className="min-w-0 truncate text-text-3">{msg("模型")}</dt>
          <dd className="min-w-0 truncate" title={agent.model}>
            {agent.model || msg("默认模型")}
          </dd>
          <dt className="min-w-0 truncate text-text-3">{msg("工作区")}</dt>
          <dd className="min-w-0 truncate">
            {agent.isolation === "worktree" ? msg("独立工作区") : msg("共享工作区")}
          </dd>
        </dl>
        <section className="mt-6 border-t border-line-1 pt-5">
          <div className="mb-3 flex min-w-0 items-center gap-2">
            <h3 className="min-w-0 flex-1 truncate text-[14px] font-medium">Skills</h3>
            <span className="min-w-0 truncate font-mono text-[12px] text-text-3">
              {agent.skills.length}
            </span>
          </div>
          {agent.skills.length ? (
            <div className="flex min-w-0 flex-wrap gap-1.5">
              {agent.skills.map((reference) => (
                <span
                  key={reference}
                  title={reference}
                  className="max-w-full min-w-0 shrink-0 truncate whitespace-nowrap rounded-md bg-block px-2 py-1 text-[11px] text-text-2"
                >
                  {reference.startsWith("lib:") ? reference.slice(4).split("@")[0] : reference}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-text-3">{msg("尚未关联 Skill")}</p>
          )}
        </section>
        <section aria-label={msg("近 30 天")} className="mt-6 border-t border-line-1 pt-5">
          <h3 className="mb-4 min-w-0 truncate text-[14px] font-medium">{msg("近 30 天")}</h3>
          <div className="space-y-2 text-[12px] tabular-nums text-text-2">
            <p className="min-w-0 truncate">{msg("执行记录：{0}", activity.totalRuns)}</p>
            <p className="min-w-0 truncate">
              {msg(
                "执行完成率：{0}",
                activity.successRate === null ? "—" : `${activity.successRate}%`,
              )}
            </p>
            <p className="min-w-0 truncate">{msg("执行失败：{0}", activity.totalFailed)}</p>
            <p className="min-w-0 truncate">
              {msg("已完成工作：{0}", state.summary?.doneTasks ?? "—")}
            </p>
          </div>
          <AgentReadState pending={usage.isPending} error={usage.error} retry={usage.refetch} />
          {consumption && (
            <p className="mt-3 break-words text-[11px] leading-relaxed text-text-3">
              {msg(
                "含内部监督的用量：输入 {0} · 输出 {1} · 未汇总报告 {2}",
                consumption.inputTokens,
                consumption.outputTokens,
                consumption.unsummed,
              )}
            </p>
          )}
          {state.summary && state.summary.internalRunStarts > 0 && (
            <p className="mt-2 min-w-0 truncate text-[11px] text-text-3">
              {msg("内部监督执行：{0} 次", state.summary.internalRunStarts)}
            </p>
          )}
          <details className="mt-3 text-[11px] leading-relaxed text-text-3">
            <summary className="min-w-0 cursor-pointer truncate">{msg("统计口径")}</summary>
            <p className="mt-2">{msg("执行完成只表示 Run 正常结束；工作完成以工作状态为准。")}</p>
          </details>
        </section>
      </aside>
    </div>
  );
}

export function AgentWork({ agent }: { agent: Agent }) {
  const s = useStore();
  const assigned = s.tasks.filter((task) => s.helpers.ownerOf(task).agent?.id === agent.id);
  return (
    <div className="min-w-0 space-y-8">
      <section aria-label={msg("分配的工作")}>
        <h2 className="mb-4 min-w-0 truncate text-[16px] font-semibold">{msg("分配的工作")}</h2>
        {assigned.length ? (
          assigned.map((task) => (
            <Row
              key={task.id}
              onClick={() => s.open({ kind: "task", id: task.id, tab: "detail" })}
              trailing={<StatusText status={task.status} colored />}
            >
              {task.title}
            </Row>
          ))
        ) : (
          <p className="py-3 text-[13px] text-text-3">{msg("还没有分配给这个智能体的工作。")}</p>
        )}
      </section>
      <section className="border-t border-line-1 pt-6">
        <h2 className="mb-4 min-w-0 truncate text-[16px] font-semibold">{msg("执行与会话")}</h2>
        <AgentHistoryList id={agent.id} controls />
      </section>
    </div>
  );
}
