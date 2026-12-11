import {
  type GlobalMemoryItem,
  type SaveGlobalMemoryInput,
  STARTER_MEMORY_ID,
} from "@align/contracts";
import { Modal, Tooltip } from "@mantine/core";
import {
  IconBrain,
  IconEdit,
  IconHash,
  IconPlus,
  IconSearch,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { type FormEvent, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { ConfirmModal } from "../../components/confirm-modal.js";
import { Button, Chip, Empty } from "../../components/primitives.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { type Store, workType } from "../../store.js";
import { StoreCtx } from "../../store/context.js";

/*
 * Global memories (`~/.align/memories.yaml`) as a calm Feedback-style masonry
 * waterfall: one clean sticky bar across the top, variable-height editorial
 * cards below, and clickable `#频道` tags placed directly on each card.
 */

interface StoreGlobalMemoriesSlice {
  readonly globalMemories?: readonly GlobalMemoryItem[];
  readonly memories?: readonly GlobalMemoryItem[];
  saveGlobalMemory?(input: SaveGlobalMemoryInput): Promise<GlobalMemoryItem | unknown> | void;
  seedStarterMemory?(card: { title: string; body: string }): Promise<void>;
  removeGlobalMemory?(memoryId: string): Promise<unknown> | void;
}

export interface GlobalMemoriesScreenProps {
  readonly memories?: readonly GlobalMemoryItem[];
  readonly areas?: readonly { readonly id: string; readonly title: string }[];
  readonly projectId?: string;
  readonly onSaveMemory?: (
    input: SaveGlobalMemoryInput,
  ) => Promise<GlobalMemoryItem | unknown> | void;
  readonly onRemoveMemory?: (memoryId: string) => Promise<unknown> | void;
}

const TAG_TINTS = [
  "bg-tint-purple text-purple",
  "bg-tint-blue text-blue",
  "bg-tint-green text-green",
  "bg-tint-amber text-amber",
] as const;

function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#+/, "");
}

function tagTint(label: string): string {
  let hash = 0;
  for (let i = 0; i < label.length; i += 1) {
    hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  }
  return TAG_TINTS[hash % TAG_TINTS.length]!;
}

function shortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function GlobalMemoriesScreen({
  memories: memoriesProp,
  areas: areasProp,
  projectId: projectIdProp,
  onSaveMemory,
  onRemoveMemory,
}: GlobalMemoriesScreenProps = {}) {
  const store = useContext(StoreCtx) as (Store & StoreGlobalMemoriesSlice) | null;
  const externalMemories = memoriesProp ?? store?.globalMemories ?? store?.memories;
  const areas = useMemo(() => areasProp ?? store?.nodes ?? [], [areasProp, store?.nodes]);
  const projectId = projectIdProp ?? store?.project?.id;

  const [items, setItems] = useState<readonly GlobalMemoryItem[]>(externalMemories ?? []);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftChannelTag, setDraftChannelTag] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<GlobalMemoryItem | null>(null);

  useEffect(() => {
    if (externalMemories !== undefined) setItems(externalMemories);
  }, [externalMemories]);

  // The first visit ever leaves one example card behind (the Host does it once and remembers).
  const seedStarter = store?.seedStarterMemory;
  useEffect(() => {
    void seedStarter?.({
      title: msg("示例：先看现有组件，再写新的"),
      body: msg(
        "做界面改动前先找项目里已有的组件和样式，能复用就不新写。\n\n这是一张示例记忆：Agent 在合适的时候会保存这样的经验，你也可以随时修改或删除它。",
      ),
    });
  }, [seedStarter]);

  const saveHandler = onSaveMemory ?? store?.saveGlobalMemory;
  const removeHandler = onRemoveMemory ?? store?.removeGlobalMemory;

  // Map channel ids (e.g. `auth`) to display titles (e.g. `登录与账户`) so tags
  // on cards and modal quick-picks stay human-readable and deduplicated.
  const areaTitleByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const area of areas) {
      const id = normalizeTag(area.id);
      const title = normalizeTag(area.title || area.id);
      if (id && title) map.set(id, title);
      if (title) map.set(title, title);
    }
    return map;
  }, [areas]);

  const displayTagOf = useCallback(
    (raw?: string | null): string => {
      const clean = normalizeTag(raw ?? "");
      if (!clean) return "";
      return areaTitleByKey.get(clean) ?? clean;
    },
    [areaTitleByKey],
  );

  const quickChannelTags = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    // Only suggest top-level `# 频道` nodes (never project root or nested task sub-nodes).
    const nodes = store?.nodes;
    const types = store?.project?.workTypes;
    const topChannels =
      !areasProp && nodes
        ? (() => {
            const roots = nodes.filter(
              (n) => n.parent === null && workType(types, n.workType)?.role === "project",
            );
            return roots.length > 0
              ? nodes.filter(
                  (n) =>
                    n.parent !== null &&
                    roots.some((r) => r.id === n.parent) &&
                    workType(types, n.workType)?.role !== "project",
                )
              : nodes.filter((n) => n.parent === null);
          })()
        : areas;
    for (const area of topChannels) {
      const label = normalizeTag(area.title || area.id);
      if (label && !seen.has(label)) {
        seen.add(label);
        list.push(label);
      }
    }
    for (const item of items) {
      const label = displayTagOf(item.channelTag);
      if (label && !seen.has(label)) {
        seen.add(label);
        list.push(label);
      }
    }
    return list;
  }, [areas, areasProp, displayTagOf, items, store?.nodes, store?.project?.workTypes]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((item) => {
      const label = displayTagOf(item.channelTag);
      if (activeTag && label !== activeTag) return false;
      if (!query) return true;
      return (
        item.title.toLowerCase().includes(query) ||
        item.body.toLowerCase().includes(query) ||
        label.toLowerCase().includes(query)
      );
    });
  }, [items, activeTag, search, displayTagOf]);

  const startCreate = () => {
    setEditingId("new");
    setDraftTitle("");
    setDraftChannelTag(activeTag ?? "");
    setDraftBody("");
  };

  const startEdit = (item: GlobalMemoryItem) => {
    setEditingId(item.id);
    setDraftTitle(item.title);
    setDraftChannelTag(displayTagOf(item.channelTag));
    setDraftBody(item.body);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraftTitle("");
    setDraftChannelTag("");
    setDraftBody("");
  };

  const submitForm = async (event: FormEvent) => {
    event.preventDefault();
    const title = draftTitle.trim();
    const body = draftBody.trim();
    if (!title || !body || saving) return;
    const channelTag = normalizeTag(draftChannelTag);
    const input: SaveGlobalMemoryInput = {
      ...(editingId && editingId !== "new" ? { id: editingId } : {}),
      title,
      body,
      ...(channelTag ? { channelTag } : {}),
      ...(projectId ? { projectId } : {}),
    };
    setSaving(true);
    try {
      const result = await saveHandler?.(input);
      const now = new Date().toISOString();
      const saved: GlobalMemoryItem =
        result && typeof result === "object" && "id" in result
          ? (result as GlobalMemoryItem)
          : {
              id: editingId && editingId !== "new" ? editingId : `mem-${Date.now()}`,
              title,
              body,
              ...(channelTag ? { channelTag } : {}),
              ...(projectId ? { projectId } : {}),
              updatedAt: now,
            };
      setItems((prev) => {
        const exists = prev.some((entry) => entry.id === saved.id);
        return exists
          ? prev.map((entry) => (entry.id === saved.id ? saved : entry))
          : [saved, ...prev];
      });
      cancelEdit();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await removeHandler?.(id);
    setItems((prev) => prev.filter((entry) => entry.id !== id));
    if (editingId === id) cancelEdit();
  };

  return (
    <div className="h-full min-h-0 min-w-0 overflow-y-auto bg-panel px-6 pb-12">
      <div className="mx-auto max-w-[1400px]">
        {/* Single clean sticky header bar — no heavy multi-row tab clutter */}
        <header
          data-titlebar-row
          className="chrome-pad sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 bg-panel [--chrome-pad:0px]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <h1 className="min-w-0 truncate text-[15px] font-semibold text-text-1">
              {msg("全局记忆")}
            </h1>
            <span className="shrink-0 whitespace-nowrap font-mono text-[12px] tabular-nums text-text-3">
              {msg("{0} 条", filtered.length)}
            </span>
            {activeTag && (
              <button
                type="button"
                onClick={() => setActiveTag(null)}
                aria-label={msg("清除频道筛选：{0}", activeTag)}
                className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md bg-tint-purple px-2 text-[11.5px] font-medium text-purple transition-colors hover:bg-purple-bg"
              >
                <IconHash size={11} className="shrink-0" />
                <span>{activeTag}</span>
                <IconX size={11} className="ml-0.5 shrink-0 opacity-75" />
              </button>
            )}
          </div>

          <div className="flex min-w-0 shrink-0 items-center gap-2">
            <div className="relative flex w-[220px] max-w-full shrink-0 items-center">
              <IconSearch size={14} className="pointer-events-none absolute left-2.5 text-text-3" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label={msg("搜索全局记忆")}
                placeholder={msg("搜索记忆标题或内容…")}
                className="h-(--row) w-full min-w-0 truncate rounded-lg border border-line-1 bg-panel-2 pl-8 pr-2.5 text-[12.5px] text-text-1 outline-none placeholder:text-text-4 focus:border-line-2"
              />
            </div>
            <Button
              variant="primary"
              size="sm"
              leftSection={<IconPlus size={14} />}
              onClick={startCreate}
            >
              {msg("新建记忆")}
            </Button>
          </div>
        </header>

        {items.some((item) => item.id === STARTER_MEMORY_ID) && (
          <section
            aria-label={msg("什么是记忆")}
            className="mb-4 mt-1 flex items-start gap-3 rounded-xl border border-line-1 bg-panel-2 px-4 py-3"
          >
            <IconBrain size={16} className="mt-0.5 shrink-0 text-text-3" />
            <div className="min-w-0">
              <h2 className="text-[13px] font-semibold text-text-1">{msg("什么是记忆")}</h2>
              <p className="mt-1 text-[12.5px] leading-[1.65] text-text-2">
                {msg("记忆是跨项目的经验，Agent 会在合适时保存，你也可以手动添加。")}
              </p>
            </div>
          </section>
        )}

        {filtered.length === 0 ? (
          <Empty
            icon={<IconBrain size={18} />}
            className="py-20"
            action={
              activeTag || search.trim() ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setActiveTag(null);
                    setSearch("");
                  }}
                >
                  {msg("显示全部记忆")}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  leftSection={<IconPlus size={14} />}
                  onClick={startCreate}
                >
                  {msg("新建记忆")}
                </Button>
              )
            }
          >
            {activeTag || search.trim()
              ? msg("没有符合条件的记忆。")
              : msg("还没有记忆。Agent 会在合适时保存跨项目的经验，你也可以手动添加第一条。")}
          </Empty>
        ) : (
          /* Feedback-style masonry waterfall with tags right on each card */
          <div className="columns-1 gap-4 pt-1 sm:columns-2 lg:columns-3 xl:columns-4">
            {filtered.map((item) => {
              const tag = displayTagOf(item.channelTag);
              const tagActive = Boolean(tag) && activeTag === tag;
              return (
                <article
                  key={item.id}
                  aria-label={item.title}
                  className={cn(
                    "group mb-4 break-inside-avoid overflow-hidden rounded-xl border border-line-1 transition-colors hover:border-line-2",
                    tagActive ? "bg-purple-bg" : "bg-panel hover:bg-hover",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    className="block w-full cursor-pointer px-4 pb-3.5 pt-3.5 text-left"
                  >
                    <h2 className="line-clamp-2 break-words text-[13.5px] font-semibold leading-[1.5] text-text-1">
                      {item.title}
                    </h2>
                    <p className="mt-2 line-clamp-8 whitespace-pre-wrap break-words text-[12.5px] leading-[1.68] text-text-2">
                      {item.body}
                    </p>
                  </button>

                  <div className="flex items-center justify-between gap-2 border-t border-line-1 px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {tag ? (
                        <button
                          type="button"
                          aria-label={tag}
                          aria-pressed={tagActive}
                          onClick={() => setActiveTag(tagActive ? null : tag)}
                          className={cn(
                            "inline-flex h-5 max-w-full shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-medium transition-colors",
                            tagActive ? "bg-tint-purple text-purple" : tagTint(tag),
                          )}
                        >
                          <IconHash size={10.5} className="shrink-0 opacity-75" />
                          <span className="min-w-0 truncate">{tag}</span>
                        </button>
                      ) : (
                        <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md bg-tint-grey px-2 text-[11px] text-text-3">
                          {msg("通用")}
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <span className="font-mono text-[11px] tabular-nums text-text-4">
                        {shortDate(item.updatedAt)}
                      </span>
                      <div className="ml-1 flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                        <Tooltip label={msg("编辑")}>
                          <button
                            type="button"
                            aria-label={`${msg("编辑")} ${item.title}`}
                            onClick={() => startEdit(item)}
                            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-text-3 hover:bg-hover hover:text-text-1"
                          >
                            <IconEdit size={13} />
                          </button>
                        </Tooltip>
                        <Tooltip label={msg("删除")}>
                          <button
                            type="button"
                            aria-label={`${msg("删除")} ${item.title}`}
                            onClick={() => setRemoving(item)}
                            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-text-3 hover:bg-hover hover:text-red"
                          >
                            <IconTrash size={13} />
                          </button>
                        </Tooltip>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <Modal
        opened={editingId !== null}
        onClose={cancelEdit}
        title={editingId === "new" ? msg("新建全局记忆") : msg("编辑全局记忆")}
        centered
        size="lg"
        radius="lg"
      >
        <form onSubmit={(event) => void submitForm(event)} className="flex flex-col gap-3.5 pt-1">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <input
              type="text"
              autoFocus
              value={draftTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              aria-label={msg("记忆标题")}
              placeholder={msg("记忆标题（如：API 幂等键规范）")}
              className="h-(--row) min-w-0 truncate rounded-lg border border-line-1 bg-panel-2 px-3 text-[13px] text-text-1 outline-none placeholder:text-text-4 focus:border-purple-border sm:col-span-2"
            />
            <input
              type="text"
              value={draftChannelTag}
              onChange={(event) => setDraftChannelTag(event.target.value)}
              aria-label={msg("频道标签")}
              placeholder={msg("#频道 标签（可选）")}
              className="h-(--row) min-w-0 truncate rounded-lg border border-line-1 bg-panel-2 px-3 text-[13px] text-text-1 outline-none placeholder:text-text-4 focus:border-purple-border"
            />
          </div>

          {quickChannelTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">
                {msg("常用频道：")}
              </span>
              {quickChannelTags.map((tag) => (
                <Chip
                  key={tag}
                  active={normalizeTag(draftChannelTag) === tag}
                  icon={<IconHash size={11} />}
                  onClick={() =>
                    setDraftChannelTag(normalizeTag(draftChannelTag) === tag ? "" : tag)
                  }
                >
                  {tag}
                </Chip>
              ))}
            </div>
          )}

          <textarea
            rows={6}
            value={draftBody}
            onChange={(event) => setDraftBody(event.target.value)}
            aria-label={msg("记忆内容")}
            placeholder={msg("记录跨项目复用的架构约束、代码习惯或协作约定…")}
            className="w-full rounded-lg border border-line-1 bg-panel-2 p-3 text-[13px] leading-[1.65] text-text-1 outline-none placeholder:text-text-4 focus:border-purple-border"
          />

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex min-w-0 items-center gap-2">
              {editingId && editingId !== "new" ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleDelete(editingId)}
                >
                  {msg("删除")}
                </Button>
              ) : (
                <span className="min-w-0 truncate font-mono text-[11px] text-text-4">
                  ~/.align/memories.yaml
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={cancelEdit}>
                {msg("取消")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!draftTitle.trim() || !draftBody.trim() || saving}
              >
                {msg("保存记忆")}
              </Button>
            </div>
          </div>
        </form>
      </Modal>
      <ConfirmModal
        opened={removing !== null}
        title={msg("删除记忆")}
        confirmLabel={msg("删除")}
        onConfirm={() => removing && void handleDelete(removing.id)}
        onClose={() => setRemoving(null)}
      >
        <p>{msg("将删除记忆「{0}」。", removing?.title ?? "")}</p>
        <p>{msg("记忆在所有项目里共用，此操作无法撤销。")}</p>
      </ConfirmModal>
    </div>
  );
}
