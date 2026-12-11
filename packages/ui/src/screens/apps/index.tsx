import { Tooltip } from "@mantine/core";
import type {
  ImportDshPluginResult,
  PersonalAppView,
  SavePersonalAppInput,
} from "@align/contracts";
import { PersonalAppSandbox } from "@align/plugin-kernel/client";
import {
  IconCode,
  IconFolderPlus,
  IconHash,
  IconMessageCircle,
  IconPlus,
  IconSend2,
  IconSparkles,
  IconTrash,
} from "@tabler/icons-react";
import { type FormEvent, useContext, useEffect, useMemo, useState } from "react";

import { ConfirmModal } from "../../components/confirm-modal.js";
import { type CreateChoice, CreateMenu } from "../../components/create-menu.js";
import { Button, Chip, Empty } from "../../components/primitives.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { newAppDraft, takeAppImport } from "../../lib/new-app.js";
import { useThemeMode } from "../../lib/theme-mode.js";
import { type Store, draftKeys, workType } from "../../store.js";
import { StoreCtx } from "../../store/context.js";
import { appBridge } from "./bridge.js";
import { ManifestPanel } from "./manifest-panel.js";

export interface ChannelAreaItem {
  readonly id: string;
  readonly title: string;
}

interface StorePersonalAppsSlice {
  readonly personalApps?: readonly PersonalAppView[];
  readonly apps?: readonly PersonalAppView[];
  readonly selectedAppId?: string | null;
  selectPersonalApp?(appId: string): void;
  savePersonalApp?(input: SavePersonalAppInput): Promise<unknown> | void;
  importDshPlugin?(sourceDir: string): Promise<ImportDshPluginResult | null> | void;
  removePersonalApp?(appId: string): Promise<unknown> | void;
  setPersonalAppChannels?(
    appId: string,
    projectId: string,
    channelIds: readonly string[],
  ): Promise<unknown> | void;
}

export interface PersonalAppsScreenProps {
  readonly apps?: readonly PersonalAppView[];
  readonly areas?: readonly ChannelAreaItem[];
  readonly projectId?: string;
  readonly selectedAppId?: string | null;
  readonly onSelectApp?: (appId: string) => void;
  readonly onSaveApp?: (input: SavePersonalAppInput) => Promise<unknown> | void;
  readonly onRemoveApp?: (appId: string) => Promise<unknown> | void;
  readonly onSetAppChannels?: (
    appId: string,
    projectId: string,
    channelIds: readonly string[],
  ) => Promise<unknown> | void;
  readonly onAskCreatorAgent?: (
    prompt: string,
    app: PersonalAppView | null,
  ) => Promise<unknown> | void;
}

const EMPTY_CHANNELS: readonly string[] = [];

export function PersonalAppsScreen({
  apps: appsProp,
  areas: areasProp,
  projectId: projectIdProp,
  selectedAppId: selectedAppIdProp,
  onSelectApp,
  onSaveApp,
  onRemoveApp,
  onSetAppChannels,
  onAskCreatorAgent,
}: PersonalAppsScreenProps = {}) {
  const store = useContext(StoreCtx) as (Store & StorePersonalAppsSlice) | null;
  const { resolved: resolvedTheme } = useThemeMode();

  const apps = useMemo(
    () => appsProp ?? store?.personalApps ?? store?.apps ?? [],
    [appsProp, store?.personalApps, store?.apps],
  );
  // Only channels can carry a pinned app: the direct children of the project root.
  const areas = useMemo(() => {
    if (areasProp) return areasProp;
    const nodes = store?.nodes ?? [];
    const types = store?.project?.workTypes;
    const roots = nodes.filter(
      (n) => n.parent === null && workType(types, n.workType)?.role === "project",
    );
    if (roots.length === 0) return nodes.filter((n) => n.parent === null);
    return nodes.filter(
      (n) =>
        n.parent !== null &&
        roots.some((r) => r.id === n.parent) &&
        workType(types, n.workType)?.role !== "project",
    );
  }, [areasProp, store?.nodes, store?.project?.workTypes]);
  const projectId = projectIdProp ?? store?.project?.id ?? "default";

  const navAppId = store?.nav?.startsWith("personal-app:")
    ? decodeURIComponent(store.nav.slice("personal-app:".length))
    : store?.nav?.startsWith("app:")
      ? decodeURIComponent(store.nav.slice("app:".length))
      : null;
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const effectiveSelectedId =
    selectedAppIdProp ??
    store?.selectedAppId ??
    navAppId ??
    localSelectedId ??
    apps[0]?.manifest.id ??
    null;

  const activeApp = useMemo(
    () => apps.find((item) => item.manifest.id === effectiveSelectedId) ?? apps[0] ?? null,
    [apps, effectiveSelectedId],
  );

  const [channelOverrides, setChannelOverrides] = useState<Record<string, readonly string[]>>({});
  const [sourceOpen, setSourceOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [draftSource, setDraftSource] = useState("");
  const [creatorPrompt, setCreatorPrompt] = useState("");
  const [submittingPrompt, setSubmittingPrompt] = useState(false);
  const [savingSource, setSavingSource] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // the sidebar's "import a plugin" lands here with the form already open
  const navKey = store?.nav;
  useEffect(() => {
    if (takeAppImport()) setImportOpen(true);
  }, [navKey]);
  const [importDir, setImportDir] = useState("");
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<{
    readonly tone: "ok" | "warn";
    readonly text: string;
  } | null>(null);

  const activeAppId = activeApp?.manifest.id ?? null;
  const pinnedFromPropsKey = activeApp ? activeApp.pinnedChannelIds.join("\0") : "";

  useEffect(() => {
    if (!activeApp) return;
    setChannelOverrides((prev) => {
      if (!(activeApp.manifest.id in prev)) return prev;
      const next = { ...prev };
      delete next[activeApp.manifest.id];
      return next;
    });
  }, [activeAppId, pinnedFromPropsKey, activeApp]);

  useEffect(() => {
    setDraftSource(activeApp?.sourceCode ?? "");
  }, [activeAppId, activeApp?.sourceCode]);

  const pinnedChannels = activeApp
    ? (channelOverrides[activeApp.manifest.id] ?? activeApp.pinnedChannelIds)
    : EMPTY_CHANNELS;
  /** The preview runs as if mounted in the first channel it is pinned to. */
  const previewChannel = pinnedChannels[0];

  const saveHandler = onSaveApp ?? store?.savePersonalApp;
  const importHandler = store?.importDshPlugin;
  const removeHandler = onRemoveApp ?? store?.removePersonalApp;
  const setChannelsHandler = onSetAppChannels ?? store?.setPersonalAppChannels;

  const selectApp = (appId: string) => {
    setLocalSelectedId(appId);
    onSelectApp?.(appId);
    store?.selectPersonalApp?.(appId);
    if (store?.nav?.startsWith("personal-app:") || store?.nav?.startsWith("app:")) {
      store.go(`personal-app:${encodeURIComponent(appId)}`, { tab: "reuse" });
    }
  };

  // After the app is gone the page lands on the next app, or on the chat when none is left.
  const removeActiveApp = async () => {
    if (!activeApp || !removeHandler) return;
    const goneId = activeApp.manifest.id;
    if ((await removeHandler(goneId)) === false) return;
    const next = apps.find((item) => item.manifest.id !== goneId);
    if (next) selectApp(next.manifest.id);
    else store?.go("chat");
  };

  const toggleChannel = async (channelId: string) => {
    if (!activeApp) return;
    const exists = pinnedChannels.includes(channelId);
    const next = exists
      ? pinnedChannels.filter((id) => id !== channelId)
      : [...pinnedChannels, channelId];
    setChannelOverrides((prev) => ({ ...prev, [activeApp.manifest.id]: next }));
    await setChannelsHandler?.(activeApp.manifest.id, projectId, next);
  };

  const submitCreatorPrompt = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = creatorPrompt.trim();
    if (!trimmed || submittingPrompt) return;
    setCreatorPrompt("");
    setSubmittingPrompt(true);
    try {
      const ask = onAskCreatorAgent ?? store?.askCreatorAgent;
      const sent = await ask?.(trimmed, activeApp);
      if (sent === false) setCreatorPrompt(trimmed);
    } catch (error) {
      setCreatorPrompt(trimmed);
      throw error;
    } finally {
      setSubmittingPrompt(false);
    }
  };

  const saveSourceCode = async () => {
    if (!activeApp || !saveHandler || savingSource) return;
    setSavingSource(true);
    try {
      await saveHandler({
        id: activeApp.manifest.id,
        title: activeApp.manifest.title,
        ...(activeApp.manifest.subtitle !== undefined
          ? { subtitle: activeApp.manifest.subtitle }
          : {}),
        sourceCode: draftSource,
        entryUrl: activeApp.entryUrl,
        enabled: activeApp.enabled,
        slots: activeApp.manifest.slots,
        permissions: activeApp.manifest.permissions,
        ...(activeApp.manifest.tools !== undefined ? { tools: activeApp.manifest.tools } : {}),
      });
    } finally {
      setSavingSource(false);
    }
  };

  // New apps are made by talking: the coordinator's app-creator skill does the writing.
  const createBlankApp = () => {
    if (!store) return;
    store.setDraft(draftKeys.coordinator(store.project?.id), newAppDraft());
    store.go("chat");
  };

  // Every "new app" button lists what it can make; talking to the coordinator is the usual way.
  const newAppChoices = (withImport: boolean): CreateChoice[] => [
    {
      id: "chat",
      label: msg("通过对话新建应用"),
      icon: <IconMessageCircle size={14} />,
      isDefault: true,
      onSelect: createBlankApp,
    },
    ...(withImport && importHandler
      ? [
          {
            id: "import",
            label: msg("导入 DSH 插件…"),
            icon: <IconFolderPlus size={14} />,
            onSelect: () => setImportOpen(true),
          },
        ]
      : []),
  ];

  const submitImportDsh = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = importDir.trim();
    if (!trimmed || !importHandler || importing) return;
    setImporting(true);
    setImportNotice(null);
    try {
      const result = await importHandler(trimmed);
      if (result) {
        setImportDir("");
        setImportOpen(false);
        selectApp(result.app.manifest.id);
        setImportNotice(
          result.warnings.length > 0
            ? {
                tone: "warn",
                text: msg("已导入 {0}，注意：{1}", result.app.manifest.title, result.warnings[0]!),
              }
            : {
                tone: "ok",
                text: msg("已导入 DSH 插件 {0}", result.app.manifest.title),
              },
        );
      }
    } finally {
      setImporting(false);
    }
  };

  const liveApp: PersonalAppView | null = useMemo(() => {
    if (!activeApp) return null;
    return {
      ...activeApp,
      pinnedChannelIds: pinnedChannels,
      ...(sourceOpen ? { sourceCode: draftSource } : {}),
    };
  }, [activeApp, pinnedChannels, sourceOpen, draftSource]);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-shell">
      {apps.length > 1 && (
        <div
          role="tablist"
          aria-label={msg("个人应用列表")}
          className="flex h-10 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line-1 bg-panel px-4"
        >
          {apps.map((item) => {
            const selected = item.manifest.id === activeApp?.manifest.id;
            return (
              <Chip
                key={item.manifest.id}
                role="tab"
                aria-selected={selected}
                active={selected}
                onClick={() => selectApp(item.manifest.id)}
              >
                {item.manifest.title}
              </Chip>
            );
          })}
          {store && (
            <CreateMenu
              choices={newAppChoices(true)}
              trigger={
                <Button variant="ghost" size="xs" leftSection={<IconPlus size={14} />}>
                  {msg("新建应用")}
                </Button>
              }
            />
          )}
        </div>
      )}

      {liveApp ? (
        <>
          <header
            data-titlebar-row
            className="chrome-pad relative flex shrink-0 items-center gap-2 border-b border-line-1 bg-panel pr-5 [--chrome-pad:20px]"
          >
            <h1
              className="min-w-0 flex-1 truncate text-[14px] font-semibold text-text-1"
              title={liveApp.manifest.subtitle}
            >
              {liveApp.manifest.title}
            </h1>
            <div className="relative shrink-0">
              <Button
                variant={pinOpen ? "purple" : "ghost"}
                size="sm"
                leftSection={<IconHash size={14} />}
                aria-expanded={pinOpen}
                onClick={() => setPinOpen((open) => !open)}
              >
                {msg("固定到频道 · {0}", pinnedChannels.length)}
              </Button>
              {pinOpen && (
                <div className="absolute right-0 top-full z-20 mt-1 flex w-56 flex-col gap-0.5 rounded-lg border border-line-1 bg-panel p-1.5">
                  {areas.length === 0 ? (
                    <span className="px-2 py-1.5 text-[12px] text-text-3">
                      {msg("当前项目暂无可用 #频道")}
                    </span>
                  ) : (
                    areas.map((area) => {
                      const pinned = pinnedChannels.includes(area.id);
                      return (
                        <button
                          key={area.id}
                          type="button"
                          aria-pressed={pinned}
                          onClick={() => void toggleChannel(area.id)}
                          className={cn(
                            "flex h-(--row) min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-[12.5px]",
                            pinned ? "bg-purple-bg text-purple" : "text-text-2 hover:bg-hover",
                          )}
                        >
                          <IconHash size={12} className="shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{area.title}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
            <Button
              variant={creatorOpen ? "purple" : "ghost"}
              size="sm"
              leftSection={<IconSparkles size={14} />}
              aria-expanded={creatorOpen}
              onClick={() => setCreatorOpen((open) => !open)}
            >
              {msg("修改")}
            </Button>
            <Button
              variant={detailsOpen ? "purple" : "ghost"}
              size="sm"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((open) => !open)}
            >
              {msg("详情")}
            </Button>
            <Button
              variant={sourceOpen ? "purple" : "ghost"}
              size="sm"
              leftSection={<IconCode size={14} />}
              aria-expanded={sourceOpen}
              onClick={() => setSourceOpen((open) => !open)}
            >
              {sourceOpen ? msg("收起源码") : msg("查看源码")}
            </Button>
            {importHandler && (
              <Tooltip label={msg("导入 DSH 插件")}>
                <Button
                  variant={importOpen ? "purple" : "ghost"}
                  size="sm"
                  aria-label={msg("导入 DSH 插件")}
                  aria-expanded={importOpen}
                  onClick={() => setImportOpen((open) => !open)}
                >
                  <IconFolderPlus size={14} />
                </Button>
              </Tooltip>
            )}
            {store && apps.length <= 1 && (
              <CreateMenu
                choices={newAppChoices(true)}
                tooltip={msg("新建应用")}
                trigger={
                  <Button variant="ghost" size="sm" aria-label={msg("新建应用")}>
                    <IconPlus size={14} />
                  </Button>
                }
              />
            )}
            {removeHandler && (
              <Tooltip label={msg("删除个人应用")}>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={msg("删除个人应用")}
                  onClick={() => setConfirmRemove(true)}
                >
                  <IconTrash size={14} />
                </Button>
              </Tooltip>
            )}
          </header>

          <ConfirmModal
            opened={confirmRemove}
            title={msg("删除个人应用")}
            confirmLabel={msg("删除")}
            onConfirm={() => void removeActiveApp()}
            onClose={() => setConfirmRemove(false)}
          >
            <p>{msg("将删除应用「{0}」。", liveApp.manifest.title)}</p>
            <p>{msg("它的源码会一并删除，此操作无法撤销。")}</p>
          </ConfirmModal>

          {importOpen && importHandler && (
            <form
              onSubmit={(event) => void submitImportDsh(event)}
              className="flex shrink-0 items-center gap-2 border-b border-line-1 bg-panel-2 px-5 py-2.5"
            >
              <Chip className="font-mono text-[11px]">DSH</Chip>
              <input
                type="text"
                value={importDir}
                onChange={(event) => setImportDir(event.target.value)}
                aria-label={msg("本地 DSH 插件目录路径")}
                placeholder={msg(
                  "粘贴本地 DSH 插件目录绝对路径（含 package.json 或 align-app.json）",
                )}
                className="h-(--row) min-w-0 flex-1 truncate rounded-md border border-line-1 bg-panel px-3 font-mono text-[12px] text-text-1 placeholder:text-text-4 focus:border-purple-border"
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!importDir.trim() || importing}
              >
                {msg("导入")}
              </Button>
            </form>
          )}

          {importNotice && (
            <div
              role="status"
              className={cn(
                "flex shrink-0 items-center justify-between gap-2 border-b border-line-1 px-5 py-2 text-[12px]",
                importNotice.tone === "warn" ? "bg-amber-bg text-amber" : "bg-panel-2 text-text-2",
              )}
            >
              <span className="min-w-0 flex-1 truncate">{importNotice.text}</span>
              <Button variant="ghost" size="xs" onClick={() => setImportNotice(null)}>
                {msg("知道了")}
              </Button>
            </div>
          )}

          {creatorOpen && (
            <form
              onSubmit={(event) => void submitCreatorPrompt(event)}
              className="flex shrink-0 items-center gap-2 border-b border-line-1 bg-panel-2 px-5 py-2.5"
            >
              <Chip active icon={<IconSparkles size={13} />}>
                {msg("Creator · 200ms HMR")}
              </Chip>
              <input
                type="text"
                value={creatorPrompt}
                onChange={(event) => setCreatorPrompt(event.target.value)}
                aria-label={msg("Creator 模式指令")}
                placeholder={msg(
                  "一句话让 Ada 在沙盒中生成或热改此个人应用（200ms HMR 实时生效）…",
                )}
                className="h-(--row) min-w-0 flex-1 truncate rounded-md border border-line-1 bg-panel px-3 text-[13px] text-text-1 placeholder:text-text-4 focus:border-purple-border"
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={!creatorPrompt.trim() || submittingPrompt}
              >
                <IconSend2 size={14} />
                {msg("发送给 Ada")}
              </Button>
            </form>
          )}

          <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <div className="min-h-0 min-w-0 flex-1 overflow-auto">
              <div className="h-full min-h-[280px] overflow-hidden">
                <PersonalAppSandbox
                  app={liveApp}
                  projectId={projectId}
                  theme={resolvedTheme}
                  {...(previewChannel !== undefined ? { channelId: previewChannel } : {})}
                  {...(store
                    ? {
                        onBridgeRequest: appBridge(
                          store.personalAppRequest,
                          liveApp.manifest.id,
                          previewChannel,
                        ),
                      }
                    : {})}
                />
              </div>
            </div>

            {detailsOpen && (
              <ManifestPanel
                app={liveApp}
                channelTitle={(id) => areas.find((area) => area.id === id)?.title ?? id}
              />
            )}

            {sourceOpen && (
              <aside
                aria-label={msg("个人应用源码抽屉")}
                className="flex w-[400px] shrink-0 flex-col border-l border-line-1 bg-panel"
              >
                <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line-1 px-3">
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-text-2">
                    {liveApp.manifest.entry}
                  </span>
                  <Chip className="font-mono text-[11px]">200ms HMR</Chip>
                  {saveHandler && (
                    <Button
                      variant="primary"
                      size="xs"
                      disabled={savingSource}
                      onClick={() => void saveSourceCode()}
                    >
                      {msg("保存源码")}
                    </Button>
                  )}
                </div>
                <textarea
                  value={draftSource}
                  onChange={(event) => setDraftSource(event.target.value)}
                  aria-label={msg("个人应用源码")}
                  spellCheck={false}
                  className="min-h-0 flex-1 resize-none bg-panel p-3 font-mono text-[12px] leading-[1.6] text-text-1 focus:border-purple-border"
                />
              </aside>
            )}
          </div>
        </>
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          <form
            onSubmit={(event) => void submitCreatorPrompt(event)}
            className="flex shrink-0 items-center gap-2 border-b border-line-1 bg-panel px-5 py-2.5"
          >
            <Chip active icon={<IconSparkles size={13} />}>
              {msg("Creator · 200ms HMR")}
            </Chip>
            <input
              type="text"
              value={creatorPrompt}
              onChange={(event) => setCreatorPrompt(event.target.value)}
              aria-label={msg("Creator 模式指令")}
              placeholder={msg("一句话让 Ada 在沙盒中生成或热改此个人应用（200ms HMR 实时生效）…")}
              className="h-(--row) min-w-0 flex-1 truncate rounded-md border border-line-1 bg-panel-2 px-3 text-[13px] text-text-1 placeholder:text-text-4 focus:border-purple-border"
            />
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={!creatorPrompt.trim() || submittingPrompt}
            >
              <IconSend2 size={14} />
              {msg("发送给 Ada")}
            </Button>
          </form>
          <Empty
            icon={<IconSparkles size={18} />}
            action={
              store ? (
                <CreateMenu
                  choices={newAppChoices(false)}
                  trigger={
                    <Button variant="primary" size="md">
                      <IconPlus size={14} />
                      {msg("新建个人应用")}
                    </Button>
                  }
                />
              ) : undefined
            }
          >
            {msg(
              "个人应用保存在 ~/.align/apps/ 下归你个人所有，可按需固定到任意项目的 #频道 顶栏。",
            )}
          </Empty>
        </div>
      )}
    </div>
  );
}
