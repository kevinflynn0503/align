import { Popover, Textarea, Tooltip } from "@mantine/core";
import { IconArrowRight, IconMessage2, IconTrash } from "@tabler/icons-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { resolveDocumentAnchor, type Annotation } from "@align/contracts";

import { AgentAvatar, Button } from "../../components/primitives.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";

/*
 * Margin notes. Selecting a passage — in the Markdown editor or in a viewer —
 * raises a bubble that opens into a note; the note lands in the right margin,
 * the passage keeps a mark, and one click turns the note into a task for an
 * Agent. The passage itself is never written into the file.
 */

/** Where a bubble goes — its top-centre — in the scrolling column's coordinates. */
export interface NoteAnchor {
  readonly text: string;
  readonly start?: number;
  readonly prefix?: string;
  readonly suffix?: string;
  readonly x: number;
  readonly y: number;
}

/** The bubble a text selection raises, and the note it opens into. */
export function NoteComposer({
  sel,
  open,
  setOpen,
  onCancel,
  onCommit,
}: {
  sel: NoteAnchor | null;
  open: boolean;
  setOpen: (v: boolean) => void;
  onCancel: () => void;
  onCommit: (comment: string) => void | Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const commit = async () => {
    if (!draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onCommit(draft.trim());
      setDraft("");
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AnimatePresence>
      {sel && (
        <motion.div
          key="bubble"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 2 }}
          transition={{ duration: 0.14 }}
          className="absolute z-20 -translate-x-1/2"
          style={{ left: sel.x, top: sel.y }}
        >
          <Popover
            opened={open}
            onChange={setOpen}
            position="bottom"
            width={320}
            radius="md"
            withinPortal={false}
          >
            <Popover.Target>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[12.5px] font-medium text-on-ink"
              >
                <IconMessage2 size={14} /> {msg("批注")}
              </button>
            </Popover.Target>
            <Popover.Dropdown p="sm">
              {/* the quoted line is a tinted block, not a coloured edge (32 §12.2) */}
              <p className="mb-2 line-clamp-2 rounded-md bg-block px-2 py-1 text-[12px] text-text-2">
                {sel.text}
              </p>
              <Textarea
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.currentTarget.value)}
                placeholder={msg("写下你的想法…")}
                autosize
                minRows={2}
                maxRows={6}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void commit();
                }}
              />
              {error && (
                <p role="alert" className="mt-2 text-[12px] text-red">
                  {error}
                </p>
              )}
              <div className="mt-2 flex items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setOpen(false);
                    onCancel();
                  }}
                >
                  {msg("取消")}
                </Button>
                <Button
                  variant="primary"
                  size="xs"
                  loading={busy}
                  disabled={!draft.trim()}
                  onClick={() => void commit()}
                >
                  {msg("添加批注")}
                </Button>
              </div>
            </Popover.Dropdown>
          </Popover>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const UNDO_MS = 6000;

export function NoteList({
  notes,
  documentText,
  hover,
  onHover,
  removeAnnotation,
  restoreAnnotation,
}: {
  notes: readonly Annotation[];
  documentText: string;
  hover: string | null;
  onHover: (quote: string | null) => void;
  removeAnnotation: (id: string) => Promise<void>;
  restoreAnnotation: (note: Annotation) => Promise<void>;
}) {
  const s = useStore();
  const [error, setError] = useState<string | null>(null);
  // A deleted note stays undoable for a few seconds; nothing asks first.
  const [removed, setRemoved] = useState<readonly Annotation[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);
  const forget = (id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setRemoved((list) => list.filter((entry) => entry.id !== id));
  };
  const remove = (note: Annotation) => {
    setError(null);
    removeAnnotation(note.id).then(
      () => {
        setRemoved((list) => [...list.filter((entry) => entry.id !== note.id), note]);
        timers.current.set(
          note.id,
          setTimeout(() => forget(note.id), UNDO_MS),
        );
      },
      (reason) => setError(reason instanceof Error ? reason.message : String(reason)),
    );
  };
  const undo = (note: Annotation) => {
    forget(note.id);
    restoreAnnotation(note).catch((reason) =>
      setError(reason instanceof Error ? reason.message : String(reason)),
    );
  };
  return (
    <aside
      aria-label={msg("批注")}
      className="w-[280px] shrink-0 overflow-y-auto border-l border-line-1 px-4 pb-8 pt-4"
    >
      <p className="mb-3 text-[12px] font-medium text-text-3">{msg("批注 · {0}", notes.length)}</p>
      {error && (
        <p role="alert" className="mb-2 text-[12px] text-red">
          {error}
        </p>
      )}
      {notes.length === 0 && (
        <p className="text-[12.5px] leading-[1.6] text-text-3">
          {msg("选中正文中的任意文字即可添加批注。批注可以一键交给 Agent 处理。")}
        </p>
      )}
      <AnimatePresence initial={false}>
        {notes.map((n) => {
          const view = s.annotations.find((note) => note.id === n.id);
          const agent = s.agents.find((a) => a.name === n.author || a.id === n.author);
          // the Host stores "human" for a person; an agent stores its id
          const who = agent?.name ?? (n.author === "human" ? msg("你") : n.author);
          return (
            <motion.article
              key={n.id}
              layout
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              onMouseEnter={() => onHover(n.quote)}
              onMouseLeave={() => onHover(null)}
              className={cn(
                "group mb-2 rounded-xl border bg-panel p-3 transition-colors",
                hover === n.quote ? "border-purple-border" : "border-line-1 hover:border-line-2",
              )}
            >
              <header className="flex items-center gap-2 text-[12px]">
                {agent ? (
                  <AgentAvatar agent={agent} size={18} badge={false} />
                ) : (
                  <span className="grid size-[18px] place-items-center rounded-full bg-ink text-[9px] font-semibold text-on-ink">
                    {msg("我")}
                  </span>
                )}
                <span className="font-medium">{who}</span>
                <span className="text-text-3">{view?.at ?? n.createdAt}</span>
                <Tooltip label={msg("删除批注")}>
                  <button
                    type="button"
                    onClick={() => remove(n)}
                    className="ml-auto grid size-6 place-items-center rounded-md text-text-4 opacity-0 transition-opacity hover:bg-hover hover:text-text-1 group-hover:opacity-100"
                    aria-label={msg("删除批注")}
                  >
                    <IconTrash size={13} />
                  </button>
                </Tooltip>
              </header>
              <p className="mt-2 line-clamp-2 rounded-md bg-block px-2 py-1 text-[12px] text-text-3">
                {n.quote}
              </p>
              <p className="mt-1.5 text-[11px] text-text-3">
                {!n.anchor
                  ? msg("旧批注未绑定内容版本")
                  : resolveDocumentAnchor(documentText, n.anchor).state === "orphaned"
                    ? msg("锚点已失效")
                    : resolveDocumentAnchor(documentText, n.anchor).state === "relocated"
                      ? msg("已从原位置重定位")
                      : msg("已锚定版本 {0}", n.anchor.revision.slice(0, 8))}
              </p>
              <p className="mt-2 break-words text-[12.5px] leading-[1.6]">{n.comment}</p>
              <footer className="mt-2.5 flex items-center gap-2">
                {n.taskId ? (
                  <span className="inline-flex items-center gap-1 text-[11.5px] text-text-3">
                    {msg("已转为")} <span className="font-mono">{n.taskId}</span>
                  </span>
                ) : (
                  <Button
                    variant="purple"
                    size="xs"
                    rightSection={<IconArrowRight size={12} />}
                    onClick={() => s.annotationToTask(n.id)}
                  >
                    {msg("交给 Agent")}
                  </Button>
                )}
              </footer>
            </motion.article>
          );
        })}
      </AnimatePresence>
      {removed.map((note) => (
        <p
          key={note.id}
          role="status"
          className="mb-2 flex min-w-0 items-center gap-2 px-1 text-[12px] text-text-3"
        >
          <span className="min-w-0 flex-1 truncate">{msg("已删除")}</span>
          <button
            type="button"
            onClick={() => undo(note)}
            aria-label={msg("撤销删除批注")}
            className="shrink-0 cursor-pointer whitespace-nowrap text-purple hover:underline"
          >
            {msg("撤销")}
          </button>
        </p>
      ))}
    </aside>
  );
}
