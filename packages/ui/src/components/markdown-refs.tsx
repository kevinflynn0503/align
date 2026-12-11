import type { ReactNode } from "react";

/*
 * References inside rendered text (32 §12.5: `@t-id` / paths are clickable).
 * The renderer finds the candidates — a task id, an `@name`, an `@app:id` /
 * `@#channel` style reference, a repo path — and
 * asks the resolver whether each one means something here; only those become
 * buttons. What a reference opens is the caller's business, so `Markdown`
 * stays free of the store.
 */

export interface RefLinks {
  /** A handler when `token` names something that can be opened, else `undefined`. */
  resolve(token: string): (() => void) | undefined;
}

const CANDIDATE =
  /@(?:(?:app|memory|feedback):|#)?[\w-]+|\bt-[a-z0-9][\w-]*|(?:[\w.-]+\/)+[\w.-]+/gi;
/** Sentence punctuation that a path or id at the end of a clause drags along. */
const TRAILING = /[.,;:!?。，；：！？)）]+$/u;

/** Split one text run into strings and reference buttons. */
export function linkify(text: string, refs: RefLinks, key: string): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(CANDIDATE)) {
    let token = m[0];
    const trail = TRAILING.exec(token)?.[0] ?? "";
    token = token.slice(0, token.length - trail.length);
    const open = refs.resolve(token);
    if (!open) continue;
    const start = m.index;
    if (start > last) out.push(text.slice(last, start));
    out.push(
      <button
        key={`${key}-${n++}`}
        type="button"
        onClick={open}
        className="inline rounded-[3px] bg-purple-bg px-0.5 text-left font-mono text-[0.92em] text-purple [overflow-wrap:anywhere] hover:bg-purple-border"
      >
        {token}
      </button>,
    );
    last = start + token.length;
  }
  if (out.length === 0) return text;
  if (last < text.length) out.push(text.slice(last));
  return out;
}
