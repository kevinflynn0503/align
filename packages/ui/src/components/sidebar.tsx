import { Menu, Tooltip } from "@mantine/core";
import { spotlight } from "@mantine/spotlight";
import {
  IconApps,
  IconBell,
  IconBolt,
  IconBrain,
  IconBrandGit,
  IconBrush,
  IconChecklist,
  IconCode,
  IconComponents,
  IconFileText,
  IconFolderPlus,
  IconHash,
  IconLayoutSidebarLeftCollapse,
  IconMessageCircle,
  IconMoon,
  IconNotes,
  IconPhoto,
  IconPlus,
  IconRobot,
  IconSearch,
  IconSettings,
  IconSparkles,
  IconSun,
  IconTable,
  IconTrash,
  IconWindowMaximize,
  IconWorld,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";

import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";
import { newChannelDraft, setCoordinatorPaneOpen } from "../lib/conversation-panes.js";
import { newAppDraft, requestAppImport } from "../lib/new-app.js";
import { CreateChoices } from "./create-menu.js";
import { Collapse } from "./transitions.js";
import { useThemeMode } from "../lib/theme-mode.js";
import { useAppUpdate } from "../lib/desktop.js";
import {
  type ContextResource,
  type Nav,
  draftKeys,
  useDeskAgent,
  useProjectChannels,
  useStore,
  workType,
} from "../store.js";

import { ConfirmModal, DeleteWorkModal } from "./confirm-modal.js";
import { Deletable } from "./deletable.js";
import { Row } from "./layout.js";
import { NavRow } from "./nav-row.js";
import { CloneDialog, InitOffer, useOpenRepo } from "./open-repo.js";
import { AgentAvatar } from "./primitives.js";
import { RowMenu, SectionHeader } from "./row-actions.js";

const NATIVE_CHROME =
  typeof window !== "undefined" &&
  Boolean((window as unknown as { alignHost?: unknown }).alignHost);

/** A registered UI component (a source file with a preview); the component library appears once one exists. */
export const isComponentLibrary = (resource: ContextResource) =>
  resource.kind === "component" && resource.status !== "archived";

type IconComponent = typeof IconFileText;

function contentKind(resource: ContextResource): { Icon: IconComponent; label: string } {
  const path = resource.path.toLowerCase();
  if (isComponentLibrary(resource)) return { Icon: IconComponents, label: msg("组件库") };
  if (resource.kind === "canvas") return { Icon: IconBrush, label: msg("画布") };
  if (resource.kind === "html" || /\.html?$/.test(path)) return { Icon: IconCode, label: "HTML" };
  if (resource.kind === "image" || /\.(png|jpe?g|gif|webp|svg)$/.test(path))
    return { Icon: IconPhoto, label: msg("图片") };
  if (resource.kind === "table" || /\.(csv|tsv)$/.test(path))
    return { Icon: IconTable, label: msg("表格") };
  return { Icon: IconFileText, label: msg("文档") };
}

export function ResourceIcon({
  resource,
  size,
  named,
}: {
  resource: ContextResource;
  size?: number;
  named?: boolean;
}) {
  const { Icon, label } = contentKind(resource);
  return <Icon {...(size ? { size } : {})} {...(named ? { title: label } : {})} />;
}

function Item({
  nav,
  icon,
  label,
  ariaLabel,
  count,
  badge,
  active: isActive,
  indent,
  onClick,
}: {
  nav: Nav;
  icon: React.ReactNode;
  label: string;
  ariaLabel?: string | undefined;
  count?: number | undefined;
  badge?: number | undefined;
  active?: boolean | undefined;
  indent?: number | undefined;
  onClick?: (() => void) | undefined;
}) {
  const s = useStore();
  const active = isActive ?? s.nav === nav;
  return (
    <Row
      className="no-drag"
      data-nav={nav}
      {...(ariaLabel ? { "aria-label": ariaLabel } : {})}
      icon={icon}
      active={active}
      {...(indent ? { indent } : {})}
      trailing={
        badge || count != null ? (
          <span className={cn("tabular-nums", badge && "font-medium text-purple")}>
            {badge ?? count}
          </span>
        ) : undefined
      }
      onClick={(e) => {
        e.currentTarget.blur();
        if (onClick) onClick();
        else s.go(nav);
      }}
    >
      {label}
    </Row>
  );
}

function TrafficLights() {
  // The native controls are drawn by the window; the row's inset already clears them.
  if (NATIVE_CHROME) return null;
  return (
    <div data-traffic-lights className="ml-4 flex items-center gap-2">
      <span className="size-3 rounded-full bg-[#ff5f57]" />
      <span className="size-3 rounded-full bg-[#febc2e]" />
      <span className="size-3 rounded-full bg-[#28c840]" />
    </div>
  );
}

/** The "…" of a project row: what can be done to that project. */
function ProjectMenu({
  name,
  current = false,
  onForget,
}: {
  name: string;
  current?: boolean;
  onForget: () => void;
}) {
  const s = useStore();
  return (
    <RowMenu label={msg("{0} 的选项", name)} width={220}>
      {current && s.project && (
        <>
          <Menu.Item
            leftSection={<IconWindowMaximize size={14} />}
            onClick={() => s.openProjectWindow(s.project!.repoRoot)}
          >
            {msg("在新窗口打开")}
          </Menu.Item>
          <Menu.Item
            leftSection={<IconSparkles size={14} />}
            onClick={() => void s.restartOnboarding()}
          >
            {msg("重新体验首次上手")}
          </Menu.Item>
        </>
      )}
      <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={onForget}>
        {msg("从列表移除")}
      </Menu.Item>
    </RowMenu>
  );
}

/** The folder a repository sits in: what tells two projects of one name apart. */
const parentFolder = (root: string) => root.replace(/\/+$/, "").split("/").slice(-2, -1)[0] ?? "";

export function Sidebar({
  onCollapse,
  notificationsOpen,
  onToggleNotifications,
}: {
  onCollapse?: (() => void) | undefined;
  notificationsOpen?: boolean | undefined;
  onToggleNotifications?: (() => void) | undefined;
} = {}) {
  const s = useStore();
  const { resolved, setMode } = useThemeMode();
  const types = s.project?.workTypes;
  const [cloning, setCloning] = useState(false);
  const [deletingChannel, setDeletingChannel] = useState<string | null>(null);
  const [forgetting, setForgetting] = useState<{ root: string; name: string } | null>(null);

  const { plain, pick, dismiss, templateDialog, templateOptions } = useOpenRepo();
  // Choosing another project shows that project: its overview, where its setup strip lives.
  // One fixed order, the order projects were added; the open project is listed even before
  // the list of projects has been read.
  const ordered = useMemo(() => {
    const list = s.recents.toSorted(
      (a, b) => a.added.localeCompare(b.added) || a.root.localeCompare(b.root),
    );
    const open = s.project;
    if (open && !list.some((r) => r.root === open.repoRoot))
      list.push({ root: open.repoRoot, name: open.name, opened: "", added: "" });
    return list;
  }, [s.recents, s.project]);
  // Which projects show their channels; several at once. Opening a project shows its channels.
  const [expandedRoots, setExpandedRoots] = useState<ReadonlySet<string> | null>(() =>
    readExpanded(),
  );
  const isExpanded = (root: string) =>
    expandedRoots ? expandedRoots.has(root) : root === s.project?.repoRoot;
  const setExpanded = (root: string, open: boolean) =>
    setExpandedRoots((stored) => {
      const base = stored ?? new Set(s.project ? [s.project.repoRoot] : []);
      if (base.has(root) === open && stored) return stored;
      const next = new Set(base);
      if (open) next.add(root);
      else next.delete(root);
      writeExpanded(next);
      return next;
    });
  const switchTo = (
    root: string,
    route: Parameters<typeof s.setRoute>[0] = { screen: "project" },
    nav?: Nav,
  ) => {
    setExpanded(root, true);
    s.openProject(root);
    s.setRoute(route);
    if (nav) s.go(nav);
  };
  const deskAgent = useDeskAgent();
  const update = useAppUpdate();
  // Two listed projects of one name show their folder to tell them apart.
  const duplicated = useMemo(() => {
    const byRoot = new Map(s.recents.map((r) => [r.root, r.name]));
    if (s.project) byRoot.set(s.project.repoRoot, s.project.name);
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const name of byRoot.values()) (seen.has(name) ? twice : seen).add(name);
    return twice;
  }, [s.project, s.recents]);
  const liveAgentCount = s.agents.filter((a) => !a.archived).length;

  const projectRoots = useMemo(
    () =>
      s.nodes.filter((n) => n.parent === null && workType(types, n.workType)?.role === "project"),
    [s.nodes, types],
  );

  // New apps are made by talking to the coordinator, which has the app-creator skill.
  const startNewApp = () => {
    s.setDraft(draftKeys.coordinator(s.project?.id), newAppDraft());
    s.go("chat");
  };

  // Importing a plugin happens on the apps page; it opens with the import form showing.
  const startAppImport = () => {
    const first = s.personalApps[0];
    if (!first) return;
    requestAppImport();
    s.go(`personal-app:${encodeURIComponent(first.manifest.id)}`);
  };

  // New channels are made by talking to the coordinator, which creates them with its tools.
  const startNewChannel = (projectId: string) => {
    // The coordinator conversation of that project takes the draft, and nobody else's composer.
    s.setDraft(draftKeys.coordinator(s.project?.id), newChannelDraft());
    // The guide has its own conversation and the project page has no pane to open there.
    if (s.windowMode === "guide") return;
    setCoordinatorPaneOpen(true);
    s.setRoute({ screen: "project", projectId });
  };

  const primaryProjectId = projectRoots[0]?.id ?? s.project?.id ?? "align";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <aside
        aria-label={msg("项目导航")}
        className="drag-region flex min-h-0 flex-1 flex-col px-2.5 pb-3 pt-(--card-inset) select-none"
      >
        {templateDialog}

        {/* The titlebar row: the window controls, then Search / Theme / Notifications / Collapse. */}
        <div
          data-titlebar-row
          className="-mx-2.5 flex items-center justify-between pl-(--controls-inset) pr-3.5"
        >
          <TrafficLights />

          <div className="no-drag ml-auto flex items-center gap-0.5">
            <Tooltip label={msg("搜索 ⌘K")}>
              <button
                type="button"
                onClick={spotlight.open}
                aria-label={msg("搜索 ⌘K")}
                className="grid size-7 cursor-pointer place-items-center rounded-lg text-text-3 transition-colors hover:bg-hover hover:text-text-1"
              >
                <IconSearch size={15} />
              </button>
            </Tooltip>
            <button
              type="button"
              onClick={() => setMode(resolved === "dark" ? "light" : "dark")}
              title={resolved === "dark" ? msg("切换到浅色主题") : msg("切换到深色主题")}
              aria-label={resolved === "dark" ? msg("切换到浅色主题") : msg("切换到深色主题")}
              className="grid size-7 cursor-pointer place-items-center rounded-lg text-text-3 transition-colors hover:bg-hover hover:text-text-1"
            >
              {resolved === "dark" ? <IconSun size={15} /> : <IconMoon size={15} />}
            </button>
            {onToggleNotifications && (
              <button
                type="button"
                onClick={onToggleNotifications}
                title={msg("通知")}
                aria-label={msg("通知")}
                aria-pressed={notificationsOpen}
                className={cn(
                  "relative grid size-7 cursor-pointer place-items-center rounded-lg transition-colors",
                  notificationsOpen
                    ? "bg-selected text-text-1"
                    : "text-text-3 hover:bg-hover hover:text-text-1",
                )}
              >
                <IconBell size={15} />
                {s.attention.length > 0 && (
                  <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-purple" />
                )}
              </button>
            )}
            {onCollapse && (
              <Tooltip label={msg("收起侧栏")}>
                <button
                  type="button"
                  onClick={onCollapse}
                  aria-label={msg("收起侧栏")}
                  className="grid size-7 cursor-pointer place-items-center rounded-lg text-text-3 transition-colors hover:bg-hover hover:text-text-1"
                >
                  <IconLayoutSidebarLeftCollapse size={15} />
                </button>
              </Tooltip>
            )}
          </div>
        </div>

        {plain && (
          <div className="no-drag mt-1.5 px-1">
            <InitOffer
              dir={plain}
              onInit={() => {
                s.initAndOpenProject(plain, templateOptions);
                dismiss();
              }}
            />
          </div>
        )}
        <CloneDialog opened={cloning} onClose={() => setCloning(false)} />

        {/* Scrollable Middle Sections */}
        <div className="no-drag mt-2 min-h-0 flex-1 overflow-y-auto">
          {/* 2. The front desk: one Agent for the whole machine, its own conversation.
              A project's lead is talked to on that project's page. */}
          {deskAgent && (
            <div className="space-y-0.5">
              <Item
                nav="desk"
                icon={<AgentAvatar agent={deskAgent} size={18} badge={false} />}
                label={deskAgent.name}
                ariaLabel={msg("前台 {0}", deskAgent.name)}
              />
            </div>
          )}

          <SectionHeader
            title={msg("项目")}
            actionsLabel={msg("项目的操作")}
            actions={
              <RowMenu label={msg("添加项目")} icon={<IconPlus size={13} />}>
                <Menu.Item leftSection={<IconFolderPlus size={14} />} onClick={() => void pick()}>
                  {msg("打开本地仓库…")}
                </Menu.Item>
                <Menu.Item
                  leftSection={<IconBrandGit size={14} />}
                  onClick={() => setCloning(true)}
                >
                  {msg("从地址克隆…")}
                </Menu.Item>
              </RowMenu>
            }
          />

          {/* 3. Projects, in the order they were added. Every expanded project is drawn the same
              way from the same data — its lead, then its channels with their counts — so opening
              another project changes which row is highlighted and nothing else. */}
          {ordered.map((r) => {
            const current = r.root === s.project?.repoRoot;
            const expanded = isExpanded(r.root);
            const onOverview = current && s.route.screen === "project";
            return (
              <div key={r.root} className="mt-0.5 space-y-0.5">
                <NavRow
                  tone="strong"
                  aria-label={r.name}
                  title={r.root}
                  toggle={{
                    expanded,
                    onToggle: () => setExpanded(r.root, !expanded),
                    label: expanded ? msg("收起 {0}", r.name) : msg("展开 {0}", r.name),
                  }}
                  active={onOverview}
                  // the name opens the project and shows its channels; on its overview already,
                  // it folds or unfolds them like the chevron
                  onClick={() => {
                    if (onOverview) setExpanded(r.root, !expanded);
                    else if (current) {
                      setExpanded(r.root, true);
                      s.setRoute({ screen: "project", projectId: primaryProjectId });
                    } else switchTo(r.root);
                  }}
                  actionCount={current ? 2 : 1}
                  actionsLabel={msg("{0} 的操作", r.name)}
                  actions={
                    <>
                      <ProjectMenu
                        name={r.name}
                        {...(current ? { current: true } : {})}
                        onForget={() => setForgetting({ root: r.root, name: r.name })}
                      />
                      {current && (
                        <RowMenu label={msg("新建")} icon={<IconPlus size={13} />}>
                          <CreateChoices
                            choices={[
                              {
                                id: "channel",
                                label: msg("通过对话新建频道"),
                                icon: <IconMessageCircle size={14} />,
                                isDefault: true,
                                onSelect: () => startNewChannel(primaryProjectId),
                              },
                              {
                                id: "task",
                                label: msg("新建任务"),
                                icon: <IconChecklist size={14} />,
                                onSelect: () => s.openNewTask(),
                              },
                            ]}
                          />
                        </RowMenu>
                      )}
                    </>
                  }
                >
                  {r.name}
                  {duplicated.has(r.name) && (
                    <span className="ml-1.5 font-normal text-text-4">{parentFolder(r.root)}</span>
                  )}
                </NavRow>
                <Collapse open={expanded}>
                  <ProjectChildren
                    root={r.root}
                    leadActive={current && s.nav === "chat"}
                    activeChannel={
                      current && s.route.screen === "channel" ? s.route.channelId : undefined
                    }
                    attention={current ? s.attention.length : 0}
                    openLead={() =>
                      current ? s.go("chat") : switchTo(r.root, { screen: "project" }, "chat")
                    }
                    openChannel={(channelId) =>
                      current
                        ? s.setRoute({ screen: "channel", channelId })
                        : switchTo(r.root, { screen: "channel", channelId })
                    }
                    deleteChannel={
                      current ? (channelId) => setDeletingChannel(channelId) : undefined
                    }
                  />
                </Collapse>
              </div>
            );
          })}

          {/* 4. Unified App Layer (`应用 +`): official built-in apps + user personal apps */}
          <div className="space-y-0.5" data-sidebar-section="apps">
            <SectionHeader
              title={msg("应用")}
              actionsLabel={msg("应用的操作")}
              actions={
                <RowMenu label={msg("新建应用")} icon={<IconPlus size={13} />}>
                  <CreateChoices
                    choices={[
                      {
                        id: "chat",
                        label: msg("通过对话新建应用"),
                        icon: <IconMessageCircle size={14} />,
                        isDefault: true,
                        onSelect: startNewApp,
                      },
                      ...(s.personalApps.length > 0
                        ? [
                            {
                              id: "import",
                              label: msg("导入 DSH 插件…"),
                              icon: <IconFolderPlus size={14} />,
                              onSelect: startAppImport,
                            },
                          ]
                        : []),
                    ]}
                  />
                </RowMenu>
              }
            />

            <Item nav="notes" icon={<IconNotes size={15} />} label={msg("笔记")} />
            <Item
              nav="memories"
              icon={<IconBrain size={15} />}
              label={msg("记忆")}
              count={s.globalMemories.length > 0 ? s.globalMemories.length : undefined}
            />

            {s.personalApps.map((app) => (
              <Item
                key={app.manifest.id}
                nav={`personal-app:${app.manifest.id}`}
                icon={
                  app.entryUrl.startsWith("http") ? <IconWorld size={15} /> : <IconApps size={15} />
                }
                label={app.manifest.title}
                active={s.route.screen === "personal-app" && s.route.appId === app.manifest.id}
                onClick={() => s.setRoute({ screen: "personal-app", appId: app.manifest.id })}
              />
            ))}

            {s.contextResources.some(isComponentLibrary) && (
              <Item nav="ui-kit" icon={<IconComponents size={15} />} label={msg("UI 组件库")} />
            )}
          </div>
        </div>

        {/* 5. Bottom-Pinned `平台` Bar: Agents, Skills, Settings only */}
        <div
          aria-label={msg("平台导航")}
          className="no-drag mt-auto shrink-0 space-y-0.5 border-t border-line-1 pt-2"
        >
          <SectionHeader title={msg("平台")} flush />
          <Item
            nav="agents"
            icon={<IconRobot size={15} />}
            label={msg("Agents")}
            count={liveAgentCount > 0 ? liveAgentCount : undefined}
            active={
              s.nav === "agents" || s.nav.startsWith("agent:") || s.nav.startsWith("conversation:")
            }
          />
          <Item nav="skills" icon={<IconBolt size={15} />} label={msg("Skills")} />
          <Item
            nav="settings"
            icon={<IconSettings size={15} />}
            label={msg("设置")}
            // a downloaded update waits under 关于与更新; this is the only sign of it
            badge={update?.state.kind === "ready" ? 1 : undefined}
          />
        </div>
      </aside>

      <DeleteWorkModal
        target={deletingChannel ? { kind: "node", id: deletingChannel, channel: true } : null}
        onClose={() => setDeletingChannel(null)}
      />
      <ConfirmModal
        opened={forgetting !== null}
        title={msg("从列表移除项目")}
        confirmLabel={msg("移除")}
        onConfirm={() => forgetting && void s.forgetProject(forgetting.root)}
        onClose={() => setForgetting(null)}
      >
        <p>{msg("将从列表中移除「{0}」。仓库里的文件不会被改动。", forgetting?.name ?? "")}</p>
        {forgetting?.root === s.project?.repoRoot && (
          <p>{msg("它正在使用，移除后会关闭这个项目。")}</p>
        )}
      </ConfirmModal>
    </div>
  );
}

const EXPANDED_KEY = "align.sidebar.expandedProjects";

/** Null until the person has opened or folded a project in this window. */
function readExpanded(): ReadonlySet<string> | null {
  try {
    const stored = localStorage.getItem(EXPANDED_KEY);
    if (stored === null) return null;
    const raw: unknown = JSON.parse(stored);
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return null;
  }
}

function writeExpanded(keys: ReadonlySet<string>): void {
  try {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify([...keys]));
  } catch {
    // A window without storage just forgets the choice on reload.
  }
}

/**
 * What an expanded project shows, the same for the open project and any other: its lead, then
 * its channels with their unfinished-task counts.
 */
function ProjectChildren({
  root,
  leadActive,
  activeChannel,
  attention,
  openLead,
  openChannel,
  deleteChannel,
}: {
  root: string;
  leadActive: boolean;
  activeChannel: string | undefined;
  attention: number;
  openLead: () => void;
  openChannel: (channelId: string) => void;
  deleteChannel: ((channelId: string) => void) | undefined;
}) {
  const channels = useProjectChannels(root, true);
  return (
    <div className="space-y-0.5">
      <Item
        nav="chat"
        icon={<IconMessageCircle size={15} />}
        label={msg("总负责")}
        ariaLabel={msg("总负责")}
        indent={16}
        active={leadActive}
        onClick={openLead}
        badge={attention > 0 ? attention : undefined}
      />
      {channels.map((ch) => {
        const row = (
          <Item
            nav={`channel:${ch.id}`}
            icon={<IconHash size={15} />}
            label={ch.title}
            ariaLabel={`# ${ch.title}`}
            indent={16}
            count={ch.openTasks > 0 ? ch.openTasks : undefined}
            active={activeChannel === ch.id}
            onClick={() => openChannel(ch.id)}
          />
        );
        return deleteChannel ? (
          <Deletable
            key={ch.id}
            name={ch.title}
            deleteLabel={msg("删除频道")}
            onDelete={() => deleteChannel(ch.id)}
          >
            {row}
          </Deletable>
        ) : (
          <div key={ch.id}>{row}</div>
        );
      })}
    </div>
  );
}
