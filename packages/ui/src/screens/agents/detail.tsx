// Information hierarchy reference: Multica 00e24a8 agent-detail-page.tsx,
// agent-overview-pane.tsx and agent-overview-summary.tsx. Align owns all data and actions.
import { Menu, Tabs } from "@mantine/core";
import {
  IconArrowLeft,
  IconCopy,
  IconDots,
  IconFolder,
  IconPlayerPlay,
  IconRobot,
  IconServer,
} from "@tabler/icons-react";
import { useState } from "react";
import { AgentAvatar, Button, IconButton, StatusText } from "../../components/primitives.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { agentRuntimeStatus, agentWorkloadLabel, useAgentState, useStore } from "../../store.js";
import { RuntimeStatusChip } from "../settings/runtimes.js";
import { AgentEditor } from "./editor.js";
import { AgentCapabilities } from "./capabilities.js";
import { AgentConversationButton } from "./conversation-button.js";
import { AgentReadState } from "./data-state.js";
import { AgentOverview, AgentWork } from "./overview.js";
import { AgentSettings } from "./settings.js";
import { agentOperationError } from "./operations.js";

type Tab = "overview" | "runs" | "capabilities" | "settings";
let requestedTab: Tab | null = null;
export function openAgentTab(tab: Tab): void {
  requestedTab = tab;
}

export function AgentDetailScreen({ id }: { id: string }) {
  const s = useStore(),
    query = useAgentState(id);
  const [copying, setCopying] = useState(false),
    [restoring, setRestoring] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const first = requestedTab ?? "overview";
    requestedTab = null;
    return first;
  });
  const [visited, setVisited] = useState<ReadonlySet<Tab>>(() => new Set([tab]));
  const agent = s.agents.find((item) => item.id === id);
  const state = query.state,
    load = state?.load;
  const runtime = s.runtimes.find((item) => item.id === agent?.runtime);
  const lead = s.project?.coordinatorId === agent?.id;
  const select = (value: string | null) => {
    if (!value) return;
    const next = value as Tab;
    setTab(next);
    setVisited((current) => new Set([...current, next]));
  };
  const tabs = [
    { value: "overview", label: msg("概览") },
    { value: "runs", label: msg("工作") },
    { value: "capabilities", label: msg("能力") },
    { value: "settings", label: msg("设置") },
  ] as const;
  return (
    <div className="h-full min-h-0 min-w-0 overflow-y-auto [scrollbar-gutter:stable]">
      <div className="border-b border-line-1">
        <div className="mx-auto max-w-[1080px] pb-6 pl-6 pr-6 lg:pr-8">
          <div
            data-titlebar-row
            // only the title row clears the window controls; the profile under it stays flush left
            className="chrome-pad -ml-6 mb-3 flex min-w-0 items-center gap-2 text-[12px] text-text-3 [--chrome-pad:24px]"
          >
            <button
              type="button"
              onClick={() => s.go("agents")}
              aria-label={msg("返回小队")}
              className="inline-flex h-(--row) min-w-0 items-center gap-1.5 rounded-md hover:text-text-1"
            >
              <IconArrowLeft size={14} className="shrink-0" />
              <span className="min-w-0 truncate">{msg("小队")}</span>
            </button>
            <span aria-hidden>/</span>
            <span className="min-w-0 truncate text-text-2">{agent?.name ?? id}</span>
          </div>
          {agent ? (
            <div className="flex min-w-0 items-start gap-5">
              <AgentAvatar agent={agent} size={64} badge={false} />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <h1 className="min-w-0 max-w-full truncate text-[28px] font-semibold tracking-[-0.02em]">
                    {agent.name}
                  </h1>
                  <RuntimeStatusChip status={agentRuntimeStatus(state, runtime)} />
                  {agent.archived ? (
                    <span className="shrink-0 whitespace-nowrap rounded-md bg-block px-2 py-1 text-[12px] text-text-3">
                      {msg("已归档")}
                    </span>
                  ) : state && load ? (
                    <StatusText
                      status={
                        load.kind === "idle" || load.kind === "queued"
                          ? "todo"
                          : load.kind === "waiting"
                            ? "waiting"
                            : "running"
                      }
                      label={agentWorkloadLabel(state)}
                      colored
                    />
                  ) : null}
                  {lead && (
                    <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-purple px-2 py-1 text-[11px] text-purple">
                      {msg("总负责")}
                    </span>
                  )}
                  <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
                    {!agent.archived && (
                      <AgentConversationButton agent={agent} label={msg("私信")} />
                    )}
                    {!agent.archived && (
                      <Button
                        variant="primary"
                        size="md"
                        leftSection={<IconPlayerPlay size={15} />}
                        onClick={() => s.openNewTask(undefined, "", agent.id)}
                      >
                        {msg("分配工作")}
                      </Button>
                    )}
                    <Menu position="bottom-end" width={180}>
                      <Menu.Target>
                        <IconButton label={msg("成员操作")}>
                          <IconDots size={18} />
                        </IconButton>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item
                          leftSection={<IconCopy size={14} />}
                          onClick={() => setCopying(true)}
                        >
                          {msg("复制智能体")}
                        </Menu.Item>
                        {lead && !agent.archived && (
                          <Menu.Item onClick={() => s.go("chat")}>{msg("前台对话")}</Menu.Item>
                        )}
                      </Menu.Dropdown>
                    </Menu>
                    {agent.archived && (
                      <Button
                        variant="primary"
                        loading={restoring}
                        onClick={() => {
                          setRestoring(true);
                          setError(null);
                          void s
                            .updateAgent(agent.id, { archived: false })
                            .catch((cause) => setError(agentOperationError(cause)))
                            .finally(() => setRestoring(false));
                        }}
                      >
                        {msg("恢复智能体")}
                      </Button>
                    )}
                  </div>
                </div>
                <p
                  className="mt-3 line-clamp-3 max-w-[900px] break-words text-[14px] leading-relaxed text-text-3"
                  title={agent.description}
                >
                  {agent.description || msg("尚未填写简介")}
                </p>
                <div className="mt-4 flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-text-3">
                  <span
                    className="inline-flex min-w-0 max-w-[260px] items-center gap-2"
                    title={agent.model}
                  >
                    <IconRobot size={15} className="shrink-0" />
                    <span className="min-w-0 truncate">{agent.model || msg("默认模型")}</span>
                  </span>
                  <span className="inline-flex min-w-0 max-w-[260px] items-center gap-2">
                    <IconServer size={15} className="shrink-0" />
                    <span className="min-w-0 truncate">{runtime?.name ?? agent.providerName}</span>
                  </span>
                  <span
                    className="inline-flex min-w-0 max-w-[260px] items-center gap-2"
                    title={s.project?.repoRoot}
                  >
                    <IconFolder size={15} className="shrink-0" />
                    <span className="min-w-0 truncate">{s.project?.name ?? "—"}</span>
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <p role="alert" className="text-[13px] text-text-3">
              {msg("这个智能体已不可用")}
            </p>
          )}
          {agent?.archived && (
            <p role="status" className="mt-4 text-[12px] text-text-3">
              {msg("智能体已归档，配置与历史记录仍保留。")}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 text-[12px] text-red">
              {error}
            </p>
          )}
          <AgentReadState pending={query.isPending} error={query.error} retry={query.refetch} />
        </div>
      </div>
      {agent && (
        <Tabs value={tab} onChange={select} unstyled className="min-w-0">
          <div className="sticky top-0 z-10 border-b border-line-1 bg-panel">
            <Tabs.List
              aria-label={msg("智能体详情")}
              className="mx-auto flex max-w-[1080px] min-w-0 gap-2 overflow-x-auto px-6 py-2.5 lg:px-8"
            >
              {tabs.map((item) => (
                <Tabs.Tab
                  key={item.value}
                  value={item.value}
                  className={cn(
                    "h-(--row) min-w-0 shrink-0 rounded-md px-4 text-[13px] transition-colors",
                    tab === item.value
                      ? "bg-selected font-medium text-text-1"
                      : "text-text-3 hover:bg-hover",
                  )}
                >
                  <span className="min-w-0 truncate">{item.label}</span>
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </div>
          <div className="min-w-0">
            <Tabs.Panel value="overview" className="mx-auto max-w-[1080px] px-6 py-7 lg:px-8">
              {state && <AgentOverview agent={agent} state={state} />}
            </Tabs.Panel>
            <Tabs.Panel value="runs" className="mx-auto max-w-[1080px] px-6 py-7 lg:px-8">
              {visited.has("runs") && <AgentWork agent={agent} />}
            </Tabs.Panel>
            <Tabs.Panel value="capabilities" className="mx-auto max-w-[1080px]">
              {visited.has("capabilities") && (
                <AgentCapabilities key={`${s.project?.repoRoot}:${agent.id}`} agent={agent} />
              )}
            </Tabs.Panel>
            <Tabs.Panel value="settings" className="mx-auto max-w-[1080px] px-6 py-7 lg:px-8">
              {visited.has("settings") && (
                <AgentSettings key={`${s.project?.repoRoot}:${agent.id}`} agent={agent} />
              )}
            </Tabs.Panel>
          </div>
        </Tabs>
      )}
      {copying && agent && (
        <AgentEditor
          agent={null}
          duplicateSource={agent}
          opened
          onClose={() => setCopying(false)}
        />
      )}
    </div>
  );
}
