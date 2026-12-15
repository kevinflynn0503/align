import { Menu, Modal, Tooltip } from "@mantine/core";
import {
  IconApps,
  IconArrowUpRight,
  IconCheck,
  IconClipboardList,
  IconCode,
  IconExternalLink,
  IconFileText,
  IconFolder,
  IconHash,
  IconDots,
  IconEdit,
  IconLink,
  IconMessageCircle,
  IconPin,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconShieldCheck,
  IconSitemap,
  IconTrash,
  IconUsers,
  IconX,
} from "@tabler/icons-react";
import { type CSSProperties, useEffect, useMemo, useState } from "react";

import { BlackboardFeed } from "../../components/board/blackboard-feed.js";
import { DeleteWorkModal, type DeleteTarget } from "../../components/confirm-modal.js";
import { AgentAvatar, AvatarStack, Button } from "../../components/primitives.js";
import { Revealer, RowAction, RowActions } from "../../components/row-actions.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useShell } from "../../shell/shell-context.js";
import { type ChannelPin, useBoardEntries, useLiveExecution, useStore } from "../../store.js";
import { isWorkBodyResource } from "../../store/work-body.js";
import { workIsClosed } from "../../store/work-types.js";
import { FileScreen } from "../files/index.js";
import { resolveChannelAgent } from "./channel-agent.js";
import { ChannelFloatingComposer } from "./channel-floating-composer.js";
import { ContextSplitView } from "./context-split-view.js";
import { PersonalAppMount } from "./personal-app-slot.js";
import { ChannelWorkTree } from "./work-tree.js";

type ActiveChannelView = "tree" | "context" | "board" | `pin:${string}` | `app:${string}`;

function isDesktopShell(): boolean {
  return typeof window !== "undefined" && ("alignDesktop" in window || "alignHost" in window);
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function PinnedWebStage({ pin }: { pin: ChannelPin }) {
  const [refreshTick, setRefreshTick] = useState(0);
  const safeUrl = isSafeHttpUrl(pin.target);
  const desktop = isDesktopShell();

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-panel">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line-1 px-4 text-[12px]">
        <Tooltip label={msg("刷新页面")}>
          <button
            type="button"
            onClick={() => setRefreshTick((v) => v + 1)}
            aria-label={msg("刷新页面")}
            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-text-3 hover:bg-hover hover:text-text-1"
          >
            <IconRefresh size={13} />
          </button>
        </Tooltip>
        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-text-3">
          {pin.target}
        </span>
        {safeUrl && (
          <a
            href={pin.target}
            target="_blank"
            rel="noreferrer"
            title={msg("浏览器打开")}
            aria-label={msg("浏览器打开")}
            className="grid size-6 shrink-0 place-items-center rounded-md text-text-3 hover:bg-hover hover:text-text-1"
          >
            <IconExternalLink size={13} />
          </a>
        )}
      </div>

      {!safeUrl ? (
        <div className="flex min-h-0 flex-1 items-center justify-center px-6 text-center text-[13px] text-text-3">
          {msg("仅支持通过 http 或 https 加载置顶外部网页。")}
        </div>
      ) : desktop ? (
        <div key={refreshTick} className="flex min-h-0 flex-1 flex-col bg-panel">
          <webview
            src={pin.target}
            partition="persist:align-web"
            className="min-h-0 w-full flex-1 border-0 bg-panel"
          />
        </div>
      ) : (
        <div key={refreshTick} className="flex min-h-0 flex-1 flex-col bg-panel">
          <iframe
            title={pin.title}
            src={pin.target}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            referrerPolicy="no-referrer"
            className="min-h-0 w-full flex-1 border-0 bg-panel"
          />
        </div>
      )}
    </div>
  );
}

/**
 * Feishu-Group-Style `# 频道` Screen:
 * - Row 1 (Group Chat Header): `#` badge + Channel Title + Member Avatar Stack (`👥 N`) + running count + summary + Right toolbar (`搜索 · 编辑 · 设置 · 详情`)
 * - Row 2 (Feishu Top Pinned Strip): `工作树` · `上下文` | `channelPins` + tagged `personalApps` + `+ 置顶` menu
 * - `300px` Right Inspector: Channel responsibilities, assigned Agents, `paths` code boundaries, and channel execution switches
 */
export function ChannelScreen({ channelId }: { channelId: string }) {
  const s = useStore();
  const shell = useShell();
  const live = useLiveExecution();
  const { entries: channelBoardEntries } = useBoardEntries({
    scopeType: "channel",
    scopeId: channelId,
    excludeProgress: true,
    limit: 100,
  });
  const boardBadgeCount = useMemo(
    () => channelBoardEntries.filter((entry) => entry.kind !== "progress").length,
    [channelBoardEntries],
  );
  const channel = s.nodes.find((n) => n.id === channelId);

  const [view, setView] = useState<ActiveChannelView>(() => {
    const initial = globalThis.localStorage?.getItem("align.channel.view");
    return initial === "context" || initial === "board" ? initial : "tree";
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [configOpen, setConfigOpen] = useState(false);

  const [draftTitle, setDraftTitle] = useState("");
  const [draftSummary, setDraftSummary] = useState("");
  const [newPathInput, setNewPathInput] = useState("");

  const worktreeIsolation = channel?.policy?.worktreeIsolation ?? true;
  const adversarialGate = channel?.policy?.adversarialGate ?? false;
  const autoInjectPinnedDocs = channel?.policy?.autoInjectPinnedDocs ?? true;
  const [subModuleName, setSubModuleName] = useState("");

  useEffect(() => {
    setDraftTitle(channel?.title ?? "");
    setDraftSummary(channel?.summary ?? "");
  }, [channel?.id, channel?.title, channel?.summary]);

  const updateChannelPolicy = (
    key: "worktreeIsolation" | "adversarialGate" | "autoInjectPinnedDocs",
    value: boolean,
  ) => {
    if (!channel) return;
    void s.saveNode({
      id: channel.id,
      title: channel.title,
      parent: channel.parent,
      owner: channel.owner,
      summary: channel.summary,
      paths: channel.paths,
      docs: channel.docs,
      policy: {
        worktreeIsolation,
        adversarialGate,
        autoInjectPinnedDocs,
        [key]: value,
      },
    });
  };

  const [pinWebModalOpen, setPinWebModalOpen] = useState(false);
  const [newPinTitle, setNewPinTitle] = useState("");
  const [newPinUrl, setNewPinUrl] = useState("");
  const [newPinNote, setNewPinNote] = useState("");
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);

  const subtreeIds = useMemo(() => {
    const set = new Set<string>([channelId]);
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
  }, [s.nodes, channelId]);

  const subtreeNodes = useMemo(
    () => s.nodes.filter((n) => subtreeIds.has(n.id)),
    [s.nodes, subtreeIds],
  );

  const channelTasks = useMemo(
    () => s.tasks.filter((t) => subtreeIds.has(t.node)),
    [s.tasks, subtreeIds],
  );

  const openTaskCount = useMemo(
    () => channelTasks.filter((t) => !workIsClosed(s.project?.workTypes, t)).length,
    [channelTasks, s.project?.workTypes],
  );

  const channelLiveRuns = useMemo(
    () =>
      live.liveRuns.filter(
        (entry) =>
          entry.channelId === channelId ||
          (entry.nodeId !== undefined && subtreeIds.has(entry.nodeId)),
      ),
    [live.liveRuns, channelId, subtreeIds],
  );

  const liveRunningCount = useMemo(
    () => channelLiveRuns.filter((r) => r.phase === "running").length,
    [channelLiveRuns],
  );
  const liveWaitingCount = useMemo(
    () => channelLiveRuns.filter((r) => r.phase === "waiting_human").length,
    [channelLiveRuns],
  );
  const liveQueuedCount = useMemo(
    () => channelLiveRuns.filter((r) => r.phase === "queued").length,
    [channelLiveRuns],
  );

  const channelMembers = useMemo(() => {
    const ids = new Set<string>();
    if (channel?.owner?.kind === "agent") ids.add(channel.owner.id);
    for (const n of subtreeNodes) {
      if (n.owner?.kind === "agent") ids.add(n.owner.id);
    }
    for (const t of channelTasks) {
      if (t.assignee?.kind === "agent") ids.add(t.assignee.id);
    }
    const found = s.agents.filter((a) => !a.archived && ids.has(a.id));
    return found.length > 0 ? found : s.agents.filter((a) => !a.archived).slice(0, 2);
  }, [channel, subtreeNodes, channelTasks, s.agents]);

  const contextFiles = useMemo(() => {
    const docPaths = new Set(subtreeNodes.flatMap((n) => n.docs));
    return s.contextResources.filter((res) => {
      if (res.kind === "definition" || res.kind === "feedback" || res.navigation === false)
        return false;
      if (isWorkBodyResource(res, s.nodes, s.contextResources)) return false;
      return (res.ownerId && subtreeIds.has(res.ownerId)) || docPaths.has(res.path);
    });
  }, [s.contextResources, s.nodes, subtreeNodes, subtreeIds]);

  const pins = useMemo(
    () => s.channelPins.filter((pin) => pin.channelId === channelId),
    [s.channelPins, channelId],
  );

  const pinnedPersonalApps = useMemo(
    () => s.personalApps.filter((a) => a.pinnedChannelIds.includes(channelId)),
    [s.personalApps, channelId],
  );

  const pinnedDocPaths = useMemo(
    () => new Set(pins.filter((p) => p.kind === "doc").map((p) => p.target)),
    [pins],
  );

  useEffect(() => {
    setView("tree");
    setSearchQuery("");
    setSearchOpen(false);
  }, [channelId]);

  const removePin = (pinId: string) => {
    void s.removeChannelPin(pinId);
    if (view === `pin:${pinId}`) setView("tree");
  };

  const toggleAppOnChannel = (appId: string, appTitle?: string) => {
    const app = s.personalApps.find((a) => a.manifest.id === appId);
    if (!app) return;
    const exists = app.pinnedChannelIds.includes(channelId);
    const next = exists
      ? app.pinnedChannelIds.filter((c) => c !== channelId)
      : [...app.pinnedChannelIds, channelId];
    void s.setPersonalAppChannels(appId, next);
    if (!exists) {
      setView(`app:${appId}`);
    } else if (view === `app:${appId}`) {
      setView("tree");
    }
  };

  const handleSelectPinnedTab = (pin: ChannelPin) => {
    if (pin.kind === "doc") {
      s.navigate({ file: pin.target }, { replace: true });
    }
    setView(`pin:${pin.id}`);
  };

  const channelInfoDirty =
    Boolean(channel) &&
    (draftTitle.trim() !== (channel?.title ?? "") ||
      draftSummary.trim() !== (channel?.summary ?? ""));

  const handleSaveChannelInfo = () => {
    if (!channel || !draftTitle.trim()) return;
    void s.saveNode({
      ...channel,
      title: draftTitle.trim(),
      summary: draftSummary.trim(),
    });
  };

  const handleAddCodePath = () => {
    if (!channel || !newPathInput.trim()) return;
    const p = newPathInput.trim();
    if (!channel.paths.includes(p)) {
      void s.saveNode({ ...channel, paths: [...channel.paths, p] });
    }
    setNewPathInput("");
  };

  const handleRemoveCodePath = (targetPath: string) => {
    if (!channel) return;
    void s.saveNode({
      ...channel,
      paths: channel.paths.filter((p) => p !== targetPath),
    });
  };

  const handleCreateSubModule = () => {
    if (!channel || !subModuleName.trim()) return;
    const name = subModuleName.trim();
    setSubModuleName("");
    void s.saveNode({
      title: name,
      parent: channel.id,
      owner: null,
      ownerLabel: "",
      summary: "",
      paths: [],
      docs: [],
      workType: "module",
    });
  };

  const closePinWebModal = () => {
    setNewPinTitle("");
    setNewPinUrl("");
    setNewPinNote("");
    setEditingPinId(null);
    setPinWebModalOpen(false);
  };

  const startEditPin = (pin: ChannelPin) => {
    setEditingPinId(pin.id);
    setNewPinTitle(pin.title);
    setNewPinUrl(pin.target);
    setNewPinNote(pin.subtitle ?? "");
    setPinWebModalOpen(true);
  };

  const handleConfirmPinWeb = async () => {
    const title = newPinTitle.trim();
    if (!title) return;
    const rawUrl = newPinUrl.trim() || "https://docs.workspace.local/reference";
    const normalizedUrl =
      rawUrl.startsWith("http://") || rawUrl.startsWith("https://") ? rawUrl : `https://${rawUrl}`;
    const saved = await s.saveChannelPin({
      ...(editingPinId ? { id: editingPinId } : {}),
      channelId,
      kind: "web",
      title,
      target: normalizedUrl,
      ...(newPinNote.trim() ? { subtitle: newPinNote.trim() } : {}),
    });
    closePinWebModal();
    if (saved) setView(`pin:${saved.id}`);
  };

  if (!channel) {
    return (
      <div className="flex h-full items-center justify-center text-[13px] text-text-3">
        {msg("未找到该频道节点")}
      </div>
    );
  }

  const activePin = view.startsWith("pin:") ? pins.find((p) => `pin:${p.id}` === view) : undefined;

  const activePinnedApp = view.startsWith("app:")
    ? pinnedPersonalApps.find((a) => `app:${a.manifest.id}` === view)
    : undefined;

  const totalPinBadges = pins.length + pinnedPersonalApps.length;
  const leadOwner = s.helpers.agentById(channel.owner);
  const channelAgent = resolveChannelAgent(s, channel);
  // The pane carries its own composer once it is open.
  const composerShown = !shell.channelChatOpen;

  return (
    <div className="flex h-full min-h-0 min-w-0 w-full flex-col overflow-hidden">
      {/* Only the title row shares the line with the window controls; the rows under it stay flush
          left whether the sidebar is open or collapsed. */}
      <header className="shrink-0 border-b border-line-1 pr-5">
        {/* Row 1: Channel Identity + Minimal 3-Action Toolbar: the title row */}
        <div
          data-titlebar-row
          className="chrome-pad flex min-w-0 items-center justify-between gap-3 [--chrome-pad:20px]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Tooltip label={msg("查看与配置频道信息")}>
              <button
                type="button"
                onClick={() => setConfigOpen((v) => !v)}
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl bg-tint-purple text-purple transition-colors hover:bg-hover"
              >
                <IconHash size={18} stroke={2.2} />
              </button>
            </Tooltip>

            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="min-w-0 truncate text-[15.5px] font-semibold text-text-1">
                  <button
                    type="button"
                    onClick={() => setConfigOpen((v) => !v)}
                    title={msg("频道信息")}
                    className="max-w-full min-w-0 cursor-pointer truncate text-left transition-colors hover:text-purple"
                  >
                    {channel.title}
                  </button>
                </h1>

                <button
                  type="button"
                  onClick={() => setConfigOpen((v) => !v)}
                  title={msg("查看频道协作智能体与成员")}
                  className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-panel-2 px-2 text-[11.5px] leading-none text-text-2 transition-colors hover:bg-hover hover:text-text-1"
                >
                  <AvatarStack agents={channelMembers.slice(0, 3)} size={15} />
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-[11px] leading-none tabular-nums text-text-3">
                    <IconUsers size={11.5} className="shrink-0" />
                    <span>{channelMembers.length + 1}</span>
                  </span>
                </button>

                {liveRunningCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setView("board")}
                    className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md bg-tint-blue px-2 text-[11px] text-blue transition-colors hover:bg-hover"
                  >
                    <span className="size-1.5 animate-pulse rounded-full bg-blue" />
                    <span>{msg("{0} 运行中", liveRunningCount)}</span>
                  </button>
                )}

                {liveWaitingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setView("board")}
                    className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md bg-tint-amber px-2 text-[11px] text-amber transition-colors hover:bg-hover"
                  >
                    <span>{msg("{0} 待确认", liveWaitingCount)}</span>
                  </button>
                )}

                {liveQueuedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setView("board")}
                    className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md bg-panel-2 px-2 text-[11px] text-text-2 transition-colors hover:bg-hover"
                  >
                    <span>{msg("{0} 排队中", liveQueuedCount)}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {searchOpen ? (
              <div className="flex h-7 w-44 items-center gap-1.5 rounded-lg border border-line-2 bg-panel-2 px-2 text-[12px]">
                <IconSearch size={13} className="shrink-0 text-text-3" />
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.currentTarget.value)}
                  placeholder={msg("搜索本频道工作…")}
                  className="h-full min-w-0 flex-1 bg-transparent text-text-1 outline-none placeholder:text-text-3"
                />
                <Tooltip label={msg("关闭搜索")}>
                  <button
                    type="button"
                    aria-label={msg("关闭搜索")}
                    onClick={() => {
                      setSearchQuery("");
                      setSearchOpen(false);
                    }}
                    className="cursor-pointer text-text-3 hover:text-text-1"
                  >
                    <IconX size={12} />
                  </button>
                </Tooltip>
              </div>
            ) : (
              <Tooltip label={msg("搜索")}>
                <button
                  type="button"
                  onClick={() => {
                    setView("tree");
                    setSearchOpen(true);
                  }}
                  aria-label={msg("搜索")}
                  className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-text-2 transition-colors hover:bg-hover hover:text-text-1"
                >
                  <IconSearch size={15} />
                </button>
              </Tooltip>
            )}

            <Tooltip label={msg("频道信息与设置")}>
              <button
                type="button"
                onClick={() => setConfigOpen((v) => !v)}
                aria-label={msg("设置")}
                aria-pressed={configOpen}
                className={cn(
                  "grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg transition-colors",
                  configOpen
                    ? "bg-selected text-text-1"
                    : "text-text-2 hover:bg-hover hover:text-text-1",
                )}
              >
                <IconSettings size={15} />
              </button>
            </Tooltip>

            <Menu position="bottom-end" width={180} withinPortal>
              <Menu.Target>
                <Tooltip label={msg("更多")}>
                  <button
                    type="button"
                    aria-label={msg("更多")}
                    className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-text-2 transition-colors hover:bg-hover hover:text-text-1"
                  >
                    <IconDots size={15} />
                  </button>
                </Tooltip>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  color="red"
                  leftSection={<IconTrash size={14} />}
                  onClick={() => setDeleting({ kind: "node", id: channel.id, channel: true })}
                >
                  {msg("删除频道")}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>

            <button
              type="button"
              onClick={shell.toggleChannelChat}
              title={
                channelAgent
                  ? msg("在右侧分屏与 {0} 对话", channelAgent.name)
                  : msg("打开右侧分屏对话")
              }
              aria-pressed={shell.channelChatOpen}
              className={cn(
                "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12px] transition-colors",
                shell.channelChatOpen
                  ? "bg-tint-purple font-medium text-purple"
                  : "bg-panel-2 text-text-2 hover:bg-hover hover:text-text-1",
              )}
            >
              {channelAgent ? (
                <AgentAvatar agent={channelAgent} size={16} badge={false} />
              ) : (
                <IconMessageCircle size={13.5} />
              )}
              <span>{msg("对话")}</span>
            </button>
          </div>
        </div>

        {/* Under the window controls' line, flush left like the tabs. */}
        <div className="mt-0.5 pl-5">
          <button
            type="button"
            onClick={() => setConfigOpen(true)}
            title={msg("点击编辑频道简介与路径约定")}
            className="flex max-w-full min-w-0 cursor-pointer items-center gap-1 text-left text-[12px] text-text-3 hover:text-text-2"
          >
            <span className="min-w-0 truncate">
              {channel.summary || msg("点击添加频道职责简介与协作约定…")}
            </span>
          </button>
        </div>

        {/* Row 2: Feishu Top Pinned Strip */}
        <nav
          aria-label={msg("频道置顶导航栏")}
          className="mt-2.5 flex min-w-0 items-center gap-1 pl-5"
        >
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              type="button"
              aria-current={view === "tree" ? "page" : undefined}
              onClick={() => setView("tree")}
              className={cn(
                "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] transition-colors",
                view === "tree"
                  ? "bg-tint-purple font-medium text-purple"
                  : "text-text-2 hover:bg-hover hover:text-text-1",
              )}
            >
              <IconSitemap size={13.5} />
              <span>{msg("工作树")}</span>
              {openTaskCount > 0 && (
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {openTaskCount}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-current={view === "context" ? "page" : undefined}
              onClick={() => setView("context")}
              className={cn(
                "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] transition-colors",
                view === "context"
                  ? "bg-tint-purple font-medium text-purple"
                  : "text-text-2 hover:bg-hover hover:text-text-1",
              )}
            >
              <IconFolder size={13.5} className={cn(view !== "context" && "text-amber")} />
              <span>{msg("上下文")}</span>
              {contextFiles.length > 0 && (
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {contextFiles.length}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-current={view === "board" ? "page" : undefined}
              onClick={() => setView("board")}
              className={cn(
                "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] transition-colors",
                view === "board"
                  ? "bg-tint-purple font-medium text-purple"
                  : "text-text-2 hover:bg-hover hover:text-text-1",
              )}
            >
              <IconClipboardList size={13.5} className={cn(view !== "board" && "text-blue")} />
              <span>{msg("黑板报")}</span>
              {boardBadgeCount > 0 && (
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {boardBadgeCount}
                </span>
              )}
            </button>

            {totalPinBadges > 0 && <span className="mx-1 h-3.5 w-px shrink-0 bg-line-1" />}

            {pins.map((pin) => {
              const active = view === `pin:${pin.id}`;
              return (
                <Revealer
                  key={pin.id}
                  always={active}
                  className={cn(
                    "inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg text-[12.5px] transition-colors",
                    active
                      ? "bg-tint-purple font-medium text-purple"
                      : "text-text-2 hover:bg-hover hover:text-text-1",
                  )}
                >
                  <button
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => handleSelectPinnedTab(pin)}
                    className="inline-flex h-full min-w-0 cursor-pointer items-center gap-1.5 pl-2.5 pr-1"
                  >
                    {pin.kind === "doc" ? (
                      <IconFileText
                        size={13.5}
                        className={cn("shrink-0", active ? "text-purple" : "text-blue")}
                      />
                    ) : (
                      <IconLink
                        size={13.5}
                        className={cn("shrink-0", active ? "text-purple" : "text-text-3")}
                      />
                    )}
                    <span className="max-w-[168px] min-w-0 truncate">{pin.title}</span>
                    {pin.kind === "web" && (
                      <IconArrowUpRight size={11} className="shrink-0 opacity-60" />
                    )}
                  </button>
                  <RowActions
                    label={msg("{0} 的操作", pin.title)}
                    placement="inline"
                    className="mr-1"
                  >
                    {pin.kind === "web" && (
                      <RowAction
                        label={msg("编辑置顶 {0}", pin.title)}
                        icon={<IconEdit size={11} />}
                        onClick={() => startEditPin(pin)}
                      />
                    )}
                    <RowAction
                      label={msg("取消置顶 {0}", pin.title)}
                      icon={<IconX size={11} />}
                      onClick={() => removePin(pin.id)}
                    />
                  </RowActions>
                </Revealer>
              );
            })}

            {pinnedPersonalApps.map((app) => {
              const appId = app.manifest.id;
              const active = view === `app:${appId}`;
              return (
                <div
                  key={appId}
                  className={cn(
                    "group/pin inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg text-[12.5px] transition-colors",
                    active
                      ? "bg-tint-purple font-medium text-purple"
                      : "text-text-2 hover:bg-hover hover:text-text-1",
                  )}
                >
                  <button
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => setView(`app:${appId}`)}
                    className="inline-flex h-full min-w-0 cursor-pointer items-center gap-1.5 pl-2.5 pr-1"
                  >
                    <IconApps
                      size={13.5}
                      className={cn("shrink-0", active ? "text-purple" : "text-green")}
                    />
                    <span className="max-w-[168px] min-w-0 truncate">{app.manifest.title}</span>
                  </button>
                  <Tooltip label={msg("从本频道取消固定")}>
                    <button
                      type="button"
                      aria-label={msg("从本频道取消固定 {0}", app.manifest.title)}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleAppOnChannel(appId);
                      }}
                      className={cn(
                        "mr-1 grid size-4 shrink-0 cursor-pointer place-items-center rounded transition-opacity hover:bg-hover",
                        active
                          ? "opacity-75 hover:opacity-100"
                          : "opacity-0 group-hover/pin:opacity-75 hover:opacity-100",
                      )}
                    >
                      <IconX size={11} />
                    </button>
                  </Tooltip>
                </div>
              );
            })}
          </div>

          <Menu position="bottom-end" width={276} withinPortal>
            <Menu.Target>
              <button
                type="button"
                title={msg("置顶单个文件、固定个人应用或添加网页链接")}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[12px] text-text-3 transition-colors hover:bg-hover hover:text-text-1"
              >
                <IconPlus size={13} />
                <span>{msg("置顶")}</span>
              </button>
            </Menu.Target>
            <Menu.Dropdown className="rounded-xl border border-line-2 bg-panel p-1">
              <Menu.Label className="px-2 py-1 text-[11px] text-text-3">
                {msg("置顶本频道上下文文档")}
              </Menu.Label>
              {contextFiles.length === 0 ? (
                <div className="px-2.5 py-1.5 text-[12px] text-text-3">{msg("暂无上下文文件")}</div>
              ) : (
                contextFiles.map((doc) => {
                  const isPinned = pinnedDocPaths.has(doc.path);
                  return (
                    <Menu.Item
                      key={doc.id}
                      onClick={() => {
                        if (isPinned) {
                          const found = pins.find((p) => p.kind === "doc" && p.target === doc.path);
                          if (found) removePin(found.id);
                        } else {
                          void s
                            .saveChannelPin({
                              channelId,
                              kind: "doc",
                              title: doc.title,
                              target: doc.path,
                            })
                            .then((saved) => {
                              if (saved) handleSelectPinnedTab(saved);
                            });
                        }
                      }}
                      leftSection={<IconFileText size={14} className="text-blue" />}
                      rightSection={
                        isPinned ? (
                          <IconCheck size={13} className="text-purple" />
                        ) : (
                          <IconPin size={12} className="text-text-3" />
                        )
                      }
                      className="rounded-lg text-[12.5px] text-text-1 hover:bg-hover"
                    >
                      <span className="block min-w-0 truncate">{doc.title}</span>
                    </Menu.Item>
                  );
                })
              )}

              <Menu.Divider className="my-1 border-line-1" />
              <Menu.Label className="px-2 py-1 text-[11px] text-text-3">
                {msg("固定个人应用到本频道")}
              </Menu.Label>
              {s.personalApps.map((app) => {
                const appId = app.manifest.id;
                const isFixed = app.pinnedChannelIds.includes(channelId);
                return (
                  <Menu.Item
                    key={appId}
                    onClick={() => toggleAppOnChannel(appId, app.manifest.title)}
                    leftSection={<IconApps size={14} className="text-green" />}
                    rightSection={
                      isFixed ? (
                        <IconCheck size={13} className="text-purple" />
                      ) : (
                        <IconPin size={12} className="text-text-3" />
                      )
                    }
                    className="rounded-lg text-[12.5px] text-text-1 hover:bg-hover"
                  >
                    <span className="block min-w-0 truncate">{app.manifest.title}</span>
                  </Menu.Item>
                );
              })}

              <Menu.Divider className="my-1 border-line-1" />
              <Menu.Item
                onClick={() => setPinWebModalOpen(true)}
                leftSection={<IconLink size={14} className="text-purple" />}
                className="rounded-lg text-[12.5px] text-text-1 hover:bg-hover"
              >
                {msg("置顶外部网页或监控链接…")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </nav>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          // The floating composer lays over the content; full-height views keep their height.
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          {view === "tree" && (
            <ChannelWorkTree
              rootNodeId={channel.id}
              searchQuery={searchQuery}
              floatingComposer={composerShown}
            />
          )}

          {view === "context" && (
            <ContextSplitView focusedChannelId={channel.id} channels={[channel]} />
          )}

          {view === "board" && (
            <BlackboardFeed
              scopeType="channel"
              scopeId={channel.id}
              floatingComposer={composerShown}
            />
          )}

          {activePin?.kind === "doc" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-panel">
              <div
                style={{ "--prose-measure": "860px" } as CSSProperties}
                className="min-h-0 flex-1 overflow-hidden"
              >
                <FileScreen filePath={activePin.target} />
              </div>
            </div>
          )}

          {activePinnedApp && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1">
                <PersonalAppMount
                  appId={activePinnedApp.manifest.id}
                  channelId={channel.id}
                  embedded
                />
              </div>
            </div>
          )}

          {activePin?.kind === "web" && <PinnedWebStage pin={activePin} />}

          {composerShown && (
            <ChannelFloatingComposer
              channelId={channel.id}
              channelTitle={channel.title}
              agent={channelAgent}
              onOpenChat={shell.toggleChannelChat}
            />
          )}
        </div>

        {/* Unified Right Channel Info & Config Drawer */}
        {configOpen && (
          <aside
            aria-label={msg("频道信息与设置")}
            style={{ width: 320 }}
            className="flex h-full shrink-0 flex-col border-l border-line-1 bg-panel-2/35"
          >
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-line-1 px-4">
              <span className="min-w-0 truncate text-[13px] font-semibold text-text-1">
                {msg("频道信息与设置")}
              </span>
              <Tooltip label={msg("关闭")}>
                <button
                  type="button"
                  onClick={() => setConfigOpen(false)}
                  aria-label={msg("关闭")}
                  className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-text-3 hover:bg-hover hover:text-text-1"
                >
                  <IconX size={14} />
                </button>
              </Tooltip>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-[12.5px]">
              {/* 1. Inline Basic Info */}
              <section className="space-y-2 rounded-xl border border-line-1 bg-panel p-3">
                <span className="block text-[11.5px] font-semibold text-text-3">
                  {msg("基本信息")}
                </span>
                <div>
                  <label className="mb-1 block text-[11.5px] text-text-3">{msg("频道名称")}</label>
                  <input
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.currentTarget.value)}
                    className="h-(--row) w-full rounded-lg border border-line-1 bg-panel-2 px-2.5 text-[12.5px] text-text-1 outline-none focus:border-line-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] text-text-3">{msg("频道简介")}</label>
                  <textarea
                    value={draftSummary}
                    onChange={(e) => setDraftSummary(e.currentTarget.value)}
                    rows={2}
                    placeholder={msg("简述该频道负责的业务域与核心约定…")}
                    className="w-full resize-none rounded-lg border border-line-1 bg-panel-2 px-2.5 py-1.5 text-[12px] leading-relaxed text-text-1 outline-none focus:border-line-2"
                  />
                </div>
                {channelInfoDirty && (
                  <div className="flex justify-end pt-1">
                    <Button variant="primary" size="xs" onClick={handleSaveChannelInfo}>
                      {msg("保存更改")}
                    </Button>
                  </div>
                )}
              </section>

              {/* 2. Channel Agents */}
              <section className="space-y-2">
                <span className="block text-[11.5px] font-semibold text-text-3">
                  {msg("协作智能体（{0}）", channelMembers.length)}
                </span>
                <div className="space-y-1 rounded-xl border border-line-1 bg-panel p-2">
                  {channelMembers.map((agent) => {
                    const isLead = leadOwner?.id === agent.id;
                    return (
                      <div
                        key={agent.id}
                        className="flex h-(--row) items-center justify-between rounded-lg px-2 hover:bg-hover"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <AgentAvatar agent={agent} size={20} badge={false} />
                          <span className="min-w-0 truncate font-medium text-text-1">
                            {agent.name}
                          </span>
                          <span className="min-w-0 truncate font-mono text-[11px] text-text-3">
                            {agent.providerName}
                          </span>
                        </div>
                        {isLead ? (
                          <span className="shrink-0 whitespace-nowrap rounded bg-tint-purple px-1.5 py-0.5 text-[10.5px] font-medium text-purple">
                            {msg("主理")}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              void s.saveNode({
                                ...channel,
                                owner: { kind: "agent", id: agent.id },
                                ownerLabel: agent.name,
                                replaceOwner: true,
                              });
                              s.toast(
                                msg("已将 {0} 设为 #{1} 主理负责人", agent.name, channel.title),
                              );
                            }}
                            className="shrink-0 cursor-pointer whitespace-nowrap text-[11px] text-text-3 hover:text-purple"
                          >
                            {msg("设为主理")}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 3. Code Boundary Paths */}
              <section className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-text-3">
                  <IconCode size={13} />
                  <span>{msg("代码边界路径")}</span>
                </div>
                <div className="space-y-2 rounded-xl border border-line-1 bg-panel p-2.5">
                  {channel.paths.length === 0 ? (
                    <div className="text-[12px] text-text-3">{msg("未限定路径（可读写全仓）")}</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {channel.paths.map((p) => (
                        <span
                          key={p}
                          className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-panel-2 pl-2 pr-1 font-mono text-[11px] text-text-2"
                        >
                          <span>{p}</span>
                          <Tooltip label={msg("移除路径 {0}", p)}>
                            <button
                              type="button"
                              aria-label={msg("移除路径 {0}", p)}
                              onClick={() => handleRemoveCodePath(p)}
                              className="cursor-pointer text-text-3 hover:text-text-1"
                            >
                              <IconX size={11} />
                            </button>
                          </Tooltip>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-1 pt-1">
                    <input
                      value={newPathInput}
                      onChange={(e) => setNewPathInput(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing) handleAddCodePath();
                      }}
                      placeholder={msg("添加路径如 packages/auth/**…")}
                      className="h-7 min-w-0 flex-1 rounded-md border border-line-1 bg-panel-2 px-2 font-mono text-[11.5px] text-text-1 outline-none focus:border-line-2"
                    />
                    <button
                      type="button"
                      onClick={handleAddCodePath}
                      className="h-7 shrink-0 cursor-pointer whitespace-nowrap rounded-md bg-panel-2 px-2 text-[11.5px] text-text-2 hover:bg-hover hover:text-text-1"
                    >
                      {msg("添加")}
                    </button>
                  </div>
                </div>
              </section>

              {/* 4. Execution Policies */}
              <section className="space-y-2">
                <span className="block text-[11.5px] font-semibold text-text-3">
                  {msg("执行策略")}
                </span>
                <div className="divide-y divide-line-1 rounded-xl border border-line-1 bg-panel">
                  <label className="flex cursor-pointer items-start justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <div className="min-w-0 truncate font-medium text-text-1">
                        {msg("独立 Git Worktree 隔离")}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-text-3">
                        {msg("本频道派发的写代码任务默认检出独立分支工作树，并在合并后自动回收。")}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      aria-label={msg("独立 Git Worktree 隔离")}
                      checked={worktreeIsolation}
                      onChange={(e) =>
                        updateChannelPolicy("worktreeIsolation", e.currentTarget.checked)
                      }
                      className="mt-0.5 size-4 shrink-0"
                    />
                  </label>

                  <label className="flex cursor-pointer items-start justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <div className="inline-flex min-w-0 items-center gap-1 font-medium text-text-1">
                        <IconShieldCheck size={13.5} className="shrink-0 text-green" />
                        <span className="min-w-0 truncate">{msg("异源模型对抗审查门禁")}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-text-3">
                        {msg("任务完成后优先调度非编写方模型在独立只读上下文核查边界问题。")}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      aria-label={msg("异源模型对抗审查门禁")}
                      checked={adversarialGate}
                      onChange={(e) =>
                        updateChannelPolicy("adversarialGate", e.currentTarget.checked)
                      }
                      className="mt-0.5 size-4 shrink-0"
                    />
                  </label>

                  <label className="flex cursor-pointer items-start justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <div className="min-w-0 truncate font-medium text-text-1">
                        {msg("自动注入顶栏置顶决策")}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-text-3">
                        {msg("派发任务时自动附带本频道置顶的规格与决策文档。")}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      aria-label={msg("自动注入顶栏置顶决策")}
                      checked={autoInjectPinnedDocs}
                      onChange={(e) =>
                        updateChannelPolicy("autoInjectPinnedDocs", e.currentTarget.checked)
                      }
                      className="mt-0.5 size-4 shrink-0"
                    />
                  </label>
                </div>
              </section>

              {/* 5. Pinned Items & Sub-module Shortcut */}
              <section className="space-y-2">
                <span className="block text-[11.5px] font-semibold text-text-3">
                  {msg("顶栏置顶与个人应用（{0}）", totalPinBadges)}
                </span>
                <div className="space-y-1 rounded-xl border border-line-1 bg-panel p-2">
                  {pinnedPersonalApps.map((app) => (
                    <div
                      key={app.manifest.id}
                      className="flex h-7 items-center justify-between rounded-md px-2 hover:bg-hover"
                    >
                      <button
                        type="button"
                        onClick={() => setView(`app:${app.manifest.id}`)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                      >
                        <IconApps size={13} className="shrink-0 text-green" />
                        <span className="min-w-0 truncate text-text-1">{app.manifest.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleAppOnChannel(app.manifest.id)}
                        className="shrink-0 cursor-pointer whitespace-nowrap text-[11px] text-text-3 hover:text-text-1"
                      >
                        {msg("移除")}
                      </button>
                    </div>
                  ))}
                  {pins.map((pin) => (
                    <div
                      key={pin.id}
                      className="flex h-7 items-center justify-between rounded-md px-2 hover:bg-hover"
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectPinnedTab(pin)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                      >
                        {pin.kind === "doc" ? (
                          <IconFileText size={13} className="shrink-0 text-blue" />
                        ) : (
                          <IconLink size={13} className="shrink-0 text-text-3" />
                        )}
                        <span className="min-w-0 truncate text-text-1">{pin.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removePin(pin.id)}
                        className="shrink-0 cursor-pointer whitespace-nowrap text-[11px] text-text-3 hover:text-text-1"
                      >
                        {msg("移除")}
                      </button>
                    </div>
                  ))}
                  {totalPinBadges === 0 && (
                    <div className="px-2 py-2 text-[12px] text-text-3">{msg("暂无置顶内容")}</div>
                  )}
                </div>
              </section>

              <section className="space-y-2 rounded-xl border border-line-1 bg-panel p-3">
                <div className="font-medium text-text-1">{msg("在频道下新建子模块")}</div>
                <div className="flex items-center gap-1.5">
                  <input
                    value={subModuleName}
                    onChange={(e) => setSubModuleName(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) handleCreateSubModule();
                    }}
                    placeholder={msg("例如：OAuth 第三方登录…")}
                    className="h-7 min-w-0 flex-1 rounded-md border border-line-1 bg-panel-2 px-2 text-[12px] text-text-1 outline-none focus:border-line-2"
                  />
                  <button
                    type="button"
                    onClick={handleCreateSubModule}
                    className="h-7 shrink-0 cursor-pointer whitespace-nowrap rounded-md bg-panel-2 px-2.5 text-[12px] text-text-2 hover:bg-hover hover:text-text-1"
                  >
                    {msg("新建")}
                  </button>
                </div>
              </section>
            </div>
          </aside>
        )}
      </div>

      <Modal
        opened={pinWebModalOpen}
        onClose={closePinWebModal}
        title={editingPinId ? msg("编辑置顶网页") : msg("置顶网页或链接到 #{0}", channel.title)}
        centered
        radius="lg"
      >
        <div className="space-y-3 pt-1">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-text-2">
              {msg("显示名称")}
            </label>
            <input
              value={newPinTitle}
              onChange={(e) => setNewPinTitle(e.currentTarget.value)}
              placeholder={msg("例如：监控面板 / 协议文档")}
              className="h-(--row) w-full rounded-lg border border-line-2 bg-panel-2 px-3 text-[13px] text-text-1 outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-text-2">
              {msg("网页地址 (URL)")}
            </label>
            <input
              value={newPinUrl}
              onChange={(e) => setNewPinUrl(e.currentTarget.value)}
              placeholder="https://..."
              className="h-(--row) w-full rounded-lg border border-line-2 bg-panel-2 px-3 font-mono text-[12.5px] text-text-1 outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-text-2">
              {msg("备注说明（可选）")}
            </label>
            <input
              value={newPinNote}
              onChange={(e) => setNewPinNote(e.currentTarget.value)}
              placeholder={msg("简述该置顶链接对当前频道的参考用途…")}
              className="h-(--row) w-full rounded-lg border border-line-2 bg-panel-2 px-3 text-[13px] text-text-1 outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={closePinWebModal}>
              {msg("取消")}
            </Button>
            <Button variant="primary" onClick={() => void handleConfirmPinWeb()}>
              {editingPinId ? msg("保存") : msg("置顶到顶栏")}
            </Button>
          </div>
        </div>
      </Modal>
      <DeleteWorkModal target={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}
