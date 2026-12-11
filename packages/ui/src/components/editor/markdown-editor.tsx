import { Crepe } from "@milkdown/crepe";
import type { Ctx } from "@milkdown/kit/ctx";
import {
  editorViewCtx,
  editorViewOptionsCtx,
  prosePluginsCtx,
  remarkStringifyOptionsCtx,
  serializerCtx,
} from "@milkdown/kit/core";
import { remarkPreserveEmptyLinePlugin } from "@milkdown/kit/preset/commonmark";
import { uploadConfig } from "@milkdown/kit/plugin/upload";
import { Plugin, type Selection, TextSelection } from "@milkdown/kit/prose/state";
import { replaceAll } from "@milkdown/kit/utils";
import type { EditorView } from "@milkdown/kit/prose/view";
import {
  type KeyboardEvent,
  type MouseEvent,
  type MutableRefObject,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";

import { msg, useLang } from "../../lib/i18n.js";
import { Markdown } from "../markdown.js";
import type { DocumentAnnotationAnchor } from "@align/contracts";

import { FEATURES, featureConfigs, imageInsertPos, STRINGIFY } from "./config.js";
import { documentSelectionAnchor, plainDocumentText, quoteMarksPlugin } from "./quote-marks.js";

/*
 * The Markdown surface: one editable document, no preview beside it. Milkdown
 * (ProseMirror) holds a parsed tree while a person types and writes plain
 * Markdown back out; the file on disk stays the truth, and the only thing this
 * component owns is the text between a read and a write.
 *
 * A document is loaded once, as the editor's initial value. It is only
 * replaced from outside when the text really differs from what the editor
 * last produced — restoring a version, discarding a change — so the caret is
 * never moved by a refetch of the file the editor itself just saved.
 */

/** A passage a person has selected, in viewport coordinates, for the note bubble. */
export interface QuoteSelection {
  readonly text: string;
  readonly start: number;
  readonly prefix: string;
  readonly suffix: string;
  readonly left: number;
  /** The bottom of the selection: the bubble sits under it, the toolbar over it. */
  readonly bottom: number;
}

/**
 * An `@word` being typed in the document. The caller renders its own list for
 * it; `insert` replaces the `@word` with a link, and while the list is open the
 * editor hands arrow / Enter / Tab keys to whatever is registered in `keys`.
 */
export interface EditorMention {
  query: string;
  /** Under the caret, relative to the editor surface. */
  left: number;
  top: number;
  insert(label: string, href: string): void;
  dismiss(): void;
  keys: MutableRefObject<((event: globalThis.KeyboardEvent) => boolean) | null>;
}

interface MentionRange {
  query: string;
  from: number;
  to: number;
  left: number;
  top: number;
}

/** The `@word` right before an empty selection in a text block, outside code. */
function mentionAt(view: EditorView, surface: HTMLElement | null): MentionRange | null {
  const { selection } = view.state;
  if (!selection.empty) return null;
  const $from = selection.$from;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
  const match = /(^|\s)@([^\s@\ufffc]*)$/.exec(before);
  if (!match) return null;
  const query = match[2] ?? "";
  const from = $from.pos - query.length - 1;
  let left = 0;
  let top = 0;
  try {
    const caret = view.coordsAtPos($from.pos);
    const box = surface?.getBoundingClientRect();
    left = caret.left - (box?.left ?? 0);
    top = caret.bottom - (box?.top ?? 0);
  } catch {
    // no layout (a test environment): the list still opens at the corner
  }
  return { query, from, to: $from.pos, left, top };
}

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// Cursor widgets come and go before the first content block. Keep that block's
// existing zero margin regardless of selection; ship the rule with the editor.
const FIRST_BLOCK_STYLE =
  ".milkdown .ProseMirror > :nth-child(1 of :not(.ProseMirror-widget, .prosemirror-virtual-cursor)) { margin-top: 0; }";

export function MarkdownEditor({
  path,
  value,
  quotes,
  onChange,
  onSave,
  onSelect,
  onDocumentText,
  onOpenFile,
  onUpload,
  readImage,
  autoFocus = false,
  label,
  renderMention,
}: {
  /** Which file is open; the caller keys this component by it, so it never changes in place. */
  path: string;
  /** The Markdown body on disk, front matter already taken off. */
  value: string;
  /** Annotated passages, underlined wherever they are still found. */
  quotes: readonly (string | DocumentAnnotationAnchor)[];
  onChange: (markdown: string) => void;
  onSave: (markdown: string) => void;
  onSelect: (selection: QuoteSelection | null) => void;
  onDocumentText?: (text: string) => void;
  onOpenFile: (href: string) => void;
  onUpload?: (file: File) => Promise<string>;
  readImage?: (path: string) => Promise<string>;
  autoFocus?: boolean;
  label?: string;
  /** Typing `@` opens what this renders; without it `@` is just a character. */
  renderMention?: ((mention: EditorMention) => ReactNode) | undefined;
}) {
  useLang();
  const editorLabel = label ?? msg("编辑 {0}", path.split("/").pop() ?? path);
  const host = useRef<HTMLDivElement>(null);
  const [crepe, setCrepe] = useState<Crepe | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  /** The Markdown the editor last produced or was last given; what `value` is compared against. */
  const known = useRef(value);
  const received = useRef(value);
  const blankPress = useRef<{ x: number; y: number } | null>(null);
  const paintedQuotes = useRef<readonly (string | DocumentAnnotationAnchor)[]>(quotes);
  // The callbacks change on every render of the screen; the editor is built once.
  const on = useRef({ onChange, onSave, onSelect, onDocumentText, onUpload, readImage });
  on.current = { onChange, onSave, onSelect, onDocumentText, onUpload, readImage };
  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;
  const initial = useRef({ value, label, autoFocus });
  const applyingExternal = useRef(false);
  // Only unacknowledged local revisions can be late echoes. Once the caller
  // confirms the current revision, a real external revert must be accepted.
  const echoes = useRef<{ revision: number; markdown: string }[]>([]);
  const revision = useRef(0);
  const [mention, setMention] = useState<MentionRange | null>(null);
  const mentionRef = useRef<MentionRange | null>(null);
  const dismissedAt = useRef<number | null>(null);
  const mentionKeys = useRef<((event: globalThis.KeyboardEvent) => boolean) | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const mentions = useRef(Boolean(renderMention));
  mentions.current = Boolean(renderMention);

  useEffect(() => {
    const box = host.current;
    if (!box) return;
    known.current = initial.current.value;
    // Built off-screen and put in place once it is ready, so the column is
    // never a blank box and the fallback is never on screen beside it.
    const root = document.createElement("div");
    const editor = new Crepe({
      root,
      defaultValue: initial.current.value,
      features: FEATURES,
      featureConfigs: featureConfigs({
        onUpload: async (file) => {
          try {
            const result = (await on.current.onUpload?.(file)) ?? "";
            setImageError(null);
            return result;
          } catch (error) {
            setImageError(error instanceof Error ? error.message : String(error));
            return "";
          }
        },
        readImage: async (src) => {
          try {
            return (await on.current.readImage?.(src)) ?? src;
          } catch (error) {
            setImageError(error instanceof Error ? error.message : String(error));
            return "";
          }
        },
      }),
    });
    let ready = false;
    let queued = false;
    let pending: string | undefined;
    const publish = () => {
      queued = false;
      const markdown = pending;
      pending = undefined;
      if (markdown === undefined) return;
      if (markdown === received.current) echoes.current = [];
      else echoes.current.push({ revision: ++revision.current, markdown });
      on.current.onChange(markdown);
    };
    const accessibleLabel = initial.current.label ?? msg("编辑 {0}", path.split("/").pop() ?? path);
    editor.editor.config((ctx) => {
      ctx.set(remarkStringifyOptionsCtx, STRINGIFY);
      ctx.update(uploadConfig.key, (prev) => ({
        ...prev,
        getInsertPos: (_event, inner, pos) =>
          imageInsertPos(inner.get(editorViewCtx).state.doc, pos),
      }));
      ctx.update(editorViewOptionsCtx, (prev) => ({
        ...prev,
        attributes: { role: "textbox", "aria-multiline": "true", "aria-label": accessibleLabel },
        // A direct prop runs before every plugin's keymap, so Enter picks rather than splits.
        handleKeyDown: (_view, event) => {
          if (!mentionRef.current || event.isComposing) return false;
          if (event.key === "Escape") {
            event.stopPropagation();
            dismissedAt.current = mentionRef.current.from;
            mentionRef.current = null;
            setMention(null);
            return true;
          }
          return mentionKeys.current?.(event) ?? false;
        },
      }));
      ctx.update(prosePluginsCtx, (plugins) => [
        ...plugins,
        quoteMarksPlugin(() => quotesRef.current),
        // `@` references: track the `@word` before the caret for the caller's list.
        new Plugin({
          view: () => ({
            update(view) {
              const found = mentions.current ? mentionAt(view, surface.current) : null;
              if (found && dismissedAt.current === found.from) return;
              if (!found) dismissedAt.current = null;
              const prev = mentionRef.current;
              if (prev?.from === found?.from && prev?.query === found?.query) return;
              mentionRef.current = found;
              queueMicrotask(() => setMention(found));
            },
          }),
        }),
        // Persist the draft before a snapshot or navigation can arrive. Milkdown's
        // markdownUpdated listener is debounced and can miss that interval.
        new Plugin({
          view: () => ({
            update(view, previous) {
              if (!ready || applyingExternal.current || view.state.doc.eq(previous.doc)) return;
              on.current.onDocumentText?.(plainDocumentText(view.state.doc));
              const markdown = ctx.get(serializerCtx)(view.state.doc);
              if (markdown === known.current) return;
              known.current = markdown;
              pending = markdown;
              // React must not re-enter the view while ProseMirror is still
              // updating its DOM selection. No debounce: this turn publishes it.
              if (!queued) {
                queued = true;
                queueMicrotask(publish);
              }
            },
          }),
        }),
      ]);
    });
    editor.on((api) => {
      api.selectionUpdated((ctx, selection) => on.current.onSelect(quoted(ctx, selection)));
    });
    const created = editor.editor
      // Milkdown keeps a blank block by writing `<br />` into the file. A
      // person pressing Enter twice means a blank line, not an HTML tag, so
      // that plugin goes and the empty block simply writes nothing.
      .remove(remarkPreserveEmptyLinePlugin)
      .then(() => editor.create())
      .then(() => {
        known.current = editor.getMarkdown();
        ready = true;
        editor.editor.action((ctx) =>
          on.current.onDocumentText?.(plainDocumentText(ctx.get(editorViewCtx).state.doc)),
        );
        // one synchronous swap: the fallback goes as the document arrives
        flushSync(() => setCrepe(editor));
        box.replaceChildren(root);
        if (initial.current.autoFocus)
          editor.editor.action((ctx) => ctx.get(editorViewCtx).focus());
      });
    return () => {
      publish();
      setCrepe(null);
      void created.then(() => editor.destroy()).catch(() => undefined);
      root.remove();
    };
  }, [path]);

  // Language changes update accessibility metadata, never the editor document or history.
  useEffect(() => {
    crepe?.editor.action((ctx) =>
      ctx.get(editorViewCtx).setProps({
        attributes: { role: "textbox", "aria-multiline": "true", "aria-label": editorLabel },
      }),
    );
  }, [crepe, editorLabel]);

  // A document that changed underneath us — restored, discarded, written by an
  // Agent — replaces what is on screen; our own saves come back identical.
  useEffect(() => {
    if (!crepe || value === received.current) return;
    received.current = value;
    const echo = echoes.current.findLast((entry) => entry.markdown === value);
    if (echo) {
      echoes.current = echoes.current.filter((entry) => entry.revision > echo.revision);
      return;
    }
    echoes.current = [];
    if (value === known.current) return;
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { from, to } = view.state.selection;
      const scroll = scrollPositions(view.dom);
      applyingExternal.current = true;
      try {
        crepe.editor.action(replaceAll(value));
      } finally {
        applyingExternal.current = false;
      }
      const doc = view.state.doc;
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.between(
            doc.resolve(Math.min(from, doc.content.size)),
            doc.resolve(Math.min(to, doc.content.size)),
          ),
        ),
      );
      known.current = crepe.getMarkdown();
      on.current.onDocumentText?.(plainDocumentText(view.state.doc));
      scroll.forEach(([element, top, left]) => {
        element.scrollTop = top;
        element.scrollLeft = left;
      });
    });
  }, [crepe, value]);

  // Decorations are drawn from a live list, so a new note lights up at once.
  useEffect(() => {
    if (
      !crepe ||
      (paintedQuotes.current.length === quotes.length &&
        quotes.every((quote, index) => paintedQuotes.current[index] === quote))
    )
      return;
    paintedQuotes.current = [...quotes];
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.setProps({});
      on.current.onDocumentText?.(plainDocumentText(view.state.doc));
    });
  }, [crepe, quotes]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      known.current = crepe?.getMarkdown() ?? known.current;
      on.current.onSave(known.current);
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    blankPress.current = null;
    if (
      event.button !== 0 ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      !window.getSelection()?.isCollapsed
    )
      return;
    if (event.target !== event.currentTarget && event.target !== host.current) return;
    crepe?.editor.action((ctx) => {
      if (event.clientY >= ctx.get(editorViewCtx).dom.getBoundingClientRect().bottom)
        blankPress.current = { x: event.clientX, y: event.clientY };
    });
  };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const press = blankPress.current;
    blankPress.current = null;
    if (
      press &&
      Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 4 &&
      (e.target === e.currentTarget || e.target === host.current)
    )
      return caretAtEnd(crepe);
    // a link inside the document opens the file it points at rather than the page
    const anchor = (e.target as HTMLElement).closest?.("a");
    const href = anchor?.getAttribute("href") ?? "";
    if (!href || HAS_SCHEME.test(href) || href.startsWith("#")) return;
    e.preventDefault();
    const [pathname, fragment] = href.split("#", 2);
    onOpenFile(`${pathname?.split("?")[0] ?? ""}${fragment === undefined ? "" : `#${fragment}`}`);
  };

  const insertMention = (label: string, href: string) => {
    const range = mentionRef.current;
    if (!crepe || !range) return;
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { schema } = view.state;
      const link = schema.marks["link"]?.create({ href });
      const nodes = [schema.text(label, link ? [link] : []), schema.text(" ")];
      view.dispatch(view.state.tr.replaceWith(range.from, range.to, nodes));
      view.focus();
    });
    mentionRef.current = null;
    setMention(null);
  };
  const dismissMention = () => {
    if (mentionRef.current) dismissedAt.current = mentionRef.current.from;
    mentionRef.current = null;
    setMention(null);
  };

  return (
    <div
      ref={surface}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onClick={onClick}
      className="md-surface relative"
    >
      <style>{FIRST_BLOCK_STYLE}</style>
      <div ref={host} />
      {mention &&
        renderMention?.({
          query: mention.query,
          left: mention.left,
          top: mention.top,
          insert: insertMention,
          dismiss: dismissMention,
          keys: mentionKeys,
        })}
      {!crepe && <Markdown content={value} onOpenFile={onOpenFile} readImage={readImage} />}
      {imageError && (
        <p role="alert" className="mt-2 text-[12.5px] text-red">
          {msg("图片未能保存或显示：{0}", imageError)}
        </p>
      )}
    </div>
  );
}

/** Put the caret in the last block, the way clicking under a page's text does. */
function caretAtEnd(crepe: Crepe | null): void {
  crepe?.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const end = TextSelection.near(view.state.doc.resolve(view.state.doc.content.size), -1);
    view.dispatch(view.state.tr.setSelection(end));
    view.focus();
  });
}

/** The selected passage and where it ends on screen; `null` for a caret. */
function quoted(ctx: Ctx, selection: Selection): QuoteSelection | null {
  if (selection.empty) return null;
  const view = ctx.get(editorViewCtx);
  const anchor = documentSelectionAnchor(view.state.doc, selection.from, selection.to);
  if (!anchor) return null;
  try {
    const start = view.coordsAtPos(selection.from);
    const end = view.coordsAtPos(selection.to);
    const sameLine = Math.abs(end.top - start.top) < 4;
    return {
      text: anchor.quote,
      start: anchor.start,
      prefix: anchor.prefix,
      suffix: anchor.suffix,
      left: sameLine ? (start.left + end.left) / 2 : start.left,
      bottom: Math.max(start.bottom, end.bottom),
    };
  } catch {
    // no layout (a test environment): the passage is still worth reporting
    return { text: anchor.quote, ...anchor, left: 0, bottom: 0 };
  }
}

function scrollPositions(element: HTMLElement): [HTMLElement, number, number][] {
  const positions: [HTMLElement, number, number][] = [];
  for (let current: HTMLElement | null = element; current; current = current.parentElement)
    positions.push([current, current.scrollTop, current.scrollLeft]);
  return positions;
}
