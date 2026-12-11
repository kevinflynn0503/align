import type { Host } from "@align/contracts";
import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { Spotlight, type SpotlightActionData } from "@mantine/spotlight";
import {
  IconApps,
  IconBolt,
  IconBrain,
  IconComponents,
  IconFile,
  IconFolder,
  IconHash,
  IconLayoutSidebarLeftExpand,
  IconMessageCircle,
  IconNotes,
  IconPlus,
  IconRobot,
  IconSearch,
  IconSettings,
} from "@tabler/icons-react";
import { motion } from "motion/react";
import { Group, Panel, useDefaultLayout } from "react-resizable-panels";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { AgentAvatar, IconButton, StatusDot } from "./components/primitives.js";
import { JUMPS, matches, ShortcutsHelp } from "./components/shortcuts.js";
import { Sidebar } from "./components/sidebar.js";
import { ErrorBoundary } from "./components/error-boundary.js";
import { PageTransition } from "./components/transitions.js";
import { PanelHandle, useCollapsiblePanel } from "./components/panels.js";
import { DetailModals } from "./drawer/index.js";
import { useHostConnection } from "./host/connection.js";
import { cn } from "./lib/cn.js";
import { setDesktopWindowMode } from "./lib/desktop.js";
import { msg, useLang } from "./lib/i18n.js";
import { isPlatformNav } from "./lib/platform-navigation.js";
import "./lib/window-chrome.js";
import { skillNameFromNav } from "./lib/skill-route.js";
import { useThemeMode } from "./lib/theme-mode.js";
import { AgentConversationScreen } from "./screens/agents/conversation.js";
import { AgentDetailScreen } from "./screens/agents/detail.js";
import { AgentsScreen } from "./screens/agents/index.js";
import { PersonalAppsScreen } from "./screens/apps/index.js";
import { resolveChannelAgent } from "./screens/channel/channel-agent.js";
import { ChannelChatPane } from "./screens/channel/channel-chat-pane.js";
import { ChannelScreen } from "./screens/channel/index.js";
import { CodeScreen } from "./screens/code/index.js";
import { DeskScreen } from "./screens/desk/index.js";
import { CoordinatorScreen } from "./screens/coordinator/index.js";
import { FileScreen } from "./screens/files/index.js";
import { useRuntimeCatalog } from "./components/runtime-lines.js";
import { FirstRun, Loading } from "./screens/first-run/index.js";
import { GlobalMemoriesScreen, UiKitShowcaseScreen } from "./screens/global/index.js";
import { NewTaskModal } from "./screens/new-task.js";
import { NotesScreen } from "./screens/notes/index.js";
import { Onboarding } from "./screens/onboarding/index.js";
import { GuideLayout } from "./screens/onboarding/guide-layout.js";
import { ProjectScreen } from "./screens/project/index.js";
import { ExtensionsMcp } from "./screens/settings/extensions-mcp.js";
import { SettingsScreen } from "./screens/settings/index.js";
import { SkillsScreen } from "./screens/skills/index.js";
import { NotificationsPanel } from "./shell/Notifications.js";
import { NotificationsProvider } from "./shell/notifications-state.js";
import { ShellProvider } from "./shell/shell-context.js";
import { Header } from "./shell/TopBar.js";
import { type Nav, StoreProvider, useStore, workType } from "./store.js";
import { theme } from "./theme.js";

function Screen({ nav }: { nav: Nav }) {
  const s = useStore();

  if (nav.startsWith("channel:")) {
    return <ChannelScreen channelId={nav.slice(8)} />;
  }
  if (nav === "project" || nav.startsWith("project:")) {
    return <ProjectScreen projectId={nav.startsWith("project:") ? nav.slice(8) : undefined} />;
  }
  if (nav === "apps" || nav.startsWith("personal-app:") || nav.startsWith("app:")) {
    const appId = nav.startsWith("personal-app:")
      ? nav.slice(13)
      : nav.startsWith("app:")
        ? nav.slice(4)
        : (s.personalApps[0]?.manifest.id ?? "");
    return <PersonalAppsScreen selectedAppId={appId} />;
  }
  if (nav === "memories") return <GlobalMemoriesScreen />;
  if (nav === "ui-kit") return <UiKitShowcaseScreen />;
  if (isPlatformNav(nav)) return <PlatformScreen nav={nav} />;

  switch (nav) {
    case "detail":
      return <DetailModals inline />;
    case "notes":
      return <NotesScreen />;
    case "code":
      return <CodeScreen />;
    case "chat":
      return <CoordinatorScreen />;
    case "desk":
      return <DeskScreen />;
    case "file":
      return <FileScreen />;
    default:
      return <ProjectScreen />;
  }
}

/**
 * Which screen a nav value shows. The page transition (and a remount) belongs to a change of
 * screen; moving inside one screen — the Skills list and a Skill's detail are one screen with
 * one header — must not replay it or rebuild the screen.
 */
function screenKey(nav: Nav): string {
  if (nav === "skills" || nav.startsWith("skill:")) return "skills";
  if (nav === "apps" || nav.startsWith("personal-app:") || nav.startsWith("app:")) return "apps";
  if (nav === "project" || nav.startsWith("project:")) return "project";
  return nav;
}

function PlatformScreen({ nav }: { nav: Nav }) {
  if (nav.startsWith("skill:")) {
    const selectedName = skillNameFromNav(nav);
    return <SkillsScreen {...(selectedName ? { selectedName } : {})} />;
  }
  if (nav.startsWith("conversation:")) return <AgentConversationScreen id={nav.slice(13)} />;
  if (nav.startsWith("agent:")) return <AgentDetailScreen key={nav} id={nav.slice(6)} />;
  if (nav === "skills") return <SkillsScreen />;
  if (nav === "agents") return <AgentsScreen />;
  if (nav === "mcp") {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <Header title="MCP" />
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          <ExtensionsMcp />
        </div>
      </div>
    );
  }
  return <SettingsScreen />;
}

function GlobalSearch() {
  const s = useStore();
  const { lang } = useLang();
  const types = s.project?.workTypes;
  const channels = useMemo(() => {
    const roots = s.nodes.filter(
      (n) => n.parent === null && workType(types, n.workType)?.role === "project",
    );
    if (roots.length > 0) {
      const rootIds = new Set(roots.map((r) => r.id));
      return s.nodes.filter(
        (n) =>
          n.parent !== null &&
          rootIds.has(n.parent) &&
          workType(types, n.workType)?.role !== "project",
      );
    }
    return s.nodes.filter((n) => n.parent === null);
  }, [s.nodes, types]);

  const actions = useMemo<SpotlightActionData[]>(() => {
    void lang;
    const go = (nav: Nav, label: string, icon: React.ReactNode) => ({
      id: `go-${nav}`,
      label: msg(label),
      group: msg("跳转"),
      leftSection: icon,
      onClick: () => s.go(nav),
    });
    return [
      {
        id: "new",
        label: msg("新任务"),
        description: msg("描述目标，交给总负责或直接指定"),
        group: msg("操作"),
        leftSection: <IconPlus size={16} />,
        onClick: () => s.openNewTask(),
      },
      go("chat", "对话", <IconMessageCircle size={16} />),
      go("project", "项目全局", <IconFolder size={16} />),
      go("notes", "笔记", <IconNotes size={16} />),
      go("ui-kit", "UI 组件库", <IconComponents size={16} />),
      go("memories", "记忆", <IconBrain size={16} />),
      go("skills", "Skills", <IconBolt size={16} />),
      go("agents", "Agents", <IconRobot size={16} />),
      go("settings", "设置", <IconSettings size={16} />),
      ...channels.map((ch) => ({
        id: `ch-${ch.id}`,
        label: `# ${ch.title}`,
        description: ch.summary,
        group: msg("频道"),
        leftSection: <IconHash size={16} />,
        onClick: () => s.setRoute({ screen: "channel", channelId: ch.id }),
      })),
      ...s.personalApps.map((app) => ({
        id: `app-${app.manifest.id}`,
        label: app.manifest.title,
        description: app.manifest.subtitle ?? "",
        group: msg("应用"),
        leftSection: <IconApps size={16} />,
        onClick: () => s.setRoute({ screen: "personal-app", appId: app.manifest.id }),
      })),
      ...s.tasks.map((t) => ({
        id: t.id,
        label: t.title,
        description: s.helpers.nodePath(t.node).join(" / "),
        group: msg("任务"),
        leftSection: <StatusDot status={t.status} />,
        onClick: () => s.open({ kind: "task", id: t.id, tab: "detail" }),
      })),
      ...s.agents
        .filter((a) => !a.archived)
        .map((a) => ({
          id: `agent-${a.id}`,
          label: a.name,
          description: a.model ? `${a.providerName} · ${a.model}` : a.providerName,
          group: msg("智能体"),
          leftSection: <AgentAvatar agent={a} size={18} />,
          onClick: () => s.go(`agent:${a.id}`),
        })),
      ...s.contextResources
        .filter((resource) => resource.navigation !== false && resource.kind !== "feedback")
        .map((resource) => ({
          id: `file-${resource.id}`,
          label: resource.title,
          description: resource.ownerId ? s.helpers.nodePath(resource.ownerId).join(" / ") : "",
          group: msg("文件"),
          leftSection: <IconFile size={16} />,
          onClick: () => s.openFile(resource.path),
        })),
    ];
  }, [s, lang, channels]);

  return (
    <Spotlight
      actions={actions}
      shortcut={["mod + K", "/"]}
      limit={12}
      nothingFound={msg("没有匹配项")}
      highlightQuery
      radius="lg"
      searchProps={{
        leftSection: <IconSearch size={18} className="text-text-3" />,
        placeholder: msg("搜频道、任务、个人应用、智能体或文件…"),
      }}
    />
  );
}

/** The workbench's panels, in pixels: the sidebar and the channel conversation pane. */
const SIDEBAR_PANEL = { min: 224, max: 320, initial: 232 } as const;
const CHAT_PANEL = { min: 320, max: 560, initial: 400 } as const;
const SEQUENCE_MS = 1000;

function Shell() {
  const booted = useRef(false);
  useLang();
  const s = useStore();
  // CLI detection starts with the app, so the guide's first step already has its answer.
  useRuntimeCatalog();
  const connection = useHostConnection();
  // Panel sizes are remembered by the panel library; the sidebar's collapsed state is its size.
  const workbenchLayout = useDefaultLayout({ id: "align.workbench", storage: localStorage });
  const [collapsed, setCollapsed] = useState(() => workbenchLayout.defaultLayout?.sidebar === 0);
  const sidebarPanel = useCollapsiblePanel(
    !collapsed,
    (open) => setCollapsed(!open),
    SIDEBAR_PANEL.initial,
  );
  const chatLayout = useDefaultLayout({
    id: "align.channel-chat",
    storage: localStorage,
    onlySaveAfterUserInteractions: true,
  });
  const [channelChatOpen, setChannelChatOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const landedRef = useRef<string | null>(null);
  const lastWorkspaceNavRef = useRef<Nav>("project");
  const goRef = useRef(s.go);
  goRef.current = s.go;

  useEffect(() => {
    if (s.nav !== "settings") {
      lastWorkspaceNavRef.current = s.nav;
    }
  }, [s.nav]);

  const exitSettings = useCallback(() => {
    const target = lastWorkspaceNavRef.current;
    goRef.current(target && target !== "settings" ? target : "project");
  }, []);

  const shellContextValue = useMemo(
    () => ({
      sidebarCollapsed: collapsed,
      expandSidebar: () => setCollapsed(false),
      channelChatOpen,
      toggleChannelChat: () => setChannelChatOpen((v) => !v),
      closeChannelChat: () => setChannelChatOpen(false),
      exitSettings,
    }),
    [collapsed, channelChatOpen, exitSettings],
  );

  // The open-project screen and the guide share the compact window; the
  // workbench gets its own size back once a configured project is open.
  // Decide only once the project's agents and guide state are known, so opening
  // a project never passes through the other size on the way.
  const windowDecided = !s.booting && (!s.project || s.ready);
  const compactWindow = !s.project || s.onboarding;
  useEffect(() => {
    if (!windowDecided) return;
    setDesktopWindowMode(compactWindow ? "onboarding" : "workbench");
  }, [windowDecided, compactWindow]);

  // On a fresh open — or when switching projects leaves a stale `# 频道` id —
  // land directly on the first `# 频道` of the active project.
  useEffect(() => {
    const repo = s.project?.repoRoot;
    if (!repo || s.onboarding) return;
    const missingChannel =
      s.nav.startsWith("channel:") &&
      s.nodes.length > 0 &&
      !s.nodes.some((n) => n.id === s.nav.slice(8));
    if (!missingChannel && (!s.tabs[0]?.fresh || landedRef.current === repo)) return;
    const types = s.project?.workTypes;
    const roots = s.nodes.filter(
      (n) => n.parent === null && workType(types, n.workType)?.role === "project",
    );
    const firstChannel =
      roots.length > 0
        ? s.nodes.find(
            (n) =>
              n.parent !== null &&
              roots.some((r) => r.id === n.parent) &&
              workType(types, n.workType)?.role !== "project",
          )
        : s.nodes.find((n) => n.parent === null);
    if (!firstChannel) return;
    landedRef.current = repo;
    s.navigate({ nav: `channel:${firstChannel.id}` }, { replace: true });
  }, [s]);

  const notifications = useMemo(
    () => ({
      open: notificationsOpen,
      toggle: () => setNotificationsOpen((v) => !v),
      close: () => setNotificationsOpen(false),
    }),
    [notificationsOpen],
  );
  const pending = useRef<{ key: string; at: number } | null>(null);

  useEffect(() => {
    const kbd = (e: KeyboardEvent) => {
      if (["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key))
        document.documentElement.dataset["kbd"] = "1";
    };
    const ptr = () => delete document.documentElement.dataset["kbd"];
    window.addEventListener("keydown", kbd, true);
    window.addEventListener("pointerdown", ptr, true);
    return () => {
      window.removeEventListener("keydown", kbd, true);
      window.removeEventListener("pointerdown", ptr, true);
    };
  }, []);

  const jump = useCallback(
    (id: string) => {
      if (id === "go-project") s.go("project");
      else if (id === "go-chat") s.go("chat");
      else if (id === "go-agents") s.go("agents");
      else if (id === "notifications") setNotificationsOpen((v) => !v);
    },
    [s],
  );

  const at = useRef<string | null>(null);
  useEffect(() => {
    at.current = s.selectedId;
  }, [s.selectedId]);
  const move = useCallback(
    (delta: 1 | -1) => {
      const order = s.order;
      if (order.length === 0) return;
      const i = at.current ? order.indexOf(at.current) : -1;
      const next = i < 0 ? order[0]! : order[Math.min(order.length - 1, Math.max(0, i + delta))]!;
      at.current = next;
      s.select(next);
    },
    [s],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (s.onboarding) return;
      const el = e.target as HTMLElement | null;
      const editable = Boolean(
        el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable),
      );

      if (matches(e, "escape")) {
        if (editable) el!.blur();
        else if (helpOpen) setHelpOpen(false);
        else if (s.panel.kind !== "none") s.close();
        else if (notificationsOpen) setNotificationsOpen(false);
        else if (s.nav === "settings") exitSettings();
        return;
      }
      const nav = s.navigation;
      if (matches(e, "mod+[") || (!editable && matches(e, "alt+arrowleft"))) {
        e.preventDefault();
        return nav.back();
      }
      if (matches(e, "mod+]") || (!editable && matches(e, "alt+arrowright"))) {
        e.preventDefault();
        return nav.forward();
      }
      if (matches(e, "mod+shift+i")) {
        e.preventDefault();
        return setNotificationsOpen((v) => !v);
      }
      if (matches(e, "mod+enter")) {
        if (s.panel.kind === "task") {
          e.preventDefault();
          void s.dispatch(s.panel.id);
        }
        return;
      }
      if (editable || helpOpen) return;

      const seq = pending.current;
      pending.current = null;
      if (seq && Date.now() - seq.at < SEQUENCE_MS) {
        const target = JUMPS[e.key.toLowerCase()];
        if (target) {
          e.preventDefault();
          jump(target);
        }
        return;
      }

      if (matches(e, "?") || matches(e, "mod+/")) {
        e.preventDefault();
        setHelpOpen(true);
        return;
      }
      if (matches(e, "mod+\\")) {
        e.preventDefault();
        setCollapsed((v) => !v);
        return;
      }
      if (matches(e, "g")) {
        pending.current = { key: "g", at: Date.now() };
        return;
      }
      if (matches(e, "c")) {
        e.preventDefault();
        return s.openNewTask();
      }
      if (s.panel.kind !== "none") return;

      if (s.nav.startsWith("channel:")) {
        if (matches(e, "j")) return move(1);
        if (matches(e, "k")) return move(-1);
        if (matches(e, "enter") && s.selectedId)
          return s.open({ kind: "task", id: s.selectedId, tab: "detail" });
        if (matches(e, "d") && s.selectedId) void s.dispatch(s.selectedId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [s, helpOpen, notificationsOpen, jump, move, exitSettings]);

  useEffect(() => {
    if (!s.selectedId) return;
    const el = document.querySelector<HTMLElement>(`[data-task-id="${s.selectedId}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [s.selectedId]);

  const activeChannelId = s.nav.startsWith("channel:") ? s.nav.slice(8) : null;
  const activeChannel = activeChannelId ? s.nodes.find((n) => n.id === activeChannelId) : undefined;
  const activeChannelAgent = useMemo(
    () => resolveChannelAgent(s, activeChannel),
    [activeChannel, s],
  );

  const chatPanel = useCollapsiblePanel(
    Boolean(activeChannel && channelChatOpen),
    (open) => {
      // A pane that is only collapsed because there is no channel has nothing to report.
      if (activeChannel) setChannelChatOpen(open);
    },
    CHAT_PANEL.initial,
  );

  // Only the first boot shows the loading screen; a refetch after a write must not
  // unmount the guide or the workbench underneath the person.
  const settling = s.booting || (Boolean(s.project) && !s.ready);
  if (settling && !booted.current) return <Loading />;
  if (!settling) booted.current = true;

  const isFullscreenSettings = s.nav === "settings";

  // The workbench itself. During the guide it is shown, live, in the preview card.
  const body = (
    <ShellProvider value={shellContextValue}>
      <NotificationsProvider value={notifications}>
        {isFullscreenSettings ? (
          <div className="flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
            <SettingsScreen />
          </div>
        ) : (
          <Group
            id="align.workbench"
            orientation="horizontal"
            className="h-full min-h-0 min-w-0 flex-1"
            defaultLayout={workbenchLayout.defaultLayout}
            onLayoutChanged={workbenchLayout.onLayoutChanged}
            data-panel-animating={sidebarPanel.animating || undefined}
          >
            <Panel
              id="sidebar"
              collapsible
              collapsedSize={0}
              minSize={SIDEBAR_PANEL.min}
              maxSize={SIDEBAR_PANEL.max}
              defaultSize={collapsed ? 0 : SIDEBAR_PANEL.initial}
              groupResizeBehavior="preserve-pixel-size"
              panelRef={sidebarPanel.panelRef}
              onResize={sidebarPanel.onResize}
            >
              {/* The content keeps the full width while the panel slides, so nothing reflows. */}
              <div
                className="h-full"
                style={{
                  minWidth: SIDEBAR_PANEL.min,
                  visibility: collapsed ? "hidden" : "visible",
                  transition: collapsed ? "visibility 0s linear 0.3s" : "none",
                }}
              >
                <Sidebar
                  onCollapse={() => setCollapsed(true)}
                  notificationsOpen={notificationsOpen}
                  onToggleNotifications={notifications.toggle}
                />
              </div>
            </Panel>
            <PanelHandle />

            <Panel id="main" minSize={420}>
              <Group
                id="align.channel-chat"
                orientation="horizontal"
                className="h-full min-h-0 min-w-0"
                defaultLayout={
                  activeChannel && channelChatOpen ? chatLayout.defaultLayout : undefined
                }
                onLayoutChanged={chatLayout.onLayoutChanged}
                data-panel-animating={chatPanel.animating || undefined}
              >
                <Panel id="channel-page" minSize={360}>
                  <main
                    className={cn(
                      "flex h-full min-h-0 min-w-0 flex-col pb-(--card-gap) pr-(--card-gap) pt-(--card-gap) transition-[padding] duration-(--sidebar-motion-ms) ease-(--sidebar-motion-ease) motion-reduce:transition-none",
                      collapsed && "pl-(--card-gap)",
                    )}
                  >
                    <div
                      className="workbench-card relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-panel"
                      // Collapsed, the window controls and the expand button sit in the title row.
                      style={
                        {
                          "--chrome-inset": collapsed ? "var(--chrome-inset-collapsed)" : "0px",
                        } as CSSProperties
                      }
                    >
                      {connection.status !== "ready" && (
                        <div
                          role="status"
                          className="min-w-0 shrink-0 truncate border-b border-line-1 bg-tint-amber px-3 py-1 text-[11.5px] text-text-2"
                        >
                          {connection.status === "connecting"
                            ? msg("正在重新连接…")
                            : msg("连接已断开，当前显示断连前资料")}
                        </div>
                      )}
                      <div className="flex min-h-0 flex-1">
                        <div className="min-h-0 min-w-0 flex-1">
                          <PageTransition routeKey={screenKey(s.nav)}>
                            <ErrorBoundary resetKey={s.nav}>
                              <Screen nav={s.nav} />
                            </ErrorBoundary>
                          </PageTransition>
                        </div>
                        {notificationsOpen && <NotificationsPanel onClose={notifications.close} />}
                      </div>
                      {s.nav !== "detail" && <DetailModals />}
                    </div>
                  </main>
                </Panel>
                <PanelHandle />
                <Panel
                  id="channel-chat"
                  collapsible
                  collapsedSize={0}
                  minSize={CHAT_PANEL.min}
                  maxSize={CHAT_PANEL.max}
                  defaultSize={activeChannel && channelChatOpen ? CHAT_PANEL.initial : 0}
                  groupResizeBehavior="preserve-pixel-size"
                  panelRef={chatPanel.panelRef}
                  onResize={chatPanel.onResize}
                >
                  <div
                    className="h-full py-(--card-gap) pr-(--card-gap)"
                    style={{
                      minWidth: CHAT_PANEL.min,
                      visibility: activeChannel && channelChatOpen ? "visible" : "hidden",
                      transition:
                        activeChannel && channelChatOpen ? "none" : "visibility 0s linear 0.3s",
                    }}
                  >
                    <div className="workbench-card flex h-full min-h-0 flex-col overflow-hidden bg-panel">
                      {activeChannel && (channelChatOpen || chatPanel.animating) && (
                        <ErrorBoundary resetKey={activeChannel.id}>
                          <ChannelChatPane
                            key={activeChannel.id}
                            channelId={activeChannel.id}
                            channelTitle={activeChannel.title}
                            defaultAgent={activeChannelAgent}
                            onClose={() => setChannelChatOpen(false)}
                          />
                        </ErrorBoundary>
                      )}
                    </div>
                  </div>
                </Panel>
              </Group>
              {collapsed && (
                // With the sidebar away the window controls and the way back sit on the title
                // row, the same on every screen: the button starts past the controls. It comes after the
                // pages in the tree: where drag and no-drag regions overlap, the later one wins, so
                // the button's no-drag must be the last word.
                <div
                  className="pointer-events-none absolute left-0 z-30 flex items-center"
                  style={{ top: "calc(-1 * var(--chrome-top))", height: "var(--titlebar-height)" }}
                >
                  <div
                    className="pointer-events-auto"
                    style={{ marginLeft: "calc(var(--controls-inset) + 8px)" }}
                  >
                    <IconButton
                      label={msg("展开侧栏 · ⌘\\")}
                      className="no-drag shrink-0 text-text-3 hover:bg-hover hover:text-text-1"
                      onClick={() => setCollapsed(false)}
                    >
                      <IconLayoutSidebarLeftExpand size={15} />
                    </IconButton>
                  </div>
                </div>
              )}
            </Panel>
          </Group>
        )}

        <NewTaskModal />
        <GlobalSearch />
        <ShortcutsHelp opened={helpOpen} onClose={() => setHelpOpen(false)} />
      </NotificationsProvider>
    </ShellProvider>
  );

  const guiding = !s.project || s.onboarding;
  return (
    <GuideLayout
      guide={
        guiding ? (
          <ErrorBoundary>
            {s.project ? <Onboarding key={s.project.repoRoot} /> : <FirstRun />}
          </ErrorBoundary>
        ) : null
      }
      workbench={
        s.project ? (
          <div className="relative flex h-full min-h-0 min-w-0 overflow-hidden bg-shell">
            {body}
          </div>
        ) : null
      }
    />
  );
}

export function Workbench({ host }: { host: Host }) {
  const { resolved } = useThemeMode();
  return (
    <MantineProvider theme={theme} forceColorScheme={resolved}>
      <Notifications position="bottom-center" containerWidth={360} />
      <StoreProvider host={host}>
        <Shell />
      </StoreProvider>
    </MantineProvider>
  );
}
