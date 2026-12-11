// Project-team profile cards. Multica 00e24a8 agent-profile-card.tsx informs identity hierarchy;
// task activity and complete history have one owner in the member detail.
import { Menu } from "@mantine/core";
import { IconDots } from "@tabler/icons-react";
import { AgentAvatar, Button, IconButton } from "../../components/primitives.js";
import type { Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import {
  agentGroupRun,
  agentRuntimeStatus,
  agentWorkloadLabel,
  useAgentState,
  useStore,
} from "../../store.js";
import { RuntimeStatusChip } from "../settings/runtimes.js";
import { AgentConversationButton } from "./conversation-button.js";
import { AgentReadState } from "./data-state.js";

export function AgentTile({
  a,
  onEdit,
  onCopy,
  onArchive,
  onRestore,
  busy = false,
}: {
  a: Agent;
  onEdit: () => void;
  onCopy: () => void;
  onArchive: () => void;
  onRestore: () => void;
  busy?: boolean;
}) {
  const s = useStore(),
    query = useAgentState(a.id);
  const state = query.state;
  const runtime = s.runtimes.find((item) => item.id === a.runtime);
  const lead = a.id === s.project?.coordinatorId;
  const open = () => s.go(`agent:${a.id}`);
  const openState = () => {
    const group = state?.currentGroup;
    if (state?.load.kind === "waiting" && group?.task) {
      s.open({ kind: "task", id: group.task.id, tab: "chat", runId: agentGroupRun(group).id });
    } else if (state?.load.kind === "waiting" && group?.conversationId)
      s.go(`conversation:${group.conversationId}`);
    else open();
  };
  const status = a.archived ? msg("已归档") : state ? agentWorkloadLabel(state) : msg("状态未知");
  return (
    <article
      aria-label={a.name}
      tabIndex={0}
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest("button,a,[role=menuitem]")) open();
      }}
      onKeyDown={(event) => {
        if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) {
          event.preventDefault();
          open();
        }
      }}
      className="flex h-full min-h-[212px] min-w-0 cursor-pointer flex-col gap-3 rounded-xl border border-line-1 bg-panel p-5 transition-colors hover:border-line-2"
    >
      <div className="flex min-w-0 items-start gap-3">
        <AgentAvatar agent={a} size={40} badge={false} />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={open}
            className="block max-w-full min-w-0 truncate text-left text-[16px] font-semibold"
          >
            {a.name}
          </button>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            {lead && (
              <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-purple px-1.5 py-0.5 text-[10px] text-purple">
                {msg("总负责")}
              </span>
            )}
            <button
              type="button"
              onClick={openState}
              className="min-w-0 truncate text-left text-[12px] text-text-3 hover:text-text-1"
              aria-label={msg("查看 {0} 的状态：{1}", a.name, status)}
            >
              {status}
            </button>
          </div>
        </div>
      </div>
      <p
        className="line-clamp-2 min-w-0 flex-1 break-words text-[13px] leading-5 text-text-3"
        title={a.description}
      >
        {a.description || msg("尚未填写简介")}
      </p>
      <div
        className="flex min-w-0 items-center gap-2 text-[12px] text-text-3"
        title={`${runtime?.name ?? a.providerName} · ${a.model || msg("默认模型")}`}
      >
        <span className="min-w-0 flex-1 truncate">
          {runtime?.name ?? a.providerName} · {a.model || msg("默认模型")}
        </span>
        <RuntimeStatusChip status={agentRuntimeStatus(state, runtime)} />
      </div>
      <AgentReadState pending={query.isPending} error={query.error} retry={query.refetch} />
      <div className="mt-auto flex min-w-0 items-center justify-between gap-2 pt-1">
        {a.archived ? (
          <Button variant="ghost" size="xs" disabled={busy} onClick={onRestore}>
            {msg("恢复智能体")}
          </Button>
        ) : (
          <AgentConversationButton agent={a} compact label={msg("私信")} />
        )}
        <Menu position="bottom-end" width={170}>
          <Menu.Target>
            <IconButton label={msg("成员操作")} disabled={busy}>
              <IconDots size={17} />
            </IconButton>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item onClick={onEdit}>{msg("编辑资料")}</Menu.Item>
            <Menu.Item onClick={onCopy}>{msg("复制智能体")}</Menu.Item>
            {!a.archived && <Menu.Item onClick={onArchive}>{msg("归档智能体")}</Menu.Item>}
          </Menu.Dropdown>
        </Menu>
      </div>
    </article>
  );
}
