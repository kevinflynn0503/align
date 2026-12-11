import { type SetStateAction, useCallback, useLayoutEffect, useRef, useState } from "react";

import { useStore } from "./context.js";

export type { ViewMemory } from "./view-memory.js";

function useMemory(key: string) {
  const { viewMemory, activeTab, nav } = useStore();
  let tab = viewMemory.get(activeTab);
  if (!tab) {
    tab = new Map();
    viewMemory.set(activeTab, tab);
    tab = viewMemory.get(activeTab)!;
  }
  return { tab, key: `${nav}:${key}` };
}

/** Keep filters and view choices when a tab's screen unmounts. */
export function useViewState<T>(key: string, initial: T) {
  const { tab, key: name } = useMemory(key);
  const defaults = useRef(initial);
  const read = useCallback(
    () => (tab.has(name) ? (tab.get(name) as T) : defaults.current),
    [tab, name],
  );
  const [state, setState] = useState(() => ({ tab, name, value: read() }));
  const value = state.tab === tab && state.name === name ? state.value : read();
  if (state.tab !== tab || state.name !== name) setState({ tab, name, value });
  const set = useCallback(
    (next: SetStateAction<T>) => {
      setState((previous) => {
        const current = previous.tab === tab && previous.name === name ? previous.value : read();
        const value = typeof next === "function" ? (next as (old: T) => T)(current) : next;
        tab.set(name, value);
        return { tab, name, value };
      });
    },
    [tab, name, read],
  );
  return [value, set] as const;
}

/** Restore only on entry; normal scrolling and live data updates never snap back. */
export function useViewScroll(key: string, ready = true) {
  const { tab, key: name } = useMemory(`scroll:${key}`);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!ready || !ref.current) return;
    const saved = tab.get(name) as { top: number; left: number } | undefined;
    if (saved) {
      ref.current.scrollTop = saved.top;
      ref.current.scrollLeft = saved.left;
    }
  }, [tab, name, ready]);
  const onScroll = useCallback(() => {
    if (ref.current) tab.set(name, { top: ref.current.scrollTop, left: ref.current.scrollLeft });
  }, [tab, name]);
  return { ref, onScroll };
}
