import { contentKey, validContentRef, type ContentRef } from "./content.js";

const DIGEST = /^[a-f0-9]{64}$/;
const CONTEXT = 48;

/** A quote is tied to immutable content, plus enough nearby text to find it after a move. */
export interface DocumentAnnotationAnchor {
  readonly ref: ContentRef;
  readonly revision: string;
  readonly quote: string;
  /** Character offset in the editor's plain-text document when the note was created. */
  readonly start: number;
  readonly prefix: string;
  readonly suffix: string;
}

export interface DocumentSelectionAnchor {
  readonly quote: string;
  readonly start: number;
  readonly prefix: string;
  readonly suffix: string;
}

export interface ResolvedDocumentAnchor {
  readonly start: number;
  readonly end: number;
  readonly state: "attached" | "relocated" | "orphaned";
}

export function makeDocumentAnchor(
  ref: ContentRef,
  revision: string,
  selection: DocumentSelectionAnchor,
): DocumentAnnotationAnchor {
  if (!DIGEST.test(revision) || selection.quote.length < 2 || selection.start < 0)
    throw new Error("Invalid document annotation anchor");
  return {
    ref,
    revision,
    quote: selection.quote,
    start: selection.start,
    prefix: selection.prefix.slice(-CONTEXT),
    suffix: selection.suffix.slice(0, CONTEXT),
  };
}

export function validDocumentAnchor(value: unknown): value is DocumentAnnotationAnchor {
  if (!value || typeof value !== "object") return false;
  const anchor = value as DocumentAnnotationAnchor;
  return (
    validContentRef(anchor.ref) &&
    DIGEST.test(anchor.revision) &&
    typeof anchor.quote === "string" &&
    anchor.quote.length >= 2 &&
    Number.isSafeInteger(anchor.start) &&
    anchor.start >= 0 &&
    typeof anchor.prefix === "string" &&
    typeof anchor.suffix === "string" &&
    anchor.prefix.length <= CONTEXT &&
    anchor.suffix.length <= CONTEXT
  );
}

/**
 * Exact text is mandatory. A unique quote may move freely; duplicates need a unique context match.
 * Ambiguity is deliberately orphaned so a note never jumps to the wrong passage.
 */
export function resolveDocumentAnchor(
  document: string,
  anchor: DocumentAnnotationAnchor,
): ResolvedDocumentAnchor {
  const candidates: number[] = [];
  for (
    let at = document.indexOf(anchor.quote);
    at >= 0;
    at = document.indexOf(anchor.quote, at + 1)
  )
    candidates.push(at);
  if (candidates.length === 1)
    return {
      start: candidates[0]!,
      end: candidates[0]! + anchor.quote.length,
      state: candidates[0] === anchor.start ? "attached" : "relocated",
    };
  if (candidates.length === 0) return { start: -1, end: -1, state: "orphaned" };

  const ranked = candidates
    .map((start) => ({ start, score: contextScore(document, start, anchor) }))
    .sort((a, b) => b.score - a.score);
  if (!ranked[0]!.score || ranked[0]!.score === ranked[1]!.score)
    return { start: -1, end: -1, state: "orphaned" };
  return {
    start: ranked[0]!.start,
    end: ranked[0]!.start + anchor.quote.length,
    state: ranked[0]!.start === anchor.start ? "attached" : "relocated",
  };
}

export function sameDocumentAnchor(
  left: DocumentAnnotationAnchor,
  right: DocumentAnnotationAnchor,
): boolean {
  return (
    contentKey(left.ref) === contentKey(right.ref) &&
    left.revision === right.revision &&
    left.quote === right.quote &&
    left.start === right.start &&
    left.prefix === right.prefix &&
    left.suffix === right.suffix
  );
}

function contextScore(document: string, start: number, anchor: DocumentAnnotationAnchor): number {
  let score = 0;
  const before = document.slice(Math.max(0, start - anchor.prefix.length), start);
  const after = document.slice(
    start + anchor.quote.length,
    start + anchor.quote.length + anchor.suffix.length,
  );
  for (let size = Math.min(before.length, anchor.prefix.length); size > 0; size -= 1)
    if (before.endsWith(anchor.prefix.slice(-size))) {
      score += size;
      break;
    }
  for (let size = Math.min(after.length, anchor.suffix.length); size > 0; size -= 1)
    if (after.startsWith(anchor.suffix.slice(0, size))) {
      score += size;
      break;
    }
  return score;
}
