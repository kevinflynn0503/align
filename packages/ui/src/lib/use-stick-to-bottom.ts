import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** How close to the end still counts as "at the bottom". */
const SLACK = 48;
/** Further than this from the end, a "jump to latest" is worth showing. */
const AWAY = 160;

/** Follows `el`'s growth while the reader is at its end; returns what undoes it. */
function attach(
  el: HTMLElement,
  stuck: { current: boolean },
  onAway: (away: boolean) => void,
): () => void {
  const gap = () => el.scrollHeight - el.scrollTop - el.clientHeight;
  const follow = () => {
    if (stuck.current) el.scrollTop = el.scrollHeight;
    else onAway(gap() > AWAY);
  };
  const onScroll = () => {
    stuck.current = gap() <= SLACK;
    onAway(gap() > AWAY);
  };
  onAway(false);
  el.addEventListener("scroll", onScroll, { passive: true });
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(follow);
  const watch = () => {
    sizes?.disconnect();
    for (const child of Array.from(el.children)) sizes?.observe(child);
  };
  const children =
    typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(() => {
          watch();
          follow();
        });
  children?.observe(el, { childList: true });
  watch();
  follow();
  return () => {
    el.removeEventListener("scroll", onScroll);
    sizes?.disconnect();
    children?.disconnect();
  };
}

/**
 * Keeps a scrolling list pinned to its end while the reader is there: any
 * growth — a new message, streaming text, a section opening — follows. Once
 * the reader scrolls up it stays put. Returns `stick()`, which pins it again
 * (call it when the reader sends something). The list may mount after the
 * component does (a screen that shows a setup step first): whichever element
 * the ref holds after a render is the one that is followed.
 */
export function useStickToBottom(ref: RefObject<HTMLElement | null>): () => void {
  return useStickState(ref).stick;
}

/**
 * `useStickToBottom` plus whether the reader has scrolled well away from the end
 * (`away`), which is when a "jump to latest" button belongs on the list.
 */
export function useStickState(ref: RefObject<HTMLElement | null>): {
  stick: () => void;
  away: boolean;
} {
  const stuck = useRef(true);
  const [away, setAway] = useState(false);
  const report = useCallback((value: boolean) => setAway(value), []);
  const bound = useRef<{ el: HTMLElement; detach: () => void } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (bound.current?.el === el) return;
    bound.current?.detach();
    bound.current = null;
    if (!el) return;
    stuck.current = true;
    bound.current = { el, detach: attach(el, stuck, report) };
  });
  useEffect(
    () => () => {
      bound.current?.detach();
      bound.current = null;
    },
    [],
  );
  const stick = useCallback(() => {
    stuck.current = true;
    setAway(false);
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [ref]);
  return { stick, away };
}
