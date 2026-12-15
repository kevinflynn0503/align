import { WorkspacesPanel } from "./workspaces.js";
import {
  IconActivity,
  IconAlertTriangle,
  IconArrowMerge,
  IconArrowRight,
  IconArrowUpRight,
  IconCheck,
  IconCpu,
  IconGitBranch,
  IconGitPullRequest,
  IconHash,
  IconChecklist,
  IconMessageCircle,
  IconPlus,
  IconSparkles,
} from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";

import { AgentAvatar, Button, StatusDot } from "../../components/primitives.js";
import { ListItem } from "../../components/transitions.js";
import { STATUS } from "../../data/model.js";
import { Group, Panel, useDefaultLayout } from "react-resizable-panels";

import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import {
  type BoardEntryKind,
  formatRelativeTime,
  useLiveExecution,
  useStore,
  workStateLabel,
  workType,
} from "../../store.js";
import { isWorkBodyResource } from "../../store/work-body.js";
import { workIsClosed } from "../../store/work-types.js";
import { CreateMenu } from "../../components/create-menu.js";
import { ProjectSetupStrip } from "../onboarding/setup-strip.js";
import { FloatingComposer, FLOATING_COMPOSER_PAD } from "../../components/floating-composer.js";
import { PanelHandle, useCollapsiblePanel } from "../../components/panels.js";
import {
  newChannelDraft,
  setCoordinatorPaneOpen,
  useCoordinatorPaneOpen,
} from "../../lib/conversation-panes.js";
import { useCoordinatorChat } from "../coordinator/chat.js";
import { CoordinatorComposer } from "../coordinator/composer.js";
import { ContextSplitView } from "../channel/context-split-view.js";
import { CodeScreen } from "../code/index.js";
import { CoordinatorPane } from "./coordinator-pane.js";

export type ProjectSection = "overview" | "prs" | "workspaces" | "docs";

const ENTRY_KIND_STYLE: Record<BoardEntryKind, string> = {
  completed: "bg-tint-green text-green",
  blocker: "bg-tint-red text-red",
  handoff: "bg-tint-amber text-amber",
  decision: "bg-tint-purple text-purple",
  digest: "bg-tint-green text-green",
  progress: "bg-tint-blue text-blue",
};

function boardKindText(kind: BoardEntryKind): string {
  switch (kind) {
    case "completed":
      return msg("已完成");
    case "blocker":
      return msg("阻塞");
    case "handoff":
      return msg("交接单");
    case "decision":
      return msg("共识决定");
    case "digest":
      return msg("阶段汇合");
    default:
      return msg("过程日志");
  }
}

function BoardKindMark({ kind }: { kind: BoardEntryKind }) {
  switch (kind) {
    case "blocker":
      return <IconAlertTriangle size={11} className="shrink-0" />;
    case "handoff":
      return <IconArrowRight size={11} className="shrink-0" />;
    case "completed":
    case "decision":
      return <IconCheck size={11} className="shrink-0" />;
    default:
      return <IconSparkles size={11} className="shrink-0" />;
  }
}

function ProjectCoordinationSummary({
  onOpenChannel,
}: {
  onOpenChannel: (channelId: string) => void;
}) {
  const s = useStore();
  const live = useLiveExecution();

  const latestBoardEntries = useMemo(
    () =>
      [...s.boardEntries]
        .filter((entry) => entry.kind !== "progress")
        .sort((a, b) => b.seq - a.seq || b.createdAt.localeCompare(a.createdAt))
        .slice(0, 6),
    [s.boardEntries],
  );

  if (live.agentSlots.length === 0 && latestBoardEntries.length === 0) return null;

  return (
    <section className="rounded-2xl bg-panel-2 p-4">
      <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex min-w-0 items-center gap-2">
          <IconCpu size={15} className="shrink-0 text-purple" />
          <span className="min-w-0 truncate text-[13.5px] font-semibold text-text-1">
            {msg("Agent")}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {live.activeCount === 0 && live.queuedCount === 0 ? (
            <span className="inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-panel px-2 text-[11px] text-text-3">
              <span className="size-1.5 shrink-0 rounded-full bg-text-3/60" />
              <span>{msg("当前所有 Agent 空闲")}</span>
            </span>
          ) : (
            <>
              {live.runningCount > 0 && (
                <span className="inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-tint-blue px-2 font-mono text-[11px] tabular-nums text-blue">
                  <span className="size-1.5 animate-pulse rounded-full bg-blue" />
                  <span>{msg("{0} 运行中", live.runningCount)}</span>
                </span>
              )}
              {live.waitingHumanCount > 0 && (
                <span className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-tint-amber px-2 font-mono text-[11px] tabular-nums text-amber">
                  <span>{msg("{0} 待确认", live.waitingHumanCount)}</span>
                </span>
              )}
              {live.queuedCount > 0 && (
                <span className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-panel px-2 font-mono text-[11px] tabular-nums text-text-2">
                  <span>{msg("{0} 排队中", live.queuedCount)}</span>
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Real-time per-Agent fleet slots */}
      {live.agentSlots.length > 0 && (
        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {live.agentSlots.map((slot) => (
            <button
              key={slot.agent.id}
              type="button"
              onClick={() => s.go(`agent:${slot.agent.id}`)}
              className="flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-xl border border-line-1 bg-panel px-3 py-2 text-left transition-colors hover:bg-hover"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AgentAvatar agent={slot.agent} size={22} badge={false} />
                <div className="min-w-0">
                  <div className="min-w-0 truncate text-[12.5px] font-semibold text-text-1">
                    {slot.agent.name}
                  </div>
                  <div className="min-w-0 truncate font-mono text-[10.5px] text-text-3">
                    {slot.agent.providerName}
                  </div>
                </div>
              </div>

              <span
                className={cn(
                  "inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 font-mono text-[10.5px] tabular-nums",
                  slot.waitingCount > 0
                    ? "bg-tint-amber text-amber"
                    : slot.runningCount > 0
                      ? "bg-tint-blue text-blue"
                      : "bg-panel-2 text-text-3",
                )}
              >
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    slot.waitingCount > 0
                      ? "bg-amber"
                      : slot.runningCount > 0
                        ? "animate-pulse bg-blue"
                        : "bg-text-3/60",
                  )}
                />
                <span>
                  {slot.waitingCount > 0
                    ? msg("待确认 {0}/{1}", slot.activeCount, slot.maxConcurrent)
                    : slot.runningCount > 0
                      ? msg("执行中 {0}/{1}", slot.activeCount, slot.maxConcurrent)
                      : msg("空闲 0/{0}", slot.maxConcurrent)}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {latestBoardEntries.length > 0 && (
        <div className="space-y-2">
          {latestBoardEntries.map((entry) => {
            const author = entry.authorAgentId
              ? s.helpers.agentById(entry.authorAgentId)
              : undefined;
            const linkedTask = entry.taskId ? s.helpers.taskById(entry.taskId) : undefined;
            const channelNode =
              entry.scopeType === "channel" ? s.helpers.nodeById(entry.scopeId) : undefined;
            return (
              <div
                key={entry.id}
                className="flex min-w-0 items-start justify-between gap-3 rounded-xl border border-line-1 bg-panel px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11.5px]">
                    {author && <AgentAvatar agent={author} size={16} badge={false} />}
                    <span className="shrink-0 font-semibold text-text-1">
                      {author?.name ?? msg("成员")}
                    </span>
                    <span
                      className={cn(
                        "inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[10.5px] font-medium",
                        ENTRY_KIND_STYLE[entry.kind],
                      )}
                    >
                      <BoardKindMark kind={entry.kind} />
                      <span>{boardKindText(entry.kind)}</span>
                    </span>
                    {channelNode && (
                      <button
                        type="button"
                        onClick={() => onOpenChannel(channelNode.id)}
                        className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-md bg-panel-2 px-1.5 text-[10.5px] text-text-2 hover:bg-hover hover:text-text-1"
                      >
                        <IconHash size={10} className="shrink-0 text-text-3" />
                        <span>{channelNode.title}</span>
                      </button>
                    )}
                    {linkedTask && (
                      <button
                        type="button"
                        onClick={() => s.open({ kind: "task", id: linkedTask.id, tab: "detail" })}
                        className="min-w-0 max-w-[260px] cursor-pointer truncate text-purple hover:underline"
                      >
                        {linkedTask.title}
                      </button>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-text-2">
                    {entry.summary}
                  </p>
                </div>
                <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-text-3">
                  {formatRelativeTime(entry.createdAt)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * Project Global Cockpit (`screens/project/index.tsx`):
 * Overview · PR & Branch Reviews · Context.
 */
export function ProjectScreen({
  projectId: requestedProjectId,
  initialSection = "overview",
}: {
  projectId?: string | undefined;
  initialSection?: ProjectSection | undefined;
}) {
  const s = useStore();
  const live = useLiveExecution();
  const types = s.project?.workTypes;
  const rootNode = useMemo(
    () =>
      (requestedProjectId ? s.nodes.find((n) => n.id === requestedProjectId) : undefined) ??
      s.nodes.find((n) => workType(types, n.workType)?.role === "project") ??
      s.nodes.find((n) => n.parent === null),
    [requestedProjectId, s.nodes, types],
  );
  const projectId = rootNode?.id ?? s.project?.id ?? "align";
  const projectTitle = rootNode?.title ?? s.project?.name ?? "Align";

  const [section, setSection] = useState<ProjectSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [projectId, initialSection]);

  const subtreeIds = useMemo(() => {
    const set = new Set<string>([projectId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of s.nodes) {
        if (n.parent && set.has(n.parent) && !set.has(n.id)) {
          set.add(n.id);
          grew = true;
        }
      }
    }
    return set;
  }, [s.nodes, projectId]);

  const projectChannels = useMemo(() => {
    if (rootNode) {
      return s.nodes.filter(
        (n) => n.parent === rootNode.id && workType(types, n.workType)?.role !== "project",
      );
    }
    return s.nodes.filter((n) => n.parent === null);
  }, [rootNode, s.nodes, types]);

  const projectTasks = useMemo(
    () => (rootNode ? s.tasks.filter((t) => subtreeIds.has(t.node)) : s.tasks),
    [rootNode, s.tasks, subtreeIds],
  );

  const projectDocCount = useMemo(() => {
    return s.contextResources.filter((res) => {
      if (res.kind === "definition" || res.kind === "feedback" || res.navigation === false)
        return false;
      return !isWorkBodyResource(res, s.nodes, s.contextResources);
    }).length;
  }, [s.contextResources, s.nodes]);

  const doneCount = projectTasks.filter((t) => workIsClosed(types, t)).length;
  const totalCount = projectTasks.length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const activeTasks = useMemo(
    () =>
      projectTasks.filter(
        (t) => t.status === "running" || t.status === "waiting" || t.status === "review",
      ),
    [projectTasks],
  );

  const candidateTasks = useMemo(
    () => projectTasks.filter((t) => t.status === "review" || Boolean(t.branch)),
    [projectTasks],
  );

  const channelRollups = useMemo(() => {
    return projectChannels.map((ch) => {
      const sub = new Set<string>([ch.id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const n of s.nodes) {
          if (n.parent && sub.has(n.parent) && !sub.has(n.id)) {
            sub.add(n.id);
            grew = true;
          }
        }
      }
      const tasks = projectTasks.filter((t) => sub.has(t.node));
      const done = tasks.filter((t) => workIsClosed(types, t)).length;
      const running = live.liveRuns.filter(
        (r) => r.channelId === ch.id || (r.nodeId !== undefined && sub.has(r.nodeId)),
      ).length;
      const owner = ch.owner?.kind === "agent" ? s.helpers.agentById(ch.owner) : undefined;
      const prs = tasks.filter((t) => t.status === "review").length;
      return { channel: ch, total: tasks.length, done, running, owner, prs };
    });
  }, [projectChannels, s.nodes, s.helpers, projectTasks, types, live.liveRuns]);

  const navTabs: { id: ProjectSection; label: string; count?: number | undefined }[] = [
    { id: "overview", label: msg("项目总览") },
    { id: "prs", label: msg("PR 与分支"), count: candidateTasks.length },
    { id: "workspaces", label: msg("执行工作区") },
    { id: "docs", label: msg("上下文"), count: projectDocCount },
  ];

  const openChannel = (channelId: string) => s.setRoute({ screen: "channel", channelId });
  const chat = useCoordinatorChat();
  const paneOpen = useCoordinatorPaneOpen();
  // The guide's preview is read-only; the conversation lives in the guide itself.
  const guided = s.windowMode === "guide";
  const paneLayout = useDefaultLayout({
    id: "align.project-chat",
    storage: localStorage,
    onlySaveAfterUserInteractions: true,
  });
  const pane = useCollapsiblePanel(paneOpen && !guided, setCoordinatorPaneOpen, 400);
  const { coordinator, activeRun } = chat;
  const startChannel = () => {
    s.setChatDraft(newChannelDraft());
    setCoordinatorPaneOpen(true);
  };

  return (
    <Group
      id="align.project-chat"
      orientation="horizontal"
      className="h-full min-h-0 w-full"
      defaultLayout={paneOpen && !guided ? paneLayout.defaultLayout : undefined}
      onLayoutChanged={paneLayout.onLayoutChanged}
      data-panel-animating={pane.animating || undefined}
    >
      <Panel id="project-page" minSize={360}>
        <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
          <header
            data-titlebar-row
            className="chrome-pad flex shrink-0 items-center justify-between gap-4 border-b border-line-1 pr-6 [--chrome-pad:24px]"
          >
            <div className="flex min-w-0 items-center gap-3">
              <h1 className="min-w-0 truncate text-[15px] font-semibold text-text-1">
                {projectTitle}
              </h1>
              <button
                type="button"
                onClick={() => setSection("prs")}
                className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md bg-panel-2 px-2 font-mono text-[11px] text-text-3 hover:bg-hover hover:text-text-1"
              >
                <IconGitBranch size={11} className="text-purple" />
                <span>{s.project?.baseBranch ?? "main"}</span>
              </button>

              <nav
                aria-label={msg("项目全局导航")}
                className="ml-1 flex items-center gap-1 overflow-x-auto"
              >
                {navTabs.map((item) => {
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSection(item.id)}
                      className={cn(
                        "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] transition-colors",
                        active
                          ? "bg-selected font-medium text-text-1"
                          : "text-text-3 hover:bg-hover hover:text-text-1",
                      )}
                    >
                      <span>{item.label}</span>
                      {item.count !== undefined && item.count > 0 && (
                        <span className="tabular-nums text-[11px] text-text-3">{item.count}</span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
            <button
              type="button"
              onClick={() => setCoordinatorPaneOpen(!paneOpen)}
              title={
                coordinator ? msg("在右侧与 {0} 对话", coordinator.name) : msg("在右侧与总负责对话")
              }
              aria-pressed={paneOpen}
              className={cn(
                "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12px] transition-colors",
                paneOpen
                  ? "bg-tint-purple font-medium text-purple"
                  : "bg-panel-2 text-text-2 hover:bg-hover hover:text-text-1",
              )}
            >
              {coordinator ? (
                <AgentAvatar agent={coordinator} size={16} badge={false} />
              ) : (
                <IconMessageCircle size={13.5} />
              )}
              <span>{paneOpen ? msg("收起对话") : msg("展开对话")}</span>
            </button>
          </header>

          {section === "overview" && (
            <div className={cn("min-h-0 flex-1 overflow-y-auto px-6 pt-4", FLOATING_COMPOSER_PAD)}>
              <div className="w-full space-y-5">
                <ProjectSetupStrip />
                <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
                  <div className="rounded-2xl bg-panel-2 p-4">
                    <div className="min-w-0 truncate text-[12px] text-text-3">
                      {msg("整体交付进展")}
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="font-mono text-[24px] font-semibold text-text-1">
                        {progressPct}%
                      </span>
                      <span className="min-w-0 truncate text-[11.5px] text-text-3">
                        {msg("已完成 {0} / {1}", doneCount, totalCount)}
                      </span>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-panel">
                      <div
                        style={{ width: `${Math.max(progressPct, totalCount > 0 ? 8 : 0)}%` }}
                        className="h-full rounded-full bg-green"
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl bg-panel-2 p-4">
                    <div className="min-w-0 truncate text-[12px] text-text-3">
                      {msg("正在进行的工作")}
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="font-mono text-[24px] font-semibold text-blue">
                        {activeTasks.length}
                      </span>
                      <span className="min-w-0 truncate text-[11.5px] text-text-3">
                        {msg("个任务活跃推进中")}
                      </span>
                    </div>
                    <div
                      className={cn(
                        "mt-2 min-w-0 truncate text-[11.5px]",
                        live.waitingHumanCount > 0
                          ? "text-amber"
                          : live.runningCount > 0
                            ? "text-blue"
                            : "text-text-3",
                      )}
                    >
                      {live.waitingHumanCount > 0
                        ? msg("{0} 个运行等待你确认", live.waitingHumanCount)
                        : live.runningCount > 0
                          ? live.queuedCount > 0
                            ? msg(
                                "{0} 个 Agent 运行中 · {1} 排队",
                                live.runningCount,
                                live.queuedCount,
                              )
                            : msg("{0} 个 Agent 实时运行中", live.runningCount)
                          : msg("当前所有 Agent 空闲")}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSection("prs")}
                    className="cursor-pointer rounded-2xl bg-panel-2 p-4 text-left transition-colors hover:bg-hover"
                  >
                    <div className="flex items-center justify-between text-[12px] text-text-3">
                      <span className="min-w-0 truncate">{msg("分支")}</span>
                      <IconArrowUpRight size={14} className="shrink-0" />
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="font-mono text-[24px] font-semibold text-purple">
                        {candidateTasks.length}
                      </span>
                      <span className="min-w-0 truncate text-[11.5px] text-text-3">
                        {msg("个分支可审阅")}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSection("docs")}
                    className="cursor-pointer rounded-2xl bg-panel-2 p-4 text-left transition-colors hover:bg-hover"
                  >
                    <div className="flex items-center justify-between text-[12px] text-text-3">
                      <span className="min-w-0 truncate">{msg("项目上下文资料")}</span>
                      <IconArrowUpRight size={14} className="shrink-0" />
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="font-mono text-[24px] font-semibold text-text-1">
                        {projectDocCount}
                      </span>
                      <span className="min-w-0 truncate text-[11.5px] text-text-3">
                        {msg("份已挂载文档")}
                      </span>
                    </div>
                  </button>
                </div>

                <ProjectCoordinationSummary onOpenChannel={openChannel} />

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  <section className="flex flex-col space-y-3 rounded-2xl bg-panel-2 p-4">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-[13.5px] font-semibold text-text-1">
                        <IconActivity size={15} className="shrink-0 text-blue" />
                        <span className="min-w-0 truncate">{msg("进行中")}</span>
                      </span>
                    </div>

                    <div className="space-y-2">
                      {activeTasks.length === 0 ? (
                        <div className="rounded-xl bg-panel p-5 text-center text-[12.5px] text-text-3">
                          {msg("当前暂无正在执行的任务，可进入左侧各 #频道 派发待办工作。")}
                        </div>
                      ) : (
                        activeTasks.map((task) => {
                          const owner = s.helpers.ownerOf(task).agent;
                          const nodePath = s.helpers.nodePath(task.node);
                          const channelName = nodePath[1] ?? nodePath[0] ?? task.node;
                          const stateText = task.runLive
                            ? msg(STATUS[task.status].label)
                            : workStateLabel(types, task) ||
                              (task.status === "running"
                                ? msg("进行中")
                                : msg(STATUS[task.status].label));
                          return (
                            <button
                              key={task.id}
                              type="button"
                              onClick={() => s.open({ kind: "task", id: task.id, tab: "detail" })}
                              className={cn(
                                "flex w-full cursor-pointer flex-col rounded-xl p-3.5 text-left transition-colors hover:bg-hover",
                                task.status === "waiting" ? "bg-tint-amber" : "bg-panel",
                              )}
                            >
                              <div className="flex min-w-0 items-center justify-between gap-2 text-[11.5px]">
                                <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-text-2">
                                  <StatusDot status={task.status} pulse={Boolean(task.runLive)} />
                                  <span className="shrink-0 whitespace-nowrap">{stateText}</span>
                                  <span className="min-w-0 truncate text-text-3">
                                    · #{channelName}
                                  </span>
                                </span>
                                <span className="shrink-0 font-mono text-[11px] text-text-3">
                                  {task.updated}
                                </span>
                              </div>

                              <div className="mt-1.5 min-w-0 truncate text-[13.5px] font-semibold text-text-1">
                                {task.title}
                              </div>

                              {owner && (
                                <div className="mt-2 flex min-w-0 items-center gap-1.5 text-[11.5px] text-text-2">
                                  <AgentAvatar agent={owner} size={16} badge={false} />
                                  <span className="min-w-0 truncate">{owner.name}</span>
                                  <span className="min-w-0 truncate font-mono text-[11px] text-text-3">
                                    · {owner.providerName}
                                  </span>
                                </div>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </section>

                  <section className="flex flex-col space-y-3 rounded-2xl bg-panel-2 p-4">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-[13.5px] font-semibold text-text-1">
                        <IconGitPullRequest size={15} className="shrink-0 text-purple" />
                        <span className="min-w-0 truncate">{msg("待审查")}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setSection("prs")}
                        className="shrink-0 cursor-pointer whitespace-nowrap text-[12px] text-text-3 hover:text-text-1"
                      >
                        {msg("查看分支历史 ›")}
                      </button>
                    </div>

                    <div className="space-y-2">
                      {candidateTasks.length === 0 ? (
                        <div className="rounded-xl bg-panel p-5 text-center text-[12.5px] text-text-3">
                          {msg("当前没有待合入的候选改动分支。")}
                        </div>
                      ) : (
                        candidateTasks.map((task) => {
                          const owner = s.helpers.ownerOf(task).agent;
                          return (
                            <div
                              key={task.id}
                              className="flex flex-col justify-between space-y-2.5 rounded-xl bg-panel p-3.5"
                            >
                              <div>
                                <div className="flex min-w-0 items-center justify-between gap-2 text-[11.5px]">
                                  <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-purple">
                                    <IconGitPullRequest size={13} className="shrink-0" />
                                    <span className="min-w-0 truncate">
                                      {task.branch ?? `agent/${task.id}`} →{" "}
                                      {s.project?.baseBranch ?? "main"}
                                    </span>
                                  </span>
                                  {task.status === "review" && (
                                    <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-purple">
                                      {msg("待审查")}
                                    </span>
                                  )}
                                </div>

                                <div className="mt-1 min-w-0 truncate text-[13.5px] font-semibold text-text-1">
                                  {task.title}
                                </div>

                                {owner && (
                                  <div className="mt-1 min-w-0 truncate text-[11.5px] text-text-3">
                                    {owner.name} · {owner.providerName}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center justify-end gap-2">
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  onClick={() =>
                                    s.open({
                                      kind: "task",
                                      id: task.id,
                                      tab: "detail",
                                      pane: "diff",
                                    })
                                  }
                                >
                                  {msg("审阅改动")}
                                </Button>
                                {task.status === "review" && (
                                  <Button
                                    variant="primary"
                                    size="xs"
                                    leftSection={<IconArrowMerge size={13} />}
                                    onClick={() => void s.merge(task.id)}
                                  >
                                    {msg("合并")}
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </section>
                </div>

                <section className="space-y-2.5">
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <div className="min-w-0 truncate px-1 text-[13px] font-semibold text-text-2">
                      {msg("各频道推进态势（点击进入对应频道工作树）")}
                    </div>
                    <CreateMenu
                      choices={[
                        {
                          id: "channel",
                          label: msg("通过对话新建频道"),
                          icon: <IconMessageCircle size={14} />,
                          isDefault: true,
                          onSelect: startChannel,
                        },
                        {
                          id: "task",
                          label: msg("新建任务"),
                          icon: <IconChecklist size={14} />,
                          onSelect: () => s.openNewTask(),
                        },
                      ]}
                      trigger={
                        <Button variant="ghost" size="xs" leftSection={<IconPlus size={13} />}>
                          {msg("新建")}
                        </Button>
                      }
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
                    {channelRollups.map(({ channel, total, done, running, owner, prs }, index) => {
                      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                      return (
                        <ListItem key={channel.id} index={index} className="flex min-w-0">
                          <button
                            type="button"
                            onClick={() => openChannel(channel.id)}
                            className="flex w-full cursor-pointer flex-col justify-between rounded-2xl bg-panel-2 p-4 text-left transition-colors hover:bg-hover"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="flex min-w-0 items-center gap-1 text-[14px] font-semibold text-text-1">
                                  <IconHash size={14} className="shrink-0 text-text-3" />
                                  <span className="min-w-0 truncate">{channel.title}</span>
                                </span>
                                <IconArrowUpRight size={14} className="shrink-0 text-text-3" />
                              </div>
                              <p className="mt-1 line-clamp-2 text-[11.5px] text-text-3">
                                {channel.summary || msg("频道工作树")}
                              </p>
                            </div>

                            <div className="mt-4 space-y-2">
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel">
                                <div
                                  style={{ width: `${Math.max(pct, running > 0 ? 22 : 6)}%` }}
                                  className="h-full rounded-full bg-purple"
                                />
                              </div>
                              <div className="flex min-w-0 items-center justify-between gap-2 text-[11px] text-text-3">
                                <span className="min-w-0 truncate">
                                  {msg("已完成 {0}/{1}", done, total)}
                                  {prs > 0 ? ` · ${prs} PR` : ""}
                                </span>
                                <span className="shrink-0 whitespace-nowrap">
                                  {owner ? owner.name : msg("自动调度")}
                                </span>
                              </div>
                            </div>
                          </button>
                        </ListItem>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>
          )}

          {section === "prs" && (
            <div className="min-h-0 flex-1 overflow-hidden">
              <CodeScreen />
            </div>
          )}

          {section === "workspaces" && <WorkspacesPanel />}

          {section === "docs" && (
            <div className="min-h-0 flex-1 overflow-hidden">
              <ContextSplitView
                channels={projectChannels}
                projectId={projectId}
                projectName={projectTitle}
              />
            </div>
          )}

          {!paneOpen && !guided && (
            <FloatingComposer>
              <CoordinatorComposer
                layout="pill"
                onSend={async (text, attachments) => {
                  if (!coordinator) {
                    setCoordinatorPaneOpen(true);
                    return false;
                  }
                  setCoordinatorPaneOpen(true);
                  return chat.send(text, attachments);
                }}
                initialText={s.chatDraft}
                onDraftChange={s.setChatDraft}
                agent={coordinator}
                running={Boolean(activeRun)}
                onStop={activeRun ? () => s.stopRun(activeRun.id) : undefined}
                disabled={Boolean(activeRun?.waiting)}
                placeholder={
                  coordinator ? msg("和 {0} 说点什么", coordinator.name) : msg("和总负责说点什么")
                }
              />
            </FloatingComposer>
          )}
        </div>
      </Panel>
      <PanelHandle />
      <Panel
        id="project-chat"
        collapsible
        collapsedSize={0}
        minSize={320}
        maxSize={560}
        defaultSize={paneOpen && !guided ? 400 : 0}
        groupResizeBehavior="preserve-pixel-size"
        panelRef={pane.panelRef}
        onResize={pane.onResize}
      >
        <div
          className="flex h-full flex-col border-l border-line-1"
          style={{
            minWidth: 320,
            visibility: paneOpen && !guided ? "visible" : "hidden",
            transition: paneOpen && !guided ? "none" : "visibility 0s linear 0.3s",
          }}
        >
          {(paneOpen && !guided) || pane.animating ? (
            <CoordinatorPane chat={chat} onClose={() => setCoordinatorPaneOpen(false)} />
          ) : null}
        </div>
      </Panel>
    </Group>
  );
}
