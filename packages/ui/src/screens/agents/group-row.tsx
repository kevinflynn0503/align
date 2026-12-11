// Derived from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7
// packages/views/agents/components/tabs/activity-tab.tsx (TaskRow actions and execution metadata).
import {
  IconArchive,
  IconArrowBackUp,
  IconArrowUpRight,
  IconMessage,
  IconPlayerStop,
} from "@tabler/icons-react";
import { useState } from "react";
import { NavRow } from "../../components/nav-row.js";
import { Button, IconButton, StatusDot } from "../../components/primitives.js";
import { RowAction } from "../../components/row-actions.js";
import { msg } from "../../lib/i18n.js";
import {
  agentRelativeTime,
  agentGroupRun,
  useAgentRunActions,
  useConversations,
  useStore,
  type AgentGroup,
} from "../../store.js";

const outcome = {
  running: "运行中",
  waiting_human: "等你处理",
  done: "执行完成",
  failed: "失败",
  stopped: "已停止",
  interrupted: "执行中断",
} as const;
export function agentGroupTitle(group: AgentGroup): string {
  if (group.kind === "supervision") return msg("持续监督");
  return group.task?.title ?? (group.kind === "conversation" ? msg("问题会话") : msg("对话"));
}
export function AgentGroupRow({
  group,
  controls = false,
  compact = false,
  close,
}: {
  group: AgentGroup;
  controls?: boolean;
  compact?: boolean;
  close?: () => void;
}) {
  const s = useStore();
  const actions = useAgentRunActions();
  const conversations = useConversations();
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const run = agentGroupRun(group);
  // A conversation can be put away unless a Run of it is live; one put away can be brought back.
  const conversationId = group.kind === "conversation" ? group.conversationId : null;
  const archived = Boolean(conversationId && conversations.archivedIds.has(conversationId));
  const canToggle =
    Boolean(conversationId) &&
    conversations.canArchive &&
    (archived || group.liveRuns.length === 0);
  const toggleArchive = () => {
    setArchiveError(null);
    void conversations
      .setArchived(conversationId!, !archived)
      .catch((cause) => setArchiveError(cause instanceof Error ? cause.message : String(cause)));
  };
  const title = agentGroupTitle(group);
  const open =
    group.kind === "conversation" && group.conversationId
      ? () => s.go(`conversation:${group.conversationId}`)
      : group.task
        ? () => s.open({ kind: "task", id: group.task!.id, tab: "chat", runId: run.id })
        : group.kind === "agent_chat" && s.project?.coordinatorId === run.agentId
          ? () => s.go("chat")
          : undefined;
  return (
    <div>
      <div className="flex min-w-0 items-center gap-1">
        <NavRow
          className="min-w-0 flex-1"
          actionsLabel={msg("{0} 的操作", title)}
          {...(canToggle
            ? {
                actions: (
                  <RowAction
                    label={archived ? msg("恢复") : msg("归档")}
                    icon={archived ? <IconArrowBackUp size={13} /> : <IconArchive size={13} />}
                    onClick={toggleArchive}
                  />
                ),
              }
            : {})}
          icon={<IconMessage />}
          title={title}
          aria-label={group.kind === "supervision" ? msg("持续监督") : undefined}
          trailing={
            compact && group.liveRuns.length > 0 ? (
              <StatusDot
                status={
                  run.queued ? "todo" : run.outcome === "waiting_human" ? "waiting" : "running"
                }
                pulse
              />
            ) : (
              <>
                {group.runCount > 1 && (
                  <span className="shrink-0 whitespace-nowrap tabular-nums">
                    <output aria-label={msg("执行记录数")}>{group.runCount}</output> {msg("次执行")}
                  </span>
                )}
                {!compact && (
                  <span className="shrink-0 whitespace-nowrap">
                    {run.queued ? msg("排队中") : msg(outcome[run.outcome])}
                  </span>
                )}
                <span className="w-[64px] min-w-0 shrink-0 truncate text-right tabular-nums">
                  {agentRelativeTime(run.lastActivity)}
                </span>
              </>
            )
          }
          {...(open
            ? {
                onClick: () => {
                  open();
                  close?.();
                },
              }
            : {})}
        >
          {title}
        </NavRow>
        {controls && group.task && (
          <IconButton
            label={msg("打开工作")}
            onClick={() => s.open({ kind: "task", id: group.task!.id, tab: "detail" })}
          >
            <IconArrowUpRight size={14} />
          </IconButton>
        )}
        {controls && group.liveRuns.length > 0 && (
          <IconButton
            label={msg("停止执行")}
            disabled={actions.busy !== null}
            onClick={() => void actions.cancel(run.id)}
          >
            <IconPlayerStop size={14} />
          </IconButton>
        )}
      </div>
      {controls && group.task && (
        <p className="min-w-0 truncate pl-8 text-[11px] text-text-3">
          {msg(
            "工作状态：{0}",
            msg(
              {
                todo: "待派发",
                running: "运行中",
                waiting: "等你处理",
                review: "待审查",
                done: "已完成",
              }[group.task.status],
            ),
          )}
        </p>
      )}
      {archiveError && (
        <p role="alert" className="min-w-0 break-words text-[12px] text-red">
          {archiveError}
        </p>
      )}
      {actions.error && (
        <div role="alert" className="flex min-w-0 items-center gap-2 text-[12px] text-red">
          <p className="min-w-0 flex-1 break-words">{actions.error}</p>
          <Button size="xs" variant="ghost" onClick={() => void actions.cancel(run.id)}>
            {msg("重试")}
          </Button>
        </div>
      )}
    </div>
  );
}
