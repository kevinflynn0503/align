import { Menu } from "@mantine/core";
import {
  IconChevronDown,
  IconChevronRight,
  IconFolder,
  IconHash,
  IconFilePlus,
  IconLinkOff,
  IconMessageCircle,
  IconPencil,
  IconPlus,
  IconSearch,
  IconTrash,
} from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";

import { ConfirmModal } from "../../components/confirm-modal.js";
import { CreateMenu } from "../../components/create-menu.js";
import { ManagedRow } from "../../components/managed-row.js";
import { Button } from "../../components/primitives.js";
import { ResourceIcon } from "../../components/sidebar.js";
import type { TreeNode } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { FileScreen } from "../files/index.js";
import { RegisterFileModal } from "./context-register-modal.js";
import { type ContextResource, draftKeys, useContextRecords, useStore } from "../../store.js";
import { isWorkBodyResource } from "../../store/work-body.js";

const STATUS_ORDER = ["adopted", "draft", "archived"] as const;

/**
 * Permanent Left File Directory (`224px`) + Right Live Markdown/Excalidraw Preview (`flex-1`),
 * keeping file rows completely clean (no pin clutter inside file rows).
 */
export function ContextSplitView({
  focusedChannelId,
  channels,
  projectName,
  projectId,
}: {
  focusedChannelId?: string | undefined;
  channels: readonly TreeNode[];
  projectName?: string | undefined;
  projectId?: string | undefined;
}) {
  const s = useStore();
  const [query, setQuery] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [selectedPath, setSelectedPath] = useState<string>("");
  const records = useContextRecords();
  const [registering, setRegistering] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{
    resource: ContextResource;
    mode: "delete" | "unregister";
  } | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  // Draft and archived entries stay folded until asked for; keys are `${group}:${status}`.
  const [expandedStatus, setExpandedStatus] = useState<Set<string>>(() => new Set());

  const channelSubtrees = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const ch of channels) {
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
      map.set(ch.id, sub);
    }
    return map;
  }, [channels, s.nodes]);

  const allDocs = useMemo(() => {
    const allProjectNodeIds = new Set<string>(projectId ? [projectId] : []);
    for (const sub of channelSubtrees.values()) {
      for (const id of sub) allProjectNodeIds.add(id);
    }
    const allProjectDocPaths = new Set(
      s.nodes.filter((n) => allProjectNodeIds.has(n.id)).flatMap((n) => n.docs),
    );

    return s.contextResources.filter((res) => {
      if (res.kind === "definition" || res.kind === "feedback" || res.navigation === false)
        return false;
      if (isWorkBodyResource(res, s.nodes, s.contextResources)) return false;
      if (focusedChannelId) {
        const sub = channelSubtrees.get(focusedChannelId) ?? new Set([focusedChannelId]);
        const subDocs = new Set(s.nodes.filter((n) => sub.has(n.id)).flatMap((n) => n.docs));
        return (res.ownerId && sub.has(res.ownerId)) || subDocs.has(res.path);
      }
      if (projectId) {
        if (!res.ownerId) return true;
        return allProjectNodeIds.has(res.ownerId) || allProjectDocPaths.has(res.path);
      }
      return true;
    });
  }, [s.contextResources, s.nodes, focusedChannelId, projectId, channelSubtrees]);

  const filteredDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allDocs;
    return allDocs.filter(
      (d) => d.title.toLowerCase().includes(q) || d.path.toLowerCase().includes(q),
    );
  }, [allDocs, query]);

  const groups = useMemo(() => {
    if (focusedChannelId) {
      const bucket = new Map<
        string,
        { id: string; title: string; isChannel: boolean; items: ContextResource[] }
      >();
      for (const doc of filteredDocs) {
        const ownerNode = doc.ownerId ? s.helpers.nodeById(doc.ownerId) : undefined;
        const folderKey = ownerNode?.id ?? "docs";
        const folderTitle = ownerNode?.title ?? msg("参考资料");
        if (!bucket.has(folderKey)) {
          bucket.set(folderKey, {
            id: folderKey,
            title: folderTitle,
            isChannel: false,
            items: [],
          });
        }
        bucket.get(folderKey)!.items.push(doc);
      }
      return [...bucket.values()];
    }

    const bucket = new Map<
      string,
      { id: string; title: string; isChannel: boolean; items: ContextResource[] }
    >();
    bucket.set("__project__", {
      id: "__project__",
      title: msg("项目通用上下文"),
      isChannel: false,
      items: [],
    });
    for (const ch of channels) {
      bucket.set(ch.id, {
        id: ch.id,
        title: ch.title,
        isChannel: true,
        items: [],
      });
    }

    for (const doc of filteredDocs) {
      let matchedChannelId: string | null = null;
      for (const [chId, sub] of channelSubtrees.entries()) {
        const subDocs = s.nodes.filter((n) => sub.has(n.id)).flatMap((n) => n.docs);
        if ((doc.ownerId && sub.has(doc.ownerId)) || subDocs.includes(doc.path)) {
          matchedChannelId = chId;
          break;
        }
      }
      if (matchedChannelId && bucket.has(matchedChannelId)) {
        bucket.get(matchedChannelId)!.items.push(doc);
      } else {
        bucket.get("__project__")?.items.push(doc);
      }
    }

    return [...bucket.values()].filter((g) => g.items.length > 0);
  }, [channels, focusedChannelId, filteredDocs, channelSubtrees, s.nodes, s.helpers]);

  const activePath = useMemo(() => {
    if (selectedPath && allDocs.some((d) => d.path === selectedPath)) return selectedPath;
    const fromStore = s.file?.split("#")[0] ?? "";
    if (fromStore && allDocs.some((d) => d.path === fromStore)) return fromStore;
    return allDocs[0]?.path ?? "";
  }, [selectedPath, s.file, allDocs]);

  useEffect(() => {
    if (!activePath) return;
    if ((s.file?.split("#")[0] ?? "") !== activePath) {
      s.navigate({ file: activePath }, { replace: true });
    }
  }, [activePath, s]);

  const selectDoc = (path: string) => {
    setSelectedPath(path);
    s.navigate({ file: path }, { replace: true });
  };

  const attempt = async (work: () => Promise<unknown>) => {
    setRecordError(null);
    try {
      await work();
    } catch (failure) {
      setRecordError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const register = (path: string) => {
    setRegistering(false);
    void attempt(async () => {
      await records.register({
        path,
        title: path.split("/").pop() ?? path,
        ...(focusedChannelId ? { owner: focusedChannelId } : {}),
      });
      setSelectedPath(path);
    });
  };
  // Context comes from registration; the other way in is to ask the coordinator to tidy it.
  const tidyByChat = () => {
    s.setDraft(draftKeys.coordinator(s.project?.id), msg("整理一下项目上下文："));
    s.go("chat");
  };
  const newChoices = [
    ...(records.canRegister
      ? [
          {
            id: "register",
            label: msg("登记文件"),
            icon: <IconFilePlus size={14} />,
            isDefault: true,
            onSelect: () => setRegistering(true),
          },
        ]
      : []),
    {
      id: "chat",
      label: msg("通过对话整理"),
      icon: <IconMessageCircle size={14} />,
      isDefault: !records.canRegister,
      onSelect: tidyByChat,
    },
  ];
  const gone = (resource: ContextResource) => {
    if (selectedPath === resource.path) setSelectedPath("");
    if ((s.file?.split("#")[0] ?? "") === resource.path)
      s.navigate({ file: null }, { replace: true });
  };

  const toggleGroup = (id: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      <aside
        aria-label={msg("上下文目录")}
        style={{ width: 224 }}
        className="flex h-full shrink-0 flex-col border-r border-line-1 bg-panel-2/50 px-2.5 py-3 select-none"
      >
        <div className="mb-2 flex items-center justify-between px-1.5">
          <span className="min-w-0 truncate text-[12.5px] font-semibold text-text-1">
            {focusedChannelId
              ? msg("上下文目录")
              : msg("{0} · 上下文目录", projectName ?? msg("项目"))}
          </span>
          <CreateMenu
            choices={newChoices}
            trigger={
              <Button variant="ghost" size="xs" leftSection={<IconPlus size={13} />}>
                {msg("新建")}
              </Button>
            }
          />
        </div>

        <div className="mb-2 flex h-7 items-center gap-1.5 rounded-lg border border-line-1 bg-panel px-2 text-[12px]">
          <IconSearch size={12.5} className="shrink-0 text-text-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            placeholder={msg("筛选上下文文件…")}
            className="h-full min-w-0 flex-1 bg-transparent text-text-1 outline-none placeholder:text-text-3"
          />
        </div>

        {recordError && (
          <p role="alert" className="mb-2 px-1 text-[11.5px] text-red">
            {recordError}
          </p>
        )}

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          {groups.length === 0 ? (
            <div className="px-2 py-6 text-center text-[12px] text-text-3">{msg("暂无文件")}</div>
          ) : (
            groups.map((group) => {
              const collapsed = collapsedGroups.has(group.id);
              return (
                <div key={group.id}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    className="flex h-6 w-full cursor-pointer items-center gap-1 rounded-md px-1.5 text-left text-[11.5px] font-medium text-text-3 hover:bg-hover hover:text-text-1"
                  >
                    {collapsed ? <IconChevronRight size={11} /> : <IconChevronDown size={11} />}
                    {group.isChannel ? (
                      <IconHash size={11.5} className="shrink-0" />
                    ) : (
                      <IconFolder size={11.5} className="shrink-0" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{group.title}</span>
                    <span className="shrink-0 tabular-nums text-[10.5px]">
                      {group.items.length}
                    </span>
                  </button>

                  {!collapsed && (
                    <div className="mt-0.5 space-y-0.5 pl-2.5">
                      {STATUS_ORDER.map((status) => {
                        const items = group.items.filter(
                          (doc) => (doc.status ?? "adopted") === status,
                        );
                        if (!items.length) return null;
                        const key = `${group.id}:${status}`;
                        const open = status === "adopted" || expandedStatus.has(key);
                        return (
                          <div key={status}>
                            {status !== "adopted" && (
                              <button
                                type="button"
                                aria-expanded={open}
                                onClick={() =>
                                  setExpandedStatus((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(key)) next.delete(key);
                                    else next.add(key);
                                    return next;
                                  })
                                }
                                className="flex h-6 w-full cursor-pointer items-center gap-1 rounded-md px-1.5 text-left text-[11px] text-text-3 hover:bg-hover hover:text-text-1"
                              >
                                {open ? (
                                  <IconChevronDown size={10.5} />
                                ) : (
                                  <IconChevronRight size={10.5} />
                                )}
                                <span className="min-w-0 flex-1 truncate">
                                  {status === "draft" ? msg("草稿") : msg("归档")}
                                </span>
                                <span className="shrink-0 tabular-nums text-[10.5px]">
                                  {items.length}
                                </span>
                              </button>
                            )}
                            {open &&
                              items.map((doc) => {
                                const active = doc.path === activePath;
                                const owner = doc.ownerId ? s.helpers.nodeById(doc.ownerId) : null;
                                const button = (
                                  <button
                                    type="button"
                                    data-file={doc.path}
                                    title={
                                      [
                                        owner?.title,
                                        doc.verifiedAt && msg("核对于 {0}", doc.verifiedAt),
                                      ]
                                        .filter(Boolean)
                                        .join(" · ") || doc.title
                                    }
                                    aria-label={doc.title}
                                    onClick={() => selectDoc(doc.path)}
                                    className={cn(
                                      "flex h-(--row) w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-lg pl-2 pr-8 text-left text-[12.5px] transition-colors",
                                      active
                                        ? "bg-selected font-medium text-text-1"
                                        : "text-text-2 hover:bg-hover hover:text-text-1",
                                      status === "archived" && "opacity-70",
                                    )}
                                  >
                                    <span className="shrink-0 text-text-3">
                                      <ResourceIcon resource={doc} size={13.5} />
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">{doc.title}</span>
                                    {owner && (
                                      <span className="max-w-14 min-w-0 truncate text-[10.5px] text-text-3">
                                        {owner.title}
                                      </span>
                                    )}
                                    {doc.verifiedAt && (
                                      <span className="shrink-0 whitespace-nowrap text-[10.5px] tabular-nums text-text-3">
                                        {doc.verifiedAt.slice(5)}
                                      </span>
                                    )}
                                  </button>
                                );
                                const isCanvas = doc.kind === "canvas";
                                const canRename = isCanvas && records.canRenameCanvas;
                                const canRemove = isCanvas
                                  ? records.canDeleteCanvas
                                  : records.canUnregister;
                                if (!canRename && !canRemove)
                                  return <div key={doc.id}>{button}</div>;
                                return (
                                  <ManagedRow
                                    key={doc.id}
                                    name={doc.title}
                                    renaming={renaming === doc.id}
                                    onRename={(title) => {
                                      setRenaming(null);
                                      void attempt(() => records.renameCanvas(doc.id, title));
                                    }}
                                    onCancelRename={() => setRenaming(null)}
                                    menu={
                                      <>
                                        {canRename && (
                                          <Menu.Item
                                            leftSection={<IconPencil size={14} />}
                                            onClick={() => setRenaming(doc.id)}
                                          >
                                            {msg("重命名")}
                                          </Menu.Item>
                                        )}
                                        {canRemove && (
                                          <Menu.Item
                                            color="red"
                                            leftSection={
                                              isCanvas ? (
                                                <IconTrash size={14} />
                                              ) : (
                                                <IconLinkOff size={14} />
                                              )
                                            }
                                            onClick={() =>
                                              setRemoving({
                                                resource: doc,
                                                mode: isCanvas ? "delete" : "unregister",
                                              })
                                            }
                                          >
                                            {isCanvas ? msg("删除") : msg("取消登记")}
                                          </Menu.Item>
                                        )}
                                      </>
                                    }
                                  >
                                    {button}
                                  </ManagedRow>
                                );
                              })}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
      <RegisterFileModal
        opened={registering}
        registered={new Set(s.contextResources.map((resource) => resource.path))}
        onClose={() => setRegistering(false)}
        onPick={register}
      />
      <ConfirmModal
        opened={removing !== null}
        title={removing?.mode === "delete" ? msg("删除画布") : msg("取消登记")}
        confirmLabel={removing?.mode === "delete" ? msg("删除") : msg("取消登记")}
        onConfirm={() => {
          if (!removing) return;
          const { resource, mode } = removing;
          void attempt(async () => {
            await (mode === "delete"
              ? records.deleteCanvas(resource.id)
              : records.unregister(resource.id));
            gone(resource);
          });
        }}
        onClose={() => setRemoving(null)}
      >
        {removing?.mode === "delete" ? (
          <>
            <p>{msg("将删除画布「{0}」及其中的内容。", removing.resource.title)}</p>
            <p>{msg("此操作无法撤销。")}</p>
          </>
        ) : (
          <>
            <p>{msg("将取消登记「{0}」。", removing?.resource.title ?? "")}</p>
            <p>{msg("文件仍保留在仓库里，不会被删除。")}</p>
          </>
        )}
      </ConfirmModal>

      <div className="min-h-0 min-w-0 flex-1 overflow-hidden bg-panel">
        {activePath ? (
          <FileScreen filePath={activePath} />
        ) : (
          <div className="flex h-full items-center justify-center text-[13px] text-text-3">
            {msg("请在左侧目录选择文件预览")}
          </div>
        )}
      </div>
    </div>
  );
}
