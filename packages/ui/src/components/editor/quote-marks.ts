import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import {
  resolveDocumentAnchor,
  type DocumentAnnotationAnchor,
  type DocumentSelectionAnchor,
} from "@align/contracts";

/*
 * Annotations live beside the document, not in it: the Host stores the passage
 * a note was written against, and the editor underlines that passage wherever
 * it still reads the way it was quoted. Nothing is written into the Markdown,
 * so a note survives a save and an edit that moves the passage, and quietly
 * loses its underline once the words themselves change.
 */

export const QUOTE_CLASS = "md-quoted";

/**
 * Offsets are counted in the text block's own characters, which is exact for
 * prose and drifts inside a block that also holds an inline node (an image);
 * a passage after one simply does not light up.
 */
export function quoteDecorations(
  doc: ProseNode,
  quotes: readonly (string | DocumentAnnotationAnchor)[],
): DecorationSet {
  const marks: Decoration[] = [];
  const blocks = textBlocks(doc);
  const document = plainDocumentText(doc);
  for (const value of quotes) {
    if (typeof value !== "string") {
      const resolved = resolveDocumentAnchor(document, value);
      if (resolved.state === "orphaned") continue;
      for (const block of blocks) {
        const from = Math.max(resolved.start, block.start);
        const to = Math.min(resolved.end, block.start + block.text.length);
        if (from < to)
          marks.push(
            Decoration.inline(
              block.pos + 1 + from - block.start,
              block.pos + 1 + to - block.start,
              { class: QUOTE_CLASS },
            ),
          );
      }
      continue;
    }
    const quote = value;
    if (quote.length < 2) continue;
    doc.descendants((node, pos) => {
      if (!node.isTextblock) return true;
      const text = node.textContent;
      for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + quote.length)) {
        const from = pos + 1 + i;
        marks.push(Decoration.inline(from, from + quote.length, { class: QUOTE_CLASS }));
      }
      return false;
    });
  }
  return marks.length ? DecorationSet.create(doc, marks) : DecorationSet.empty;
}

/** `quotes` is read on every draw, so the list can change without a remount. */
export function quoteMarksPlugin(
  quotes: () => readonly (string | DocumentAnnotationAnchor)[],
): Plugin {
  return new Plugin({
    props: { decorations: (state) => quoteDecorations(state.doc, quotes()) },
  });
}

/** The same plain-text coordinate system is used when saving and redrawing an anchor. */
export function documentSelectionAnchor(
  doc: ProseNode,
  from: number,
  to: number,
): DocumentSelectionAnchor | null {
  const blocks = textBlocks(doc);
  const document = plainDocumentText(doc);
  const selected: { text: string; start: number }[] = [];
  for (const block of blocks) {
    const blockFrom = block.pos + 1;
    const blockTo = blockFrom + block.node.content.size;
    if (to <= blockFrom || from >= blockTo) continue;
    const localFrom = Math.max(0, from - blockFrom);
    const localTo = Math.min(block.node.content.size, to - blockFrom);
    selected.push({
      text: block.node.textBetween(localFrom, localTo, "\n", "\ufffc"),
      start: block.start + block.node.textBetween(0, localFrom, "\n", "\ufffc").length,
    });
  }
  if (!selected.length) return null;
  const raw = selected.map((part) => part.text).join("\n");
  const quote = raw.trim();
  if (quote.length < 2) return null;
  const start = selected[0]!.start + raw.length - raw.trimStart().length;
  return {
    quote,
    start,
    prefix: document.slice(Math.max(0, start - 48), start),
    suffix: document.slice(start + quote.length, start + quote.length + 48),
  };
}

export function plainDocumentText(doc: ProseNode): string {
  return textBlocks(doc)
    .map((block) => block.text)
    .join("\n");
}

function textBlocks(doc: ProseNode) {
  const blocks: { node: ProseNode; pos: number; start: number; text: string }[] = [];
  let start = 0;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, "\n", "\ufffc");
    blocks.push({ node, pos, start, text });
    start += text.length + 1;
    return false;
  });
  return blocks;
}
