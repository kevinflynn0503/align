import { IconChevronRight, IconMessage2 } from "@tabler/icons-react";
import type { ContentRef } from "@align/contracts";
import { useEffect, useMemo, useState } from "react";

import { Banner } from "../../components/csv-table.js";
import { Button } from "../../components/primitives.js";
import {
  frontMatterText,
  DocumentHistory,
  joinFrontMatter,
  MarkdownEditor,
  type QuoteSelection,
  splitFrontMatter,
} from "../../components/editor/index.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { documentVersionError, useDocumentVersionTools, useStore } from "../../store.js";
import { useViewScroll } from "../../store/view-state.js";

import { type NoteAnchor, NoteComposer, NoteList } from "./annotations.js";
import { Editor } from "./editor.js";
import type { FileSave } from "./save.js";
import { isMarkdown, Viewer } from "./viewers/index.js";

/*
 * The 文档 tab: one column of prose with the notes beside it. A Markdown file
 * is edited where it is read — there is no preview and no second mode — and
 * every other text file keeps the plain source editor behind a 编辑 switch.
 *
 * Prose sits in a reading column — `--prose-measure` wide, centred on whatever
 * room the notes leave — behind the same gutter every file kind gets. Code,
 * data and tables keep the full width: a long line is what they are.
 */

const PROSE_COLUMN = "prose-measure w-full";
const WIDE_COLUMN = "w-full";
const GUTTER = "pl-16 pr-6 pb-24 pt-6 sm:pr-10";
/** Roughly how wide the 批注 bubble is, so it never hangs off either edge. */
const BUBBLE = 76;

export function Document({
  path,
  ext,
  content,
  readError,
  editing,
  save,
  notesOpen,
  annotationsEnabled = true,
  onOpenLink,
  readImage,
}: {
  path: string;
  ext: string;
  content: string;
  readError: string | null;
  /** Source editing, for the file kinds that still have two modes. */
  editing: boolean;
  save: FileSave;
  notesOpen: boolean;
  annotationsEnabled?: boolean;
  onOpenLink: (href: string) => void;
  readImage?: ((src: string) => Promise<string>) | undefined;
}) {
  const s = useStore();
  const resource = s.contextResources.find((entry) => entry.path === path);
  const ref = useMemo<ContentRef | null>(
    () => (resource ? { kind: "context", id: resource.id } : null),
    [resource],
  );
  const tools = useDocumentVersionTools(path, ref);
  const notes = tools.notes;
  const quotes = useMemo(
    () => notes.flatMap((note) => (note.anchor ? [note.anchor] : [])),
    [notes],
  );
  const highlights = useMemo(() => notes.map((note) => note.quote), [notes]);
  const observe = save.observe;
  useEffect(() => {
    if (!readError) observe(content);
  }, [content, readError, observe]);
  const working = save.workingCopy ?? content;
  const [sel, setSel] = useState<NoteAnchor | null>(null);
  const [composing, setComposing] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [sideOpen, setSideOpen] = useState(notesOpen);
  const [documentText, setDocumentText] = useState("");
  const scroll = useViewScroll(`document:${path}`);
  const box = scroll.ref;
  const markdown = isMarkdown(ext);
  const file = splitFrontMatter(working);

  /**
   * Client coordinates, as both surfaces report them, in the column's own
   * frame. The bubble hangs under the passage — the editor's own formatting
   * toolbar takes the space above it — and stays inside the column.
   */
  const anchor = (
    text: string,
    left: number,
    bottom: number,
    selection?: QuoteSelection,
  ): NoteAnchor | null => {
    const host = box.current;
    if (!host) return null;
    const rect = host.getBoundingClientRect();
    const x = left - rect.left + host.scrollLeft;
    return {
      text,
      x: Math.min(Math.max(x, BUBBLE / 2), Math.max(rect.width - BUBBLE / 2, BUBBLE / 2)),
      y: bottom - rect.top + host.scrollTop + 8,
      ...(selection
        ? {
            start: selection.start,
            prefix: selection.prefix,
            suffix: selection.suffix,
          }
        : {}),
    };
  };

  /** A viewer has no editor to ask, so the browser's own selection is read. */
  const onMouseUp = () => {
    if (markdown || !annotationsEnabled) return;
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    if (!text || !selection || !box.current?.contains(selection.anchorNode)) {
      if (!composing) setSel(null);
      return;
    }
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    setSel(anchor(text, rect.left + rect.width / 2, rect.bottom));
  };

  const onSelect = (selection: QuoteSelection | null) => {
    if (!annotationsEnabled && !(markdown && tools.supported)) return;
    if (!selection) {
      if (!composing) setSel(null);
      return;
    }
    setSel(anchor(selection.text, selection.left, selection.bottom, selection));
  };

  const onChange = (body: string) => {
    const next = joinFrontMatter({ frontMatter: file.frontMatter, body });
    if (next !== working) save.schedule(next);
  };

  return (
    <div className="flex h-full min-h-0">
      <div {...scroll} onMouseUp={onMouseUp} className="relative min-w-0 flex-1 overflow-y-auto">
        <div className={GUTTER}>
          <div className={markdown ? PROSE_COLUMN : WIDE_COLUMN}>
            {markdown && ref && tools.supported && (
              <div className="mb-3 flex min-w-0 justify-end gap-1">
                <DocumentHistory
                  current={tools.current}
                  versions={tools.versions}
                  draftDirty={working !== content}
                  onOpen={tools.requestHistory}
                  prepareRestore={(version) => {
                    if (working !== content) save.observe(version.body);
                  }}
                  restore={tools.restore}
                />
                <Button
                  size="xs"
                  variant="ghost"
                  leftSection={<IconMessage2 size={14} />}
                  aria-pressed={sideOpen}
                  onClick={() => setSideOpen((value) => !value)}
                >
                  {msg("批注 · {0}", notes.length)}
                </Button>
              </div>
            )}
            {save.conflict ? (
              <Banner tone="amber">
                <p role="status">{msg("文件有外部更新，本地草稿已保留，自动保存已暂停。")}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="xs" onClick={() => void save.reload()}>
                    {msg("载入文件当前内容")}
                  </Button>
                  <Button size="xs" onClick={save.keepLocal}>
                    {msg("保存本地版本")}
                  </Button>
                </div>
              </Banner>
            ) : save.externalUpdated ? (
              <p role="status" className="mb-2 text-[12px] text-text-3">
                {msg("已载入外部更新")}
              </p>
            ) : null}
            {save.error && (
              <p role="alert" className="mb-2 whitespace-pre-wrap break-words text-[12px] text-red">
                {msg("保存或读取失败，草稿仍保留：{0}", save.error)}
              </p>
            )}
            {file.frontMatter && <FrontMatter text={frontMatterText(file.frontMatter)} />}
            {readError ? (
              <Banner tone="red">{msg("读不到这个文件：{0}", readError)}</Banner>
            ) : markdown ? (
              <MarkdownEditor
                key={path}
                path={path}
                value={file.body}
                quotes={quotes}
                onChange={onChange}
                onSave={(body) =>
                  save.saveNow(joinFrontMatter({ frontMatter: file.frontMatter, body }))
                }
                onSelect={onSelect}
                {...(quotes.length ? { onDocumentText: setDocumentText } : {})}
                onOpenFile={onOpenLink}
                {...(readImage ? { readImage } : {})}
              />
            ) : editing ? (
              <Editor path={path} content={working} save={save} />
            ) : (
              <Viewer
                ext={ext}
                content={working}
                highlights={highlights}
                hover={hover}
                onOpenFile={onOpenLink}
              />
            )}
          </div>
        </div>
        {(annotationsEnabled || (markdown && tools.supported)) && (
          <NoteComposer
            sel={sel}
            open={composing}
            setOpen={setComposing}
            onCancel={() => setSel(null)}
            onCommit={async (comment) => {
              if (!sel) return;
              if (
                markdown &&
                ref &&
                tools.supported &&
                sel.start !== undefined &&
                sel.prefix !== undefined &&
                sel.suffix !== undefined
              ) {
                await tools
                  .addAnnotation(
                    { quote: sel.text, start: sel.start, prefix: sel.prefix, suffix: sel.suffix },
                    comment,
                    working,
                    content,
                  )
                  .catch((error) => {
                    throw new Error(documentVersionError(error));
                  });
              } else s.addAnnotation(path, sel.text, comment);
              setSel(null);
              window.getSelection()?.removeAllRanges();
            }}
          />
        )}
      </div>
      {(annotationsEnabled || (markdown && tools.supported)) && sideOpen && (
        <NoteList
          notes={notes}
          documentText={documentText || file.body}
          hover={hover}
          onHover={setHover}
          removeAnnotation={tools.removeAnnotation}
          restoreAnnotation={tools.restoreAnnotation}
        />
      )}
    </div>
  );
}

/** The YAML header, kept out of the editor and out of the way. */
function FrontMatter({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-5 overflow-hidden rounded-lg border border-line-1">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex h-[--row] w-full items-center gap-1.5 bg-block px-2.5 text-[11.5px] text-text-3 transition-colors hover:text-text-1"
      >
        <IconChevronRight
          size={13}
          className={cn("shrink-0 transition-transform duration-150", open && "rotate-90")}
        />
        <span className="truncate min-w-0">{msg("front matter")}</span>
      </button>
      {open && (
        <pre className="overflow-x-auto px-3 py-2 font-mono text-[11.5px] leading-[1.65] text-text-2">
          {text}
        </pre>
      )}
    </div>
  );
}
